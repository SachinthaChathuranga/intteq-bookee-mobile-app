import assert from 'node:assert/strict';
import http from 'node:http';
import { test } from 'node:test';
import { readEnvironment } from '../dist/config/environment.js';
import { MediaStorageService, signAzureBlobRequest } from '../dist/services/storage/media-storage.service.js';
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

test('environment validates Azure Blob Storage configuration', () => {
  const sampleKey = Buffer.alloc(32, 7).toString('base64');
  const defaultConfig = readEnvironment(env);
  assert.equal(defaultConfig.media.storage, 'database');
  assert.equal(defaultConfig.media.azure, null);

  assert.throws(() => readEnvironment({ ...env, MEDIA_STORAGE: 'azure' }), /account name/i);

  const fromConn = readEnvironment({
    ...env,
    MEDIA_STORAGE: 'azure',
    AZURE_STORAGE_CONNECTION_STRING: `DefaultEndpointsProtocol=https;AccountName=bookeemedia;AccountKey=${sampleKey};EndpointSuffix=core.windows.net`,
    AZURE_STORAGE_CONTAINER: 'bookee-media',
  });
  assert.equal(fromConn.media.storage, 'azure');
  assert.equal(fromConn.media.azure?.accountName, 'bookeemedia');
  assert.equal(fromConn.media.azure?.endpoint, 'https://bookeemedia.blob.core.windows.net');
  assert.equal(fromConn.media.azure?.publicUrl, null);

  const fromKeys = readEnvironment({
    ...env,
    NODE_ENV: 'production',
    AUTH_ISSUER: 'https://api.example.test',
    MEDIA_STORAGE: 'azure',
    AZURE_STORAGE_ACCOUNT_NAME: 'bookeemedia',
    AZURE_STORAGE_ACCOUNT_KEY: sampleKey,
    AZURE_STORAGE_CONTAINER: 'bookee-media',
    AZURE_STORAGE_PUBLIC_URL: 'https://bookeemedia.blob.core.windows.net/bookee-media/',
  });
  assert.equal(fromKeys.media.azure?.publicUrl, 'https://bookeemedia.blob.core.windows.net/bookee-media');

  assert.throws(() => readEnvironment({
    ...env,
    NODE_ENV: 'production',
    AUTH_ISSUER: 'https://api.example.test',
    MEDIA_STORAGE: 'azure',
    AZURE_STORAGE_ACCOUNT_NAME: 'bookeemedia',
    AZURE_STORAGE_ACCOUNT_KEY: sampleKey,
    AZURE_STORAGE_CONTAINER: 'bookee-media',
    AZURE_STORAGE_PUBLIC_URL: 'http://media.example.test',
  }), /unsupported URL scheme/);
});

test('MediaStorageService signs and performs Azure Blob PUT, GET, and DELETE requests', async () => {
  const sampleKey = Buffer.alloc(32, 9).toString('base64');
  const signed = signAzureBlobRequest({
    method: 'PUT',
    endpoint: 'https://bookeemedia.blob.core.windows.net',
    accountName: 'bookeemedia',
    accountKey: sampleKey,
    container: 'bookee-media',
    blobName: 'media/test-id.jpg',
    body: Buffer.from('hello'),
    contentType: 'image/jpeg',
    cacheControl: 'public, max-age=31536000, immutable',
    now: new Date('2026-12-14T00:00:00.000Z'),
  });
  assert.equal(signed.url, 'https://bookeemedia.blob.core.windows.net/bookee-media/media/test-id.jpg');
  assert.equal(signed.headers['x-ms-blob-type'], 'BlockBlob');
  assert.equal(signed.headers['x-ms-version'], '2023-11-03');
  assert.equal(signed.headers['Content-Length'], '5');
  assert.match(signed.headers.Authorization, /^SharedKey bookeemedia:[A-Za-z0-9+/]+={0,2}$/);

  const blobs = new Map();
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({
      method: req.method,
      url: req.url,
      auth: req.headers.authorization,
      blobType: req.headers['x-ms-blob-type'],
      contentType: req.headers['content-type'],
    });
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      if (req.method === 'PUT') {
        blobs.set(req.url, Buffer.concat(chunks));
        res.statusCode = 201;
        res.end();
        return;
      }
      if (req.method === 'GET') {
        const hit = blobs.get(req.url);
        if (!hit) { res.statusCode = 404; res.end(); return; }
        res.statusCode = 200;
        res.end(hit);
        return;
      }
      if (req.method === 'DELETE') {
        blobs.delete(req.url);
        res.statusCode = 202;
        res.end();
        return;
      }
      res.statusCode = 405;
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const endpoint = `http://127.0.0.1:${address.port}/bookeemedia`;
  try {
    const config = readEnvironment({
      ...env,
      MEDIA_STORAGE: 'azure',
      AZURE_STORAGE_CONNECTION_STRING: `DefaultEndpointsProtocol=http;AccountName=bookeemedia;AccountKey=${sampleKey};BlobEndpoint=${endpoint}`,
      AZURE_STORAGE_CONTAINER: 'bookee-media',
    });
    const storage = new MediaStorageService(config);
    assert.equal(storage.isExternal, true);
    const key = storage.buildKey('11111111-1111-4111-8111-111111111111', 'image/jpeg');
    assert.equal(key, 'media/11111111-1111-4111-8111-111111111111.jpg');
    assert.equal(storage.publicUrlFor(key), null);

    const payload = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    await storage.putObject(key, 'image/jpeg', payload);
    const loaded = await storage.getObject(key);
    assert.deepEqual(loaded, payload);
    await storage.deleteObject(key);
    assert.equal(await storage.getObject(key), null);
    assert.equal(requests.length, 4);
    assert.equal(requests[0].blobType, 'BlockBlob');
    assert.equal(requests[0].contentType, 'image/jpeg');
    assert.match(requests[0].auth, /^SharedKey bookeemedia:/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
