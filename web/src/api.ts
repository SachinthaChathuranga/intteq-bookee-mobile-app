import type { Language } from './i18n';
import type { TranslationKey } from './i18n/en';

export interface SalonCardData {
  id: string;
  name: string;
  branchName: string;
  area: string | null;
  coverUrl: string | null;
}

export interface Service {
  id: string;
  name: string;
  priceLkr: number;
  durationMinutes: number;
  description?: string | null;
}

export interface SalonDetail extends SalonCardData {
  address: string;
  publicPhone: string | null;
  timeZone: string;
  services: (Service & { category: 'STANDARD' | 'SPECIAL' | 'PACKAGE' })[];
  barbers: { id: string; name: string }[];
  hours: { day: number; opens: string; closes: string }[];
}

export interface Profile {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  language: Language;
  ownedSalons: string[];
}

export interface AccountDeletion {
  request: { id: string; requestedAt: string; status: 'PENDING' | 'IN_REVIEW' | 'COMPLETED' | 'REJECTED' } | null;
}

export interface Favourites {
  branches: SalonCardData[];
  barbers: { id: string; name: string; branchId: string; branchName: string; salonName: string }[];
}

export interface Slot {
  startAt: string;
  tightGap: boolean;
}

export const statusLabels = {
  PENDING: 'pending', SUGGESTED: 'suggested', APPROVED: 'approved', CANCELLED: 'cancelled',
  REJECTED: 'rejected', COMPLETED: 'completed', NO_SHOW: 'noShow',
} as const;

export interface Booking {
  id: string;
  branchId: string;
  branchName: string;
  salonName: string;
  barberId: string;
  barberName: string;
  bookingMode: 'SPECIFIC' | 'ANY';
  timeZone: string;
  startAt: string;
  endAt: string;
  status: keyof typeof statusLabels;
  canChange: boolean;
  tightGap: boolean;
  services: Service[];
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(code || `HTTP ${status}`);
  }
}

export async function api<T>(path: string, method = 'GET', payload?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/web${path}`, {
      method,
      credentials: 'same-origin',
      headers: payload ? { 'Content-Type': 'application/json' } : {},
      body: payload ? JSON.stringify(payload) : undefined,
    });
  } catch {
    throw new ApiError(0);
  }
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok || body === null) throw new ApiError(response.status, body?.code);
  return body as T;
}

const errorMessages: Record<string, TranslationKey> = {
  WEB_ACCOUNT_FORBIDDEN: 'webForbidden',
  INVALID_DELETION_DETAILS: 'deletionInvalidContact',
  SLOT_UNAVAILABLE: 'conflict',
  CUSTOMER_TIME_CONFLICT: 'alreadyBooked',
  BOOKING_CHANGE_CLOSED: 'changeClosed',
  SALON_UNAVAILABLE: 'salonUnavailable',
  OTP_ALREADY_ISSUED: 'otpCooldown',
  AUTH_RATE_LIMITED: 'otpCooldown',
  SERVICE_UNAVAILABLE: 'invalidInput',
};

export function errorLabel(error: unknown, fallback: TranslationKey = 'failed'): TranslationKey {
  if (!(error instanceof ApiError)) return fallback;
  if (error.code && errorMessages[error.code]) return errorMessages[error.code];
  if (!error.status) return 'connection';
  if (error.status === 400) return 'invalidInput';
  if (error.status === 401) return fallback === 'failed' ? 'signInRequired' : fallback;
  if (error.status === 503 && fallback === 'contactUnavailable') return fallback;
  return fallback;
}

export function dateLabel(start: string, timeZone: string, language: Language) {
  return new Intl.DateTimeFormat(language, { timeZone, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(start));
}

export function timeLabel(start: string, timeZone: string, language: Language) {
  return new Intl.DateTimeFormat(language, { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(start));
}

export function priceLabel(amount: number, language: Language) {
  return `Rs. ${new Intl.NumberFormat(language).format(amount)}`;
}
