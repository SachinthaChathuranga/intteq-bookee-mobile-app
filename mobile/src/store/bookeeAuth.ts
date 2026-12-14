import { create } from 'zustand';
import { ApiError } from '../api/client';
import { unregisterBookeePushDevice, bookee, bookeePublic, clearBookeeSession, setBookeeSession, type BookeeTokens } from '../api/bookee';
import { refreshWorkspace, bookeeWorkspace, resetWorkspace } from '../features/salon/bookeeWorkspace';
import { validateSalonLocations } from '../features/salon/onboarding';
import type { TranslationKey } from '../i18n/en';
import { normalizeSlMobile } from '../utils/phone';
import { normalizeProfileContact } from '../utils/profileContact';
import type { MockAppState } from './mockAppStore';

type Signup = Parameters<MockAppState['startSignUp']>[0];
export type MobileAuthResult = { ok: true } | { ok: false; errorKey: TranslationKey };
type Channel = 'phone' | 'email';
interface SignupState {
  draft: Record<string, unknown>;
  remaining: { channel: Channel; destination: string }[];
  challengeId?: string;
  identifier: string;
}
export interface ProviderTicket {
  provider: 'apple' | 'google';
  identity: { name: string; email: string };
  linkUserId?: string;
  ticket: string;
  rememberMe: boolean;
}
export interface ResetPasswordState {
  channel: Channel;
  destination: string;
  challengeId: string;
}
export const useBookeeAuthFlow = create<{
  signup: SignupState | null;
  provider: ProviderTicket | null;
  reset: ResetPasswordState | null;
}>(() => ({
  signup: null, provider: null, reset: null,
}));

const success = { ok: true } as const;
export const authFailure = (errorKey: TranslationKey): MobileAuthResult => ({ ok: false, errorKey });
const apiAuthError = (error: unknown, fallback: TranslationKey): MobileAuthResult => {
  if (error instanceof ApiError) {
    if (error.status === 429) return authFailure('ui.auth.rateLimited');
    if (error.code === 'NETWORK_ERROR') return authFailure('common.error.network');
  }
  return authFailure(fallback);
};

export async function enterBookee(tokens: BookeeTokens) {
  try {
    await setBookeeSession(tokens);
    await refreshWorkspace(true);
    useBookeeAuthFlow.setState({ signup: null, provider: null });
    return success;
  } catch {
    await clearBookeeSession().catch(() => {});
    resetWorkspace();
    return authFailure('ui.auth.sessionUnavailable');
  }
}

export async function signInWithBookee({ identifier, password, rememberMe }: Parameters<MockAppState['signInWithPassword']>[0]) {
  const contact = normalizeSlMobile(identifier) || normalizeProfileContact('email', identifier);
  if (!contact) return authFailure('ui.auth.errEnterIdentifier');
  try {
    return await enterBookee(await bookeePublic<BookeeTokens>('/auth/login', 'POST', { identifier: contact, password, rememberMe }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return authFailure('ui.auth.invalidCredentials');
    return apiAuthError(error, 'ui.auth.sessionUnavailable');
  }
}

async function advanceSignup(state: SignupState): Promise<MobileAuthResult> {
  const [next] = state.remaining;
  if (!next) {
    return enterBookee(await bookeePublic<BookeeTokens>('/auth/signup', 'POST', state.draft));
  }
  const { challengeId } = await bookeePublic<{ challengeId: string }>('/auth/otp/request', 'POST', { ...next, purpose: 'signup' });
  useBookeeAuthFlow.setState({ signup: { ...state, challengeId, identifier: next.destination } });
  bookeeWorkspace.setState({ authStage: 'otp' });
  return success;
}

export async function startBookeeSignup(input: Signup): Promise<MobileAuthResult> {
  const provider = useBookeeAuthFlow.getState().provider;
  const phone = normalizeSlMobile(input.phone ?? '');
  const email = normalizeProfileContact('email', input.email ?? '');
  if (!input.name.trim()) return authFailure('ui.auth.errFillRequired');
  if ((input.accountRole === 'OWNER' || input.phone?.trim()) && !phone) return authFailure('ui.auth.errInvalidPhone');
  if (input.email?.trim() && !email) return authFailure('ui.auth.errInvalidEmail');
  if (!phone && !email && !provider?.identity.email) return authFailure('ui.auth.errEnterIdentifier');
  if (input.password.length < 8 || input.password.length > 128 || !input.password.trim()) return authFailure('ui.auth.passwordLength');
  if (input.password !== input.confirmPassword) return authFailure('ui.auth.passwordMismatch');
  const location = input.location;
  if (input.accountRole === 'CUSTOMER' && !location) return authFailure('ui.auth.errPickCustomerLocation');
  const locations = validateSalonLocations(input.salonName ?? '', input.salonLocations ?? []);
  if (input.accountRole === 'OWNER' && input.salonName !== undefined && !locations) {
    return authFailure('ui.auth.errFillRequired');
  }
  const remaining: SignupState['remaining'] = [];
  if (phone) remaining.push({ channel: 'phone', destination: phone });
  if (email) remaining.push({ channel: 'email', destination: email });
  const draft = {
    role: input.accountRole, name: input.name.trim(), password: input.password, rememberMe: provider?.rememberMe,
    oauthTicket: provider?.ticket,
    location: location && input.accountRole === 'CUSTOMER' ? { label: location.label, latitude: location.lat, longitude: location.lng } : undefined,
    business: input.accountRole === 'OWNER' && locations ? { name: input.salonName?.trim(),
      branches: locations?.map(({ name, location: place }) => ({
        name, label: place.label, latitude: place.lat, longitude: place.lng,
      })) } : undefined,
  };
  try {
    return await advanceSignup({ draft, remaining, identifier: '' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return authFailure('ui.auth.contactInUse');
    return apiAuthError(error, 'ui.auth.sessionUnavailable');
  }
}

export async function verifyBookeeSignup(code: string): Promise<MobileAuthResult> {
  const state = useBookeeAuthFlow.getState().signup;
  if (!state) return authFailure('ui.auth.errInvalidOtp');
  try {
    if (!state.challengeId) return await advanceSignup(state);
    const [current, ...remaining] = state.remaining;
    const { proof } = await bookeePublic<{ proof: string }>('/auth/otp/verify', 'POST', { challengeId: state.challengeId, code });
    const verified = { ...state, remaining, challengeId: undefined, draft: { ...state.draft, [`${current.channel}Proof`]: proof } };
    useBookeeAuthFlow.setState({ signup: verified });
    return await advanceSignup(verified);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return authFailure('ui.auth.errInvalidOtp');
    if (error instanceof ApiError && error.status === 409) return authFailure('ui.auth.contactInUse');
    return apiAuthError(error, 'ui.auth.sessionUnavailable');
  }
}

export async function resendBookeeSignupOtp(): Promise<MobileAuthResult> {
  const state = useBookeeAuthFlow.getState().signup;
  const current = state?.remaining[0];
  if (!state || !current) return authFailure('ui.auth.sessionUnavailable');
  try {
    const { challengeId } = await bookeePublic<{ challengeId: string }>('/auth/otp/request', 'POST', { ...current, purpose: 'signup' });
    useBookeeAuthFlow.setState({ signup: { ...state, challengeId } });
    return success;
  } catch (error) {
    return apiAuthError(error, 'ui.auth.sessionUnavailable');
  }
}

export async function requestBookeePasswordReset(identifier: string): Promise<MobileAuthResult> {
  const phone = normalizeSlMobile(identifier);
  const email = phone ? '' : normalizeProfileContact('email', identifier);
  if (!phone && !email) return authFailure('ui.auth.errEnterIdentifier');
  const channel: Channel = phone ? 'phone' : 'email';
  const destination = phone || email;
  try {
    const { challengeId } = await bookeePublic<{ challengeId: string }>('/auth/otp/request', 'POST', {
      channel, destination, purpose: 'reset',
    });
    useBookeeAuthFlow.setState({ reset: { channel, destination, challengeId } });
    return success;
  } catch (error) {
    return apiAuthError(error, 'ui.auth.sessionUnavailable');
  }
}

export async function completeBookeePasswordReset(code: string, password: string, confirmPassword: string): Promise<MobileAuthResult> {
  const reset = useBookeeAuthFlow.getState().reset;
  if (!reset) return authFailure('ui.auth.sessionUnavailable');
  if (!/^\d{6}$/.test(code.trim())) return authFailure('ui.auth.errInvalidOtp');
  if (password.length < 8 || password.length > 128 || !password.trim()) return authFailure('ui.auth.passwordLength');
  if (password !== confirmPassword) return authFailure('ui.auth.passwordMismatch');
  try {
    const { proof } = await bookeePublic<{ proof: string }>('/auth/otp/verify', 'POST', {
      challengeId: reset.challengeId, code: code.trim(),
    });
    await bookeePublic('/auth/password/reset', 'POST', { proof, password });
    useBookeeAuthFlow.setState({ reset: null });
    return success;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return authFailure('ui.auth.errInvalidOtp');
    return apiAuthError(error, 'ui.auth.sessionUnavailable');
  }
}

export function cancelBookeeVerification() {
  useBookeeAuthFlow.setState({ signup: null });
  bookeeWorkspace.setState({ authStage: 'auth' });
}

export async function linkBookeeProvider(password: string) {
  const provider = useBookeeAuthFlow.getState().provider;
  if (!provider?.identity.email) return authFailure('ui.auth.sessionUnavailable');
  try {
    const tokens = await bookeePublic<BookeeTokens>('/auth/login', 'POST', {
      identifier: provider.identity.email, password, rememberMe: provider.rememberMe,
    });
    await bookeePublic('/auth/oauth/link', 'POST', { oauthTicket: provider.ticket }, tokens.accessToken);
    return await enterBookee(tokens);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return authFailure('ui.auth.invalidCredentials');
    return apiAuthError(error, 'ui.auth.sessionUnavailable');
  }
}

export async function signOutOfBookee() {
  await unregisterBookeePushDevice().catch(() => {});
  try { await bookee('/auth/logout', 'POST'); } catch { /* Clear the device session even when offline. */ }
  await clearBookeeSession().catch(() => {});
  useBookeeAuthFlow.setState({ signup: null, provider: null, reset: null });
  resetWorkspace();
}
