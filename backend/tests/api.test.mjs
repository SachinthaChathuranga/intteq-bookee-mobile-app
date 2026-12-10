import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { WebSocket } from 'ws';
import { createApi } from '../dist/bootstrap.js';
import { digestCredential, hashPassword } from '../dist/modules/auth/credentials.js';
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

test('Swagger exposes the authentication, customer web and Super Admin contracts', async () => {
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
    assert.deepEqual(docs.paths['/api/v1/profile/contact/otp/request'].post.security, [{ bearer: [] }]);
    assert.deepEqual(docs.paths['/api/v1/salon/branches/{branchId}/finance/summary'].get.security, [{ bearer: [] }]);
    assert.deepEqual(docs.paths['/api/v1/salon/staff/me'].get.security, [{ bearer: [] }]);
    assert.deepEqual(docs.paths['/api/v1/customer/queue/history'].get.security, [{ bearer: [] }]);
    assert.ok(docs.paths['/api/v1/profile/avatar'].post.requestBody.content['multipart/form-data']);
    assert.deepEqual(docs.paths['/api/v1/web/bookings'].get.security, [{ bookee_web: [] }]);
    assert.equal(docs.components.securitySchemes.bookee_web.in, 'cookie');
    const requestSchema = docs.components.schemas.PublicAccountDeletionInput;
    assert.deepEqual(requestSchema.required.sort(), ['identifier', 'name']);
    assert.ok(requestSchema.properties.reason.enum.includes('PRIVACY'));
    assert.equal(requestSchema.properties.reasonDetails.maxLength, 500);
    assert.equal(docs.components.schemas.DeletionQueueEntry.properties.reasonDetails.nullable, true);
    assert.ok(docs.paths['/api/v1/web/deletion-requests'].post.responses['204']);
    assert.deepEqual(docs.paths['/api/v1/admin/account-deletion-requests'].get.security, [{ bearer: [] }]);
    const visitReviewSchema = docs.paths['/api/v1/customer/visits/{paymentId}/review'].put.requestBody.content['application/json'].schema;
    const deletionSchema = docs.paths['/api/v1/admin/account-deletion-requests/{id}'].patch.requestBody.content['application/json'].schema;
    assert.equal(visitReviewSchema.$ref, '#/components/schemas/VisitReviewInput');
    assert.equal(deletionSchema.$ref, '#/components/schemas/DeletionRequestDecisionInput');
    assert.deepEqual(docs.components.schemas.VisitReviewInput.required, ['stars']);
    assert.deepEqual(docs.components.schemas.DeletionRequestDecisionInput.required, ['action']);
    for (const schema of ['ProfileInput', 'FavouriteInput', 'ServicesInput', 'BookingInput', 'BookingChangeInput']) {
      assert.ok(Object.keys(docs.components.schemas[schema].properties).length > 0, `${schema} documents its fields`);
    }
    assert.equal((await api.get('/api/v1/auth/me')).status, 401);
    const [invalid] = await api.post('oauth/challenge', { provider: 'unapproved' });
    assert.equal(invalid, 400);
  } finally {
    await app.close();
  }
});

test('customer web protects salon details and deletion requests and shares appointments with the mobile API', { skip: !testDbUrl }, async () => {
  const schema = `bookee_web_test_${randomUUID().replaceAll('-', '')}`;
  const isolated = new URL(testDbUrl);
  isolated.searchParams.set('options', `-c search_path=${schema}`);
  const database = new pg.Pool({ connectionString: testDbUrl });
  const fixtures = new pg.Pool({ connectionString: isolated.href });
  const inbox = await localInbox();
  const password = 'Bookee-example-QA';
  let app;

  try {
    await database.query(`CREATE SCHEMA ${schema}`);
    configure(isolated.href, inbox.port);
    execFileSync(process.execPath, ['dist/database/migrate.js']);
    execFileSync(process.execPath, ['dist/database/seed-web.js'], {
      env: { ...process.env, NODE_ENV: 'development', DEMO_WEB_PASSWORD: password },
    });
    const timeZone = ['UTC', 'Pacific/Honolulu', 'Asia/Colombo', 'Pacific/Auckland'].find((area) => {
      const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: area, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
      return hour >= 3 && hour <= 15;
    });
    await fixtures.query('UPDATE branches SET time_zone = $1', [timeZone]);
    const admin = await fixtures.query(
      `INSERT INTO users (name, email, password_hash, email_verified_at, registered_at)
       VALUES ('Demo Admin', 'web-admin@example.test', $1, now(), now()) RETURNING id`,
      [await hashPassword(password)],
    );
    await fixtures.query("INSERT INTO role_assignments (user_id, role) VALUES ($1, 'SUPER_ADMIN')", [admin.rows[0].id]);
    ({ app } = await createApi());
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    const apiPrefix = `${origin}/api/v1`;
    const browserOrigin = 'http://127.0.0.1:5173';
    const web = (path, { method = 'GET', body, cookie, requestOrigin = browserOrigin } = {}) => fetch(`${apiPrefix}/web${path}`, {
      method,
      headers: { Origin: requestOrigin, ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const post = (path, body, cookie) => web(path, { method: 'POST', body, cookie });
    const read = async (response, expected = 200) => {
      assert.equal(response.status, expected, await response.clone().text());
      return response.json();
    };
    const cookieFrom = (response) => {
      const header = response.headers.get('set-cookie');
      assert.match(header, /HttpOnly; SameSite=Lax/);
      return header.split(';')[0];
    };

    const cards = await read(await web('/salons'));
    assert.equal(cards.length, 3);
    assert.deepEqual(Object.keys(cards[0]).sort(), ['area', 'branchName', 'coverUrl', 'id', 'name']);
    const branchId = cards[0].id;
    const salonPath = `/salons/${branchId}`;
    assert.equal((await web(salonPath)).status, 401);
    assert.equal((await post('/auth/login', { identifier: 'web-admin@example.test', password })).status, 403);

    const email = 'web-new-customer@example.test';
    const otp = await read(await post('/auth/otp/request', { channel: 'email', destination: email, purpose: 'signup' }));
    const code = inbox.messages.at(-1).match(/verification code is (\d{6})/)[1];
    const proof = await read(await post('/auth/otp/verify', { challengeId: otp.challengeId, code }));
    const created = await post('/auth/signup', { role: 'CUSTOMER', name: 'Web Customer', password, emailProof: proof.proof, location: geo });
    const customer = await read(created);
    const customerCookie = cookieFrom(created);
    assert.equal(customer.email, email);
    assert.deepEqual(customer.ownedSalons, []);

    const ownerLogin = await post('/auth/login', { identifier: 'web-owner@example.test', password, rememberMe: true });
    const owner = await read(ownerLogin);
    assert.equal(owner.ownedSalons.length, 3);
    assert.ok(ownerLogin.headers.get('set-cookie').includes('Max-Age='));
    const ownerCookie = cookieFrom(ownerLogin);
    assert.equal((await fetch(`${apiPrefix}/auth/me`, { headers: { Cookie: ownerCookie } })).status, 401);

    const deletionPath = '/me/deletion-request';
    assert.equal((await post(deletionPath, { confirm: true })).status, 401);
    assert.equal((await post(deletionPath, { confirm: false }, customerCookie)).status, 400);
    assert.equal((await web(deletionPath, {
      method: 'POST', body: { confirm: true }, cookie: customerCookie, requestOrigin: 'https://other.example.test',
    })).status, 403);
    assert.deepEqual(await read(await web(deletionPath, { cookie: customerCookie })), { request: null });
    const deletionResponses = await Promise.all([0, 1].map(() => post(deletionPath, { confirm: true }, customerCookie)));
    const [firstDeletion, duplicateDeletion] = await Promise.all(deletionResponses.map((response) => read(response)));
    assert.equal(firstDeletion.request.status, 'PENDING');
    assert.deepEqual(duplicateDeletion, firstDeletion);
    assert.deepEqual(await read(await web(deletionPath, { cookie: customerCookie })), firstDeletion);
    assert.deepEqual(await read(await web(deletionPath, { cookie: ownerCookie })), { request: null });
    assert.deepEqual(await read(await web('/me', { cookie: customerCookie })), customer);

    assert.equal((await post('/deletion-requests', { name: 'Guest', identifier: 'invalid' })).status, 400);
    assert.equal((await post('/deletion-requests', { name: 'Guest', identifier: 'guest@example.test', reason: 'INVALID' })).status, 400);
    assert.equal((await post('/deletion-requests', { name: 'Guest', identifier: 'guest@example.test', reasonDetails: 'a'.repeat(501) })).status, 400);
    assert.equal((await web('/deletion-requests', {
      method: 'POST', body: { name: 'Guest', identifier: 'other@example.test' }, requestOrigin: 'https://other.example.test',
    })).status, 403);
    const known = { name: 'Demo Owner', identifier: 'Web-Owner@Example.Test', reason: 'PRIVACY', reasonDetails: '  Please remove my saved profile.  ' };
    const unknown = { name: 'Guest', identifier: 'unknown-deletion@example.test' };
    const detailsOnly = { name: 'Guest', identifier: 'details-only@example.test', reasonDetails: 'I have moved.' };
    const categoryOnly = { name: 'Guest', identifier: 'category-only@example.test', reason: 'DUPLICATE_ACCOUNT' };
    const submissions = await Promise.all([known, known, unknown, detailsOnly, categoryOnly].map((details) => post('/deletion-requests', details)));
    for (const response of submissions) {
      assert.equal(response.status, 204);
      assert.equal(await response.text(), '');
    }
    const adminPath = `${apiPrefix}/admin/account-deletion-requests`;
    assert.equal((await fetch(adminPath)).status, 401);
    assert.equal((await fetch(adminPath, { headers: { Cookie: ownerCookie } })).status, 401);
    const mobileLogin = (url, identifier) => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier, password }),
    });
    assert.equal((await mobileLogin(`${adminPath}/session`, 'web-owner@example.test')).status, 403);
    const mobileOwner = await read(await mobileLogin(`${apiPrefix}/auth/login`, 'web-owner@example.test'));
    assert.equal((await fetch(adminPath, { headers: { Authorization: `Bearer ${mobileOwner.accessToken}` } })).status, 403);
    const adminSession = await read(await mobileLogin(`${adminPath}/session`, 'deletion-admin@example.test'));
    const adminHeaders = { Authorization: `Bearer ${adminSession.accessToken}`, 'Content-Type': 'application/json' };
    const adminSalons = `${apiPrefix}/admin/salons`;
    assert.equal((await fetch(adminSalons, { headers: { Authorization: `Bearer ${mobileOwner.accessToken}` } })).status, 403);
    const provisioned = await read(await fetch(adminSalons, { method: 'POST', headers: adminHeaders, body: JSON.stringify({
      name: 'Verification salon', ownerName: 'Provisioned Owner', ownerPhone: '0770000999', branches: [{ ...geo, name: 'Verification branch' }],
    }) }), 201);
    assert.equal(provisioned.status, 'PUBLISHED');
    for (const [action, expected] of [['hold', 'ON_HOLD'], ['resume', 'PUBLISHED']]) {
      const updated = await read(await fetch(`${adminSalons}/${provisioned.id}/decision`, {
        method: 'POST', headers: adminHeaders, body: JSON.stringify({ action }),
      }));
      assert.equal(updated.status, expected);
    }
    assert.equal((await read(await fetch(`${adminSalons}/${provisioned.id}/name`, {
      method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ name: 'Renamed verification salon' }),
    }))).name, 'Renamed verification salon');
    const adminQueue = await read(await fetch(adminPath, { headers: adminHeaders }));
    const forOwner = adminQueue.requests.filter((item) => item.contact === 'web-owner@example.test');
    assert.equal(forOwner.length, 1);
    assert.equal(forOwner[0].matchedUserId, owner.id);
    assert.equal(forOwner[0].reason, 'PRIVACY');
    assert.equal(forOwner[0].reasonDetails, 'Please remove my saved profile.');
    const unmatched = adminQueue.requests.find((item) => item.contact === unknown.identifier);
    assert.equal(unmatched.matchedUserId, null);
    assert.equal(unmatched.reason, null);
    assert.equal(unmatched.reasonDetails, null);
    assert.equal(adminQueue.requests.find((item) => item.contact === detailsOnly.identifier).reasonDetails, 'I have moved.');
    assert.equal(adminQueue.requests.find((item) => item.contact === categoryOnly.identifier).reason, 'DUPLICATE_ACCOUNT');
    const changeRequest = (id, action, confirmed) => fetch(`${adminPath}/${id}`, {
      method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ action, confirmed }),
    });
    assert.equal((await changeRequest(forOwner[0].id, 'complete', true)).status, 409);
    assert.equal((await read(await changeRequest(forOwner[0].id, 'review'))).status, 'IN_REVIEW');
    assert.equal((await changeRequest(forOwner[0].id, 'complete')).status, 400);
    assert.equal((await read(await changeRequest(forOwner[0].id, 'complete', true))).status, 'COMPLETED');
    const closed = await read(await fetch(`${adminPath}?scope=closed`, { headers: adminHeaders }));
    assert.equal(closed.requests[0].id, forOwner[0].id);
    const ownerRequest = (await read(await web(deletionPath, { cookie: ownerCookie }))).request;
    assert.equal(ownerRequest.status, 'COMPLETED');
    assert.deepEqual(Object.keys(ownerRequest).sort(), ['id', 'requestedAt', 'status']);
    assert.deepEqual(await read(await web('/me', { cookie: ownerCookie })), owner);

    const salon = await read(await web(salonPath, { cookie: customerCookie }));
    assert.ok(salon.publicPhone);
    assert.ok(salon.address);
    const favourite = `/favourites/branches/${branchId}`;
    assert.equal((await web(favourite, { method: 'PUT', body: { saved: true }, cookie: customerCookie, requestOrigin: 'https://other.example.test' })).status, 403);
    assert.equal((await web(favourite, { method: 'PUT', body: { saved: true }, cookie: customerCookie })).status, 204);
    assert.equal((await read(await web('/favourites', { cookie: customerCookie }))).branches[0].id, branchId);

    const selection = { serviceIds: [salon.services[0].id], barberId: salon.barbers[0].id };
    const slots = await read(await post(`${salonPath}/slots`, selection, customerCookie));
    assert.ok(slots.length > 8);
    const request = { ...selection, startAt: slots[2].startAt, requestId: randomUUID() };
    const bookingPath = `${salonPath}/bookings`;
    const booking = await read(await post(bookingPath, request, customerCookie), 201);
    assert.equal(booking.status, 'PENDING');
    const reschedulePath = `/bookings/${booking.id}/slots`;
    assert.equal((await web(reschedulePath, { cookie: ownerCookie })).status, 404);
    const alternatives = await read(await web(reschedulePath, { cookie: customerCookie }));
    assert.ok(alternatives.length);
    assert.ok(alternatives.every((slot) => slot.startAt !== request.startAt));
    const retries = await Promise.all([
      post(bookingPath, request, customerCookie),
      post(bookingPath, { ...request, requestId: randomUUID() }, ownerCookie),
    ]);
    assert.equal((await read(retries[0], 201)).id, booking.id);
    assert.equal(retries[1].status, 409);
    const contested = { ...request, startAt: slots[7].startAt };
    const concurrent = await Promise.all([customerCookie, ownerCookie].map((cookie) =>
      post(bookingPath, { ...contested, requestId: randomUUID() }, cookie)));
    assert.deepEqual(concurrent.map((response) => response.status).sort(), [201, 409]);

    const mobile = await read(await fetch(`${apiPrefix}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'web-barber@example.test', password }),
    }));
    const mobileHeaders = { Authorization: `Bearer ${mobile.accessToken}`, 'Content-Type': 'application/json' };
    const staff = await read(await fetch(`${apiPrefix}/appointments/branches/${branchId}/requests`, { headers: mobileHeaders }));
    assert.equal(staff.find((item) => item.id === booking.id).requestTarget, 'BARBER');
    const changePath = `/bookings/${booking.id}/change`;
    assert.equal((await read(await post(changePath, { action: 'reschedule', startAt: slots[1].startAt }, customerCookie))).status, 'PENDING');
    const decision = (action, startAt) => fetch(`${apiPrefix}/appointments/staff/${booking.id}/decision`, {
      method: 'POST', headers: mobileHeaders, body: JSON.stringify({ action, startAt }),
    });
    assert.equal((await decision('complete')).status, 409);
    assert.equal((await read(await decision('suggest', slots[3].startAt))).status, 'SUGGESTED');
    const suggested = (await read(await web('/bookings', { cookie: customerCookie }))).find((item) => item.id === booking.id);
    assert.equal(suggested.suggestedFromStartAt, slots[1].startAt);
    assert.equal(suggested.suggestedStartAt, slots[3].startAt);
    assert.equal(suggested.suggestedBarberId, suggested.barberId);
    assert.equal((await post(changePath, { action: 'accept' }, ownerCookie)).status, 404);
    assert.equal((await read(await post(changePath, { action: 'accept' }, customerCookie))).status, 'APPROVED');
    const history = await read(await web('/bookings', { cookie: customerCookie }));
    assert.equal(history.find((item) => item.id === booking.id).status, 'APPROVED');
    assert.equal((await read(await post(changePath, { action: 'cancel' }, customerCookie))).status, 'CANCELLED');
    assert.equal((await post('/auth/logout', {}, customerCookie)).status, 204);
    assert.equal((await web('/me', { cookie: customerCookie })).status, 401);

    const changedPassword = 'Rotated-demo-test-password';
    const rerunSeed = (...args) => execFileSync(process.execPath, ['dist/database/seed-web.js', ...args], {
      env: { ...process.env, NODE_ENV: 'development', DEMO_WEB_PASSWORD: changedPassword },
    });
    const ownerApiLogin = (newPassword) => fetch(`${apiPrefix}/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'web-owner@example.test', password: newPassword }),
    });
    rerunSeed();
    assert.equal((await ownerApiLogin(changedPassword)).status, 401);
    const beforeReset = await read(await ownerApiLogin(password));
    rerunSeed('--reset-passwords');
    assert.equal((await ownerApiLogin(password)).status, 401);
    assert.equal((await ownerApiLogin(changedPassword)).status, 200);
    assert.equal((await fetch(`${apiPrefix}/auth/me`, { headers: { Authorization: `Bearer ${beforeReset.accessToken}` } })).status, 401);
    assert.equal((await post('/auth/login', { identifier: email, password })).status, 200);
  } finally {
    await app?.close();
    await inbox.close();
    await fixtures.end();
    await database.query(`DROP SCHEMA ${schema} CASCADE`);
    await database.end();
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

    const profilePath = `${await app.getUrl()}/api/v1/profile`;
    const request = (path, token, body, method = 'POST') => fetch(`${profilePath}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const newEmail = 'changed-contact@example.test';
    const contact = await request('/contact/otp/request', owner.accessToken, { channel: 'email', destination: newEmail });
    assert.equal(contact.status, 200);
    const { challengeId } = await contact.json();
    const contactCode = inbox.messages.at(-1).match(/verification code is (\d{6})/)[1];
    assert.equal((await api.post('otp/verify', { challengeId, code: contactCode }))[0], 401);
    const [, customerSession] = await api.post('login', { identifier: email, password: newPassword });
    assert.equal((await request('/contact/otp/verify', customerSession.accessToken, { challengeId, code: contactCode })).status, 401);
    const proof = await request('/contact/otp/verify', owner.accessToken, { challengeId, code: contactCode });
    assert.equal(proof.status, 200);
    const contactProof = { proof: (await proof.json()).proof };
    assert.equal((await request('/contact', customerSession.accessToken, contactProof, 'PATCH')).status, 401);
    const updated = await request('/contact', owner.accessToken, contactProof, 'PATCH');
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).email, newEmail);
    assert.equal((await request('/contact', owner.accessToken, contactProof, 'PATCH')).status, 401);
    assert.equal((await api.post('login', { identifier: newEmail, password }))[0], 200);

    const changed = await request('', owner.accessToken, { name: 'Updated Name', theme: 'dark', location: null }, 'PATCH');
    assert.equal(changed.status, 200);
    assert.equal((await changed.json()).location, null);
    const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP9sAAAAASUVORK5CYII=', 'base64');
    const form = new FormData();
    form.append('file', new Blob([imageBytes], { type: 'image/png' }), 'profile.png');
    const upload = await fetch(`${profilePath}/avatar`, {
      method: 'POST', headers: { Authorization: `Bearer ${owner.accessToken}` }, body: form,
    });
    assert.equal(upload.status, 201);
    const avatarUrl = (await upload.json()).avatarUrl;
    const image = await api.get(avatarUrl);
    assert.equal(image.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), imageBytes);
    assert.equal((await (await api.get('/api/v1/auth/me', owner.accessToken)).json()).avatarUrl, avatarUrl);

    const ownerRequest = (path, method, body, token = owner.accessToken) => fetch(`${profilePath.replace('/profile', '/owner')}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const readJson = async (response) => {
      assert.equal(response.status, 200);
      return response.json();
    };
    assert.equal((await ownerRequest('/branches', 'GET', undefined, customerSession.accessToken)).status, 403);
    const hours = [{ day: 1, opens: '09:00', closes: '19:00' }];
    const savedHours = await ownerRequest(`/branches/${assigned.id}/hours`, 'PUT', { hours });
    assert.equal(savedHours.status, 200);
    assert.deepEqual((await savedHours.json()).hours, hours);
    const template = await ownerRequest('/service-templates', 'POST', {
      name: 'Test haircut', priceLkr: 1000, durationMinutes: 30, category: 'STANDARD',
    });
    assert.equal(template.status, 201);
    const { id: templateId } = await template.json();
    const service = await ownerRequest(`/branches/${assigned.id}/service-templates/${templateId}`, 'PUT', { enabled: true });
    assert.equal(service.status, 200);
    assert.equal((await service.json()).templateId, templateId);
    const tiers = { tiers: [{ min: 1000, max: 2000, rate: 3 }, { min: 2000, max: null, rate: 5 }] };
    assert.equal((await ownerRequest('/bonus-tiers', 'PUT', tiers)).status, 200);
    assert.equal((await ownerRequest('/bonus-tiers', 'PUT', { tiers: [tiers.tiers[0], { min: 1500, max: 4000, rate: 2 }] })).status, 400);

    const invite = await ownerRequest('/team', 'POST', {
      name: 'Desk account', role: 'BARBER', hasSmartphone: false, commissionType: 'DAILY', commissionValue: 2000,
      serviceIds: [templateId], branchIds: [assigned.id],
    });
    assert.equal(invite.status, 201);
    const desk = await invite.json();
    assert.equal(desk.inviteStatus, 'NO_PHONE');
    const deskCoverage = await seed.query('SELECT 1 FROM barber_services WHERE barber_id = $1', [desk.userId]);
    assert.equal(deskCoverage.rowCount, 1);
    assert.equal((await ownerRequest('/team/' + desk.id, 'PATCH', { serviceIds: [] })).status, 200);
    assert.equal((await ownerRequest('/team/' + desk.id, 'PATCH', { serviceIds: [templateId] })).status, 200);

    const socketUrl = new URL(`${await app.getUrl()}/api/v1/realtime`);
    socketUrl.protocol = 'ws:';
    socketUrl.searchParams.set('branchId', assigned.id);
    const queueSocket = new WebSocket(socketUrl, { headers: { Authorization: `Bearer ${owner.accessToken}` } });
    const socketEvents = [];
    queueSocket.on('message', (message) => socketEvents.push(JSON.parse(String(message))));
    try {
      await new Promise((resolve, reject) => queueSocket.once('open', resolve).once('error', reject));
      const queueBase = `${await app.getUrl()}/api/v1/salon/branches/${assigned.id}`;
      const queueRequest = (path, body) => fetch(`${queueBase}${path}`, { method: 'POST',
        headers: { Authorization: `Bearer ${owner.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const serviceId = (await seed.query('SELECT id FROM services WHERE branch_id=$1 AND template_id=$2', [assigned.id, templateId])).rows[0].id;
      const floorUrl = `${queueBase}/live-floor`;
      const beforeWalkIn = await readJson(await fetch(floorUrl, { headers: { Authorization: `Bearer ${owner.accessToken}` } }));
      assert.deepEqual(beforeWalkIn.barbers[0], {
        barberId: desk.userId, staffId: desk.id, name: 'Desk account', role: 'BARBER', specialty: '',
        hasApp: false, acceptsAppointments: true, avatarUrl: null, serviceIds: [serviceId],
      });
      assert.equal(beforeWalkIn.entries.length, 0);
      assert.equal(beforeWalkIn.shifts.length, 0);
      assert.equal(beforeWalkIn.branch.id, assigned.id);
      assert.equal(beforeWalkIn.services[0].templateId, templateId);
      assert.equal((await api.get('/api/v1/salon/staff/me', customerSession.accessToken)).status, 200);
      const walkIn = { requestId: randomUUID(), serviceIds: [serviceId], customerName: 'Walk-in test' };
      const entry = await queueRequest('/walk-ins', walkIn);
      assert.equal(entry.status, 201);
      const queued = await entry.json();
      assert.equal(queued.tokenNumber, 1);
      assert.equal((await (await queueRequest('/walk-ins', walkIn)).json()).id, queued.id);
      const called = await Promise.all([1, 2].map(() => queueRequest('/queue/call-next', { barberId: desk.userId })));
      assert.deepEqual(called.map((item) => item.status), [200, 200]);
      const picks = (await Promise.all(called.map((item) => item.text()))).filter(Boolean).map(JSON.parse).filter(Boolean);
      assert.deepEqual(picks.map((entry) => entry.id), [queued.id]);
      assert.equal((await queueRequest(`/queue/${queued.id}/seat`, {})).status, 200);
      assert.equal((await queueRequest(`/queue/${queued.id}/complete`, { amountLkr: 900 })).status, 400);
      const payment = await queueRequest(`/queue/${queued.id}/complete`, {});
      assert.equal(payment.status, 200);
      assert.equal((await payment.json()).amountLkr, 1000);
      assert.ok(socketEvents.some((event) => event.type === 'queue.changed' && event.branchId === assigned.id));

      const floor = await readJson(await fetch(floorUrl, { headers: { Authorization: `Bearer ${owner.accessToken}` } }));
      const date = floor.date;
      const yesterday = new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);
      const on = (path, method, body, token = owner.accessToken) => fetch(`${queueBase}${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const expense = { date, category: 'TEA', amountLkr: 100 };
      assert.equal((await on('/finance/expenses', 'POST', expense, customerSession.accessToken)).status, 201);
      assert.equal((await on('/finance/expenses', 'POST', { ...expense, date: yesterday }, customerSession.accessToken)).status, 201);
      assert.equal((await on('/finance/opening', 'PUT', { date: yesterday, openingLkr: 10 }, customerSession.accessToken)).status, 403);
      assert.equal((await on('/finance/opening', 'PUT', { date: yesterday, openingLkr: 250 })).status, 200);
      const advance = await on(`/staff/${desk.id}/advances`, 'POST', { amountLkr: 5000, requestId: randomUUID() });
      assert.equal(advance.status, 201);
      const work = `${await app.getUrl()}/api/v1/salon/staff/${desk.id}/work-history?from=${date}&to=${date}`;
      const history = async () => readJson(await fetch(work, { headers: { Authorization: `Bearer ${owner.accessToken}` } }));
      const workBeforeSettlement = await history();
      assert.equal(workBeforeSettlement.days[0].bookingCount, 1);
      assert.equal(workBeforeSettlement.days[0].completed, 1);
      assert.equal(workBeforeSettlement.days[0].workDurationIncomplete, false);
      assert.equal(workBeforeSettlement.days[0].balanceLkr, -3000);
      assert.equal(workBeforeSettlement.days[0].cashDueLkr, 0);
      assert.equal(workBeforeSettlement.days[0].carriedAdvanceLkr, 3000);
      const settlement = await on(`/staff/${desk.id}/settlements`, 'POST', { dates: [date], expectedCashLkr: 0, requestId: randomUUID() });
      assert.equal(settlement.status, 201);
      const workAfterSettlement = await history();
      assert.equal(workAfterSettlement.outstandingAdvancesLkr, 3000);
      assert.equal(workAfterSettlement.advances[0].deductions[0].amountLkr, 2000);
      const drawer = await readJson(await on(`/finance/cashier?date=${date}`, 'GET'));
      assert.equal(drawer.cashIncomeLkr, 1000);
      assert.equal(drawer.expensesLkr, 100);
      assert.equal(drawer.payoutsLkr, 5000);
      assert.equal(drawer.openingLkr, 150);
      const period = await readJson(await on(`/finance/summary?from=${yesterday}&to=${date}`, 'GET'));
      assert.equal(period.completedCount, 1);
      assert.equal(period.incomeLkr, 1000);
      assert.equal(period.expenseTotalLkr, 200);
      assert.equal(period.openingLkr, 250);
      assert.equal(period.paymentsByStaff[0].amountLkr, 5000);
      assert.equal((await on(`/finance/summary?from=${yesterday}&to=${date}`, 'GET', undefined, customerSession.accessToken)).status, 403);
      assert.equal((await on('/finance/close', 'POST', { date, countedLkr: 50, carryLkr: 30 })).status, 200);
      const closed = await readJson(await on(`/finance/summary?from=${date}&to=${date}`, 'GET', undefined, customerSession.accessToken));
      assert.equal(closed.nextDayCashLkr, 30);
      assert.equal(closed.canVerify, false);
      assert.equal((await on('/finance/expenses', 'POST', expense)).status, 409);
      assert.equal((await on('/finance/reopen', 'POST', { date })).status, 200);
      assert.equal((await on('/finance/expenses', 'POST', expense)).status, 201);
      const report = await readJson(await ownerRequest(`/reports?from=${date}&to=${date}`, 'GET'));
      assert.equal(report.transactions[0].amountLkr, 1000);
      const transaction = report.transactions[0];
      assert.equal(transaction.staffId, desk.id);
      assert.equal(transaction.queueEntryId, queued.id);
      assert.equal(transaction.source, 'WALK_IN_ANON');
      assert.equal(transaction.services[0].name, 'Test haircut');
      assert.ok(transaction.startedAt);
      const pdf = await ownerRequest(`/reports/transactions.pdf?from=${date}&to=${date}&language=si`, 'GET');
      assert.equal(pdf.status, 200);
      assert.equal(pdf.headers.get('content-type'), 'application/pdf');
      assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
      const noShow = (await seed.query(`INSERT INTO appointments
        (customer_id,branch_id,barber_id,request_id,booking_mode,request_target,status,start_at,end_at)
        VALUES ($1,$2,$3,$4,'SPECIFIC','DESK','NO_SHOW',$5::date::timestamp AT TIME ZONE 'Asia/Colombo',
          ($5::date::timestamp+interval '30 minutes') AT TIME ZONE 'Asia/Colombo') RETURNING id`,
      [ownerProfile.id,assigned.id,desk.userId,randomUUID(),yesterday])).rows[0];
      await seed.query(`INSERT INTO salon_queue (branch_id,barber_id,appointment_id,customer_name,source,status,service_date,created_by)
        VALUES ($1,$2,$3,'No-show guest','APPOINTMENT','NO_SHOW',$4,$5)`,
      [assigned.id,desk.userId,noShow.id,yesterday,ownerProfile.id]);
      const previous = await readJson(await api.get(`/api/v1/salon/staff/${desk.id}/work-history?from=${yesterday}&to=${yesterday}`, owner.accessToken));
      assert.equal(previous.days[0].date, yesterday);
      assert.equal(previous.days[0].bookingCount, 1);
      assert.equal(previous.days[0].completed, 0);
      assert.equal(previous.days[0].workSeconds, 0);
      const previousDate = new Date(Date.parse(yesterday) - 86_400_000).toISOString().slice(0, 10);
      await seed.query('UPDATE salon_payouts SET service_date=$2 WHERE id=$1', [workAfterSettlement.advances[0].id, previousDate]);
      await seed.query(`INSERT INTO salon_workdays (staff_id,branch_id,service_date,recorded_by,commission_type,commission_value,bonus_enabled)
        VALUES ($1,$2,$3,$4,'DAILY',2000,false)`, [desk.id,assigned.id,yesterday,ownerProfile.id]);
      const beforeDeduction = await readJson(await api.get(`/api/v1/salon/staff/${desk.id}/work-history?from=${yesterday}&to=${yesterday}`, owner.accessToken));
      assert.equal(beforeDeduction.days[0].earlierAdvanceLkr, 2000);
      assert.equal(beforeDeduction.days[0].cashDueLkr, 0);
      assert.equal(beforeDeduction.days[0].carriedAdvanceLkr, 1000);
      assert.equal((await on(`/staff/${desk.id}/settlements`, 'POST', { dates: [yesterday], expectedCashLkr: 0, requestId: randomUUID() },
        customerSession.accessToken)).status, 201);
      assert.equal((await history()).advances[0].outstanding, 1000);
      const walkInHistory = (await seed.query(`INSERT INTO salon_queue
        (branch_id,barber_id,customer_id,customer_name,source,status,service_date,created_by)
        VALUES ($1,$2,$3,'Test Customer','WALK_IN_VERIFIED','NO_SHOW',$4,$5) RETURNING id`,
      [assigned.id,desk.userId,profile.id,yesterday,ownerProfile.id])).rows[0];
      const queueHistory = `/api/v1/customer/queue/history?from=${yesterday}&to=${yesterday}`;
      const customerQueueHistory = await readJson(await api.get(queueHistory, customerSession.accessToken));
      assert.deepEqual(customerQueueHistory.map(({ id }) => id), [walkInHistory.id]);
      assert.deepEqual(await readJson(await api.get(queueHistory, owner.accessToken)), []);
    } finally {
      queueSocket.terminate();
    }
    assert.equal((await ownerRequest('/team/' + desk.id, 'DELETE')).status, 204);
    assert.ok((await (await ownerRequest('/team/' + desk.id, 'GET')).json()).archivedAt);
    const managerInvite = await ownerRequest('/team', 'POST', {
      name: 'Branch manager', identifier: email, role: 'MANAGER', hasSmartphone: true,
      commissionType: 'DAILY', commissionValue: 1500, serviceIds: [templateId], branchIds: [assigned.id],
    });
    assert.equal(managerInvite.status, 201);
    const manager = await managerInvite.json();
    const acceptance = await fetch(`${await app.getUrl()}/api/v1/staff-invitations/${manager.id}/accept`, {
      method: 'POST', headers: { Authorization: `Bearer ${customerSession.accessToken}` },
    });
    assert.equal(acceptance.status, 204);
    const memberships = await readJson(await api.get('/api/v1/salon/staff/me', customerSession.accessToken));
    assert.equal(memberships[0].id, manager.id);
    assert.equal(memberships[0].canPerformServices, true);
  } finally {
    await app?.close();
    await inbox.close();
    await seed.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
});
