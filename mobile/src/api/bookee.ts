import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { BOOKEE_API_URL } from '../config/api';
import { ApiError, apiRequest } from './client';

export interface BookeeTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
}

export type BookeeRole = 'SUPER_ADMIN' | 'OWNER' | 'MANAGER' | 'BARBER' | 'RECEPTIONIST';
export type BusinessStatus = 'PENDING' | 'PUBLISHED' | 'ON_HOLD' | 'REJECTED';

export interface BookeeProfile {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  avatarUrl: string | null;
  language: 'en' | 'si' | 'ta';
  theme: 'system' | 'light' | 'dark';
  location: { label: string; latitude: number; longitude: number } | null;
  roles: (BookeeRole | 'CUSTOMER')[];
  workspaces: { role: BookeeRole; businessId: string | null; branchId: string | null;
    businessName: string | null; branchName: string | null; businessStatus: BusinessStatus | null }[];
}

export const useBookeeSession = create<{ tokens: BookeeTokens | null; revision: number }>(() => ({
  tokens: null, revision: 0,
}));

const sessionKey = 'bookee.live.refresh';
const secureOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let storageWrite: Promise<void> = Promise.resolve();
let refreshInFlight: Promise<BookeeTokens> | undefined;

function saveRefresh(token: string | null) {
  if (Platform.OS === 'web') return Promise.resolve();
  const write = storageWrite.then(() => token
    ? SecureStore.setItemAsync(sessionKey, token, secureOptions)
    : SecureStore.deleteItemAsync(sessionKey, secureOptions));
  storageWrite = write.catch(() => {});
  return write;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export function bookeePublic<T>(path: string, method: Method = 'GET', body?: unknown, bearer?: string) {
  if (!BOOKEE_API_URL) throw new ApiError(0, 'NETWORK_ERROR');
  return apiRequest<T>(path, { baseUrl: BOOKEE_API_URL, method, body, auth: false, bearer });
}

export async function setBookeeSession(tokens: BookeeTokens) {
  const revision = useBookeeSession.getState().revision + 1;
  useBookeeSession.setState({ tokens, revision });
  await saveRefresh(tokens.refreshToken);
}

export async function clearBookeeSession() {
  useBookeeSession.setState((state) => ({ tokens: null, revision: state.revision + 1 }));
  await saveRefresh(null);
}

export async function restoreBookeeSession() {
  if (Platform.OS === 'web' || !BOOKEE_API_URL) return false;
  const refreshToken = await SecureStore.getItemAsync(sessionKey, secureOptions);
  if (!refreshToken) return false;
  try {
    await setBookeeSession(await bookeePublic<BookeeTokens>('/auth/refresh', 'POST', { refreshToken }));
    return true;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) await clearBookeeSession();
    return false;
  }
}

async function rotateRefresh(tokens: BookeeTokens, revision: number) {
  if (!tokens.refreshToken) {
    await clearBookeeSession();
    throw new ApiError(401, 'SESSION_EXPIRED');
  }
  refreshInFlight ??= (async () => {
    try {
      const refreshed = await bookeePublic<BookeeTokens>('/auth/refresh', 'POST', { refreshToken: tokens.refreshToken });
      if (useBookeeSession.getState().revision !== revision) throw new ApiError(401, 'SESSION_EXPIRED');
      useBookeeSession.setState({ tokens: refreshed });
      await saveRefresh(refreshed.refreshToken);
      return refreshed;
    } catch (error) {
      if (error instanceof ApiError && error.status === 401 && useBookeeSession.getState().revision === revision) {
        await clearBookeeSession();
      }
      throw error;
    } finally {
      refreshInFlight = undefined;
    }
  })();
  return refreshInFlight;
}

export async function refreshBookeeAccessToken() {
  const { tokens, revision } = useBookeeSession.getState();
  if (!tokens?.refreshToken) return null;
  try {
    return (await rotateRefresh(tokens, revision)).accessToken;
  } catch {
    return null;
  }
}

export async function bookee<T = void>(path: string, method: Method = 'GET', body?: unknown): Promise<T> {
  const { tokens, revision } = useBookeeSession.getState();
  if (!tokens) throw new ApiError(401, 'SESSION_EXPIRED');
  try {
    return await bookeePublic<T>(path, method, body, tokens.accessToken);
  } catch (error) {
    const current = useBookeeSession.getState();
    if (!(error instanceof ApiError) || error.status !== 401 || current.revision !== revision || !current.tokens) throw error;
    const next = current.tokens === tokens ? await rotateRefresh(tokens, revision) : current.tokens;
    if (useBookeeSession.getState().revision !== revision) throw new ApiError(401, 'SESSION_EXPIRED');
    return bookeePublic<T>(path, method, body, next.accessToken);
  }
}

export function mediaUri(path?: string | null) {
  if (!path) return undefined;
  if (path.startsWith('/api/v1/')) return BOOKEE_API_URL.replace(/\/api\/v1$/, '') + path;
  return /^https?:\/\//.test(path) ? path : undefined;
}

let pushDevice: { id: string; revision: number } | undefined;

export async function registerBookeePushDevice(token: string, platform: 'ios' | 'android') {
  const revision = useBookeeSession.getState().revision;
  const { id } = await bookee<{ id: string }>('/notifications/devices', 'PUT', { token, platform });
  if (revision === useBookeeSession.getState().revision) pushDevice = { id, revision };
}

export async function unregisterBookeePushDevice() {
  if (pushDevice?.revision !== useBookeeSession.getState().revision) return;
  await bookee(`/notifications/devices/${pushDevice.id}`, 'DELETE');
  pushDevice = undefined;
}
