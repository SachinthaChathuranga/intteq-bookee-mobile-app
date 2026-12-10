import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEnvironment } from '../dist/config/environment.js';
import {
  digestCredential,
  hashPassword,
  isValidPassword,
  makeOpaqueToken,
  makeVerificationCode,
  normalizeContact,
  verifyPassword,
} from '../dist/modules/auth/credentials.js';

const env = {
  NODE_ENV: 'test',
  APP_NAME: 'Bookee',
  DATABASE_URL: 'postgresql://localhost/bookee_test',
  AUTH_ISSUER: 'http://localhost:3000',
  AUTH_TOKEN_SECRET: '11'.repeat(32),
  AUTH_CODE_SECRET: '22'.repeat(32),
};

test('environment validates secrets, optional provider setup and HTTPS in production', () => {
  const config = readEnvironment({ ...env, GOOGLE_CLIENT_IDS: 'android, ios, android' });
  assert.deepEqual(config.auth.googleAudiences, ['android', 'ios']);
  assert.equal(config.sms, null);
  assert.throws(() => readEnvironment({ ...env, AUTH_CODE_SECRET: env.AUTH_TOKEN_SECRET }), /must differ/);
  assert.throws(() => readEnvironment({ ...env, SMS_PROVIDER: 'notifylk' }), /NOTIFY_LK_USER_ID/);
  assert.throws(() => readEnvironment({ ...env, NODE_ENV: 'production' }), /must use HTTPS/);
  assert.equal(readEnvironment({ ...env, NODE_ENV: 'production', AUTH_ISSUER: 'https://api.example.test' }).swaggerEnabled, false);
});

test('contact normalization gives each Sri Lankan number and email one account identifier', () => {
  for (const phone of ['077 123 4567', '+94 77-123-4567', '94771234567']) {
    assert.equal(normalizeContact('phone', phone), '+94771234567');
  }
  assert.equal(normalizeContact('phone', '011 123 4567'), null);
  assert.equal(normalizeContact('email', ' Test@Example.Test '), 'test@example.test');
  assert.equal(normalizeContact('email', 'test@example'), null);
});

test('password verifiers use random salts and reject incorrect or missing credentials', async () => {
  const password = 'my-test-password';
  const [first, second] = await Promise.all([hashPassword(password), hashPassword(password)]);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword('other-password', first), false);
  assert.equal(await verifyPassword(password, null), false);
  assert.equal(isValidPassword('short'), false);
  assert.equal(isValidPassword(' '.repeat(12)), false);
});

test('OTP and token digests are separated by purpose', () => {
  const code = makeVerificationCode();
  const token = makeOpaqueToken();
  const key = Buffer.alloc(32);
  assert.match(code, /^\d{6}$/);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(digestCredential(key, 'signup', code), digestCredential(key, 'signup', code));
  assert.notDeepEqual(digestCredential(key, 'signup', code), digestCredential(key, 'reset', code));
});
