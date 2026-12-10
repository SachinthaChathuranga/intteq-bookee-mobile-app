import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { createApi } from '../dist/bootstrap.js';
import { digestCredential } from '../dist/modules/auth/credentials.js';
import { PROVIDER_KEYS } from '../dist/modules/auth/oauth.service.js';

const testDbUrl = process.env.TEST_DATABASE_URL;
const geo = { label: 'Colombo', latitude: 6.927, longitude: 79.861 };

function configure(databaseUrl, smtpPort) {
  Object.assign(process.env, {
    NODE_ENV: 'test', APP_NAME: 'Bookee', DATABASE_URL: databaseUrl,
    AUTH_ISSUER: 'http://localhost', AUTH_TOKEN_SECRET: randomBytes(32).toString('hex'),
    AUTH_CODE_SECRET: randomBytes(32).toString('hex'), SWAGGER_ENABLED: 'true',
    GOOGLE_CLIENT_IDS: 'test-google-client', APPLE_CLIENT_IDS: 'test-apple-client',
    SMS_PROVIDER: 'disabled', SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtpPort),
    SMTP_SECURE: 'false', EMAIL_FROM: 'test@example.test', SMTP_USER: '', SMTP_PASSWORD: '',
    TRUST_CLOUDFLARE_CLIENT_IP: 'false',
  });
}

async function listen(app) {
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  return {
    get: (path, token) => fetch(`${origin}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }),
    post: async (path, body, token) => {
      const response = await fetch(`${origin}/api/v1/auth/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify(body),
      });
      return [response.status, response.status === 204 ? null : await response.json()];
    },
  };
}

async function localInbox() {
  const messages = [];
  const server = createServer((socket) => {
    socket.setEncoding('utf8');
    socket.write('220 local.test ESMTP\r\n');
    let pending = '';
    let lines = null;
    socket.on('data', (chunk) => {
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\r\n')) !== -1) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (lines) {
          if (line === '.') {
            messages.push(lines.join('\n'));
            lines = null;
            socket.write('250 message accepted\r\n');
          } else lines.push(line);
        } else if (line === 'DATA') {
          lines = [];
          socket.write('354 send data\r\n');
        } else if (line === 'QUIT') {
          socket.end('221 bye\r\n');
        } else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  return { port: server.address().port, messages, close: () => new Promise((resolve) => server.close(resolve)) };
}

test('Swagger exposes the authentication endpoints and guard', async () => {
  configure('postgresql://localhost:1/bookee_unused', 1025);
  const { app } = await createApi();
  try {
    const api = await listen(app);
    const health = await api.get('/api/v1/health/live');
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('cache-control'), 'no-store');
    assert.equal((await api.get('/api/v1/health')).status, 503);
    const docs = await (await api.get('/docs-json')).json();
    assert.ok(docs.paths['/api/v1/auth/oauth/exchange'].post);
    assert.deepEqual(docs.paths['/api/v1/auth/me'].get.security, [{ bearer: [] }]);
    assert.equal((await api.get('/api/v1/auth/me')).status, 401);
    const [invalid] = await api.post('oauth/challenge', { provider: 'unapproved' });
    assert.equal(invalid, 400);
  } finally {
    await app.close();
  }
});

test('PostgreSQL foundation supports OTP, social linking, session rotation, and branch scopes', { skip: !testDbUrl }, async () => {
  const schema = `bookee_test_${randomUUID().replaceAll('-', '')}`;
  const isolated = new URL(testDbUrl);
  isolated.searchParams.set('options', `-c search_path=${schema}`);
  const admin = new pg.Pool({ connectionString: testDbUrl });
  const seed = new pg.Pool({ connectionString: isolated.href });
  const inbox = await localInbox();
  let app;

  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    configure(isolated.href, inbox.port);
    const migrate = () => execFileSync(process.execPath, ['dist/database/migrate.js'], { encoding: 'utf8' });
    assert.match(migrate(), /Applied database migrations/);
    assert.match(migrate(), /schema is up to date/);
    ({ app } = await createApi());
    const api = await listen(app);
    assert.equal((await api.get('/api/v1/health')).status, 200);

    const email = 'test-customer@example.test';
    const password = 'Example-test-password';
    const [otpStatus, otp] = await api.post('otp/request', { channel: 'email', destination: email, purpose: 'signup' });
    assert.equal(otpStatus, 200, JSON.stringify(otp));
    const code = inbox.messages.at(-1).match(/verification code is (\d{6})/)[1];
    const [verifiedStatus, verification] = await api.post('otp/verify', { challengeId: otp.challengeId, code });
    assert.equal(verifiedStatus, 200, JSON.stringify(verification));
    const [signupStatus, signup] = await api.post('signup', {
      role: 'CUSTOMER', name: 'Test Customer', emailProof: verification.proof, password, location: geo, rememberMe: true,
    });
    assert.equal(signupStatus, 200, JSON.stringify(signup));
    const profile = await (await api.get('/api/v1/auth/me', signup.accessToken)).json();
    assert.deepEqual(profile.roles, ['CUSTOMER']);
    assert.equal(profile.email, email);
    assert.equal((await api.post('otp/verify', { challengeId: otp.challengeId, code }))[0], 401);
    assert.equal((await api.post('login', { identifier: email, password: 'not-the-password' }))[0], 401);
    assert.equal((await api.post('login', { identifier: email, password }))[0], 200);

    const refresh = await Promise.all([
      api.post('refresh', { refreshToken: signup.refreshToken }),
      api.post('refresh', { refreshToken: signup.refreshToken }),
    ]);
    assert.deepEqual(refresh.map(([status]) => status).sort(), [200, 401]);
    const session = refresh.find(([status]) => status === 200)[1];

    const { privateKey, publicKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'bookee-test';
    const keyResolver = createLocalJWKSet({ keys: [jwk] });
    Object.assign(app.get(PROVIDER_KEYS), { google: keyResolver, apple: keyResolver });
    const google = async () => {
      const [status, challenge] = await api.post('oauth/challenge', { provider: 'google' });
      assert.equal(status, 200);
      const signed = async (audience, nonce = challenge.nonce) => new SignJWT({
        email, email_verified: true, hd: 'example.test', nonce, role: 'SUPER_ADMIN',
      }).setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).setSubject('stable-google-id')
        .setIssuer('https://accounts.google.com').setAudience(audience).setIssuedAt().setExpirationTime('5m').sign(privateKey);
      const request = { provider: 'google', challengeId: challenge.challengeId };
      assert.equal((await api.post('oauth/exchange', { ...request, idToken: await signed('other-client') }))[0], 401);
      assert.equal((await api.post('oauth/exchange', { ...request, idToken: await signed('test-google-client', 'other-nonce') }))[0], 401);
      const idToken = await signed('test-google-client');
      const [exchangeStatus, exchange] = await api.post('oauth/exchange', { ...request, idToken });
      assert.equal(exchangeStatus, 200, JSON.stringify(exchange));
      assert.equal((await api.post('oauth/exchange', { ...request, idToken }))[0], 401);
      return exchange;
    };
    const ticket = await google();
    assert.equal(ticket.status, 'LINK_REQUIRED');
    assert.equal((await api.post('oauth/link', { oauthTicket: ticket.oauthTicket }))[0], 401);
    assert.equal((await api.post('oauth/link', { oauthTicket: ticket.oauthTicket }, session.accessToken))[0], 204);
    const social = await google();
    assert.equal(social.status, 'SIGNED_IN');
    const socialProfile = await (await api.get('/api/v1/auth/me', social.accessToken)).json();
    assert.equal(socialProfile.id, profile.id);
    assert.deepEqual(socialProfile.roles, ['CUSTOMER']);

    const [, apple] = await api.post('oauth/challenge', { provider: 'apple' });
    const appleEmail = 'relay@example.test';
    const appleToken = await new SignJWT({ email: appleEmail, email_verified: 'true', nonce: apple.nonce })
      .setProtectedHeader({ alg: 'RS256', kid: jwk.kid }).setSubject('stable-apple-id')
      .setIssuer('https://appleid.apple.com').setAudience('test-apple-client').setIssuedAt().setExpirationTime('5m').sign(privateKey);
    const [appleStatus, appleExchange] = await api.post('oauth/exchange', {
      provider: 'apple', challengeId: apple.challengeId, idToken: appleToken,
    });
    assert.equal(appleStatus, 200, JSON.stringify(appleExchange));
    assert.equal(appleExchange.status, 'ONBOARDING_REQUIRED');
    assert.equal(appleExchange.verifiedEmail, appleEmail);
    const phoneProof = randomBytes(32).toString('base64url');
    const digest = digestCredential(Buffer.from(process.env.AUTH_CODE_SECRET, 'hex'), 'otp-proof', phoneProof);
    await seed.query(
      `INSERT INTO auth_otps (channel, destination, purpose, code_digest, expires_at, proof_digest, proof_expires_at)
       VALUES ('phone', '+94771234567', 'signup', $1, now(), $1, now() + interval '10 minutes')`, [digest],
    );
    const business = { name: 'Test Business', branches: [{ ...geo, name: 'Branch A' }, { ...geo, name: 'Branch B' }] };
    const [ownerStatus, owner] = await api.post('signup', {
      role: 'OWNER', name: 'Test Owner', password, phoneProof, oauthTicket: appleExchange.oauthTicket, business,
    });
    assert.equal(ownerStatus, 200, JSON.stringify(owner));
    const ownerProfile = await (await api.get('/api/v1/auth/me', owner.accessToken)).json();
    assert.deepEqual(ownerProfile.roles, ['CUSTOMER', 'OWNER']);
    assert.equal(ownerProfile.email, appleEmail);
    assert.equal(ownerProfile.workspaces[0].businessStatus, 'PENDING');
    const branches = await seed.query(
      'SELECT br.id, br.business_id, b.status FROM branches br JOIN businesses b ON b.id = br.business_id WHERE b.owner_id = $1 ORDER BY br.name',
      [ownerProfile.id],
    );
    assert.equal(branches.rowCount, 2);
    assert.ok(branches.rows.every((branch) => branch.status === 'PENDING'));
    const [assigned, unassigned] = branches.rows;
    const branchRoute = (id) => `/api/v1/workspaces/branches/${id}`;
    assert.equal((await api.get(branchRoute(assigned.id), social.accessToken)).status, 403);
    await seed.query(
      "INSERT INTO role_assignments (user_id, role, business_id, branch_id) VALUES ($1, 'MANAGER', $2, $3)",
      [profile.id, assigned.business_id, assigned.id],
    );
    assert.equal((await api.get(branchRoute(assigned.id), social.accessToken)).status, 200);
    assert.equal((await api.get(branchRoute(unassigned.id), social.accessToken)).status, 403);
    assert.equal((await api.get(branchRoute(unassigned.id), owner.accessToken)).status, 200);
    assert.equal((await api.post('logout', {}, social.accessToken))[0], 204);
    assert.equal((await api.get('/api/v1/auth/me', social.accessToken)).status, 401);
    const [, reset] = await api.post('otp/request', { channel: 'email', destination: email, purpose: 'reset' });
    const resetCode = inbox.messages.at(-1).match(/verification code is (\d{6})/)[1];
    const [, resetProof] = await api.post('otp/verify', { challengeId: reset.challengeId, code: resetCode });
    const newPassword = 'Updated-test-password';
    assert.equal((await api.post('password/reset', { proof: resetProof.proof, password: newPassword }))[0], 204);
    assert.equal((await api.get('/api/v1/auth/me', session.accessToken)).status, 401);
    assert.equal((await api.post('login', { identifier: email, password }))[0], 401);
    assert.equal((await api.post('login', { identifier: email, password: newPassword }))[0], 200);
  } finally {
    await app?.close();
    await inbox.close();
    await seed.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});
