import { normalizeSlMobile } from './phone';

export type ProfileContactField = 'phone' | 'email';
export const DEMO_PROFILE_CODE = '123456';

export function normalizeProfileContact(field: ProfileContactField, input: string) {
  if (field === 'phone') return normalizeSlMobile(input);
  const email = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}
