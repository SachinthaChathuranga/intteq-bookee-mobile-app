/** Accepts 07X…, +94…, 94… or 7X… and returns the local 07X… format. */
export function normalizeSlMobile(input: string): string {
  const digits = input.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  const match = /^(?:94|0)?(7\d{8})$/.exec(digits);
  return match ? `0${match[1]}` : '';
}

export function isValidSlMobile(input: string): boolean {
  return Boolean(normalizeSlMobile(input));
}

export function getDialablePhone(input: string): string | undefined {
  const phone = input.trim().replace(/[\s().-]/g, '');
  return /^\+?\d{7,15}$/.test(phone) ? phone : undefined;
}
