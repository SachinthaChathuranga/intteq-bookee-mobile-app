// Single source for app identity. Final name is not decided yet (SPEC §1.1) — change it here only.
export const APP_NAME = 'BarberQ';
export const APP_SLUG = 'barberq';
export const SUPPORT_CONTACT = 'support@example.com';

export const appConfig = {
  name: APP_NAME,
  slug: APP_SLUG,
  supportContact: SUPPORT_CONTACT,
} as const;
