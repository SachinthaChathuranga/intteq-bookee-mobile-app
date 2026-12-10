import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

const keyLength = 32;
const cost = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

export type ContactChannel = 'phone' | 'email';

export function normalizeContact(channel: ContactChannel, input: string): string | null {
  if (channel === 'phone') {
    const match = /^(?:\+?94|0)?(7\d{8})$/.exec(input.trim().replace(/[\s()-]/g, ''));
    return match ? `+94${match[1]}` : null;
  }

  const email = input.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function isValidPassword(password: string) {
  return password.length >= 8 && password.length <= 128 && password.trim().length > 0;
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await passwordKey(password, salt);
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

export async function verifyPassword(password: string, hash: string | null | undefined) {
  const match = /^scrypt:([a-f0-9]{32}):([a-f0-9]{64})$/.exec(hash ?? '');
  const salt = match ? Buffer.from(match[1], 'hex') : Buffer.alloc(16);
  const expected = match ? Buffer.from(match[2], 'hex') : Buffer.alloc(keyLength);
  const derived = await passwordKey(password, salt);
  return timingSafeEqual(derived, expected) && Boolean(match);
}

function passwordKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, cost, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export function makeVerificationCode() {
  return randomInt(1_000_000).toString().padStart(6, '0');
}

export function makeOpaqueToken() {
  return randomBytes(keyLength).toString('base64url');
}

export function digestCredential(secret: Buffer, purpose: string, value: string) {
  return createHmac('sha256', secret).update(purpose).update('\0').update(value).digest();
}
