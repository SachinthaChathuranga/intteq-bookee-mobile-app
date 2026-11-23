import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const sentSms: { phone: string; message: string }[] = [];
vi.mock('../src/services/sms/index.js', () => ({
  smsService: {
    sendSms: async (phone: string, message: string) => {
      sentSms.push({ phone, message });
    },
  },
}));

const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db/pool.js');
const app = createApp();

const lastCode = () => /(\d{6})/.exec(sentSms.at(-1)!.message)![1]!;

async function session(phone: string, name: string) {
  sentSms.length = 0;
  await request(app).post('/auth/otp/request').send({ phone }).expect(204);
  const res = await request(app).post('/auth/otp/verify').send({ phone, code: lastCode() }).expect(200);
  const token = res.body.accessToken as string;
  await request(app).patch('/me').set('Authorization', `Bearer ${token}`).send({ name }).expect(200);
  return { token, userId: res.body.user.id as string };
}

beforeEach(async () => {
  for (const table of [
    'salon_transactions',
    'salon_queue_entries',
    'salon_shifts',
    'invites',
    'barber_services',
    'barber_branches',
    'barber_profiles',
    'salon_appointments',
    'services',
    'working_hours',
    'role_assignments',
    'branches',
    'businesses',
    'refresh_tokens',
    'otp_codes',
  ]) {
    await pool.query(`DELETE FROM ${table}`);
  }
  await pool.query('DELETE FROM users');
});

afterAll(async () => {
  await pool.end();
});

describe('Super Admin + owner dashboard', () => {
  it('lists businesses and toggles status only for super admins', async () => {
    const owner = await session('0771110001', 'Owner One');
    const admin = await session('0771110002', 'Admin');
    await pool.query(`INSERT INTO role_assignments (user_id, role) VALUES ($1, 'SUPER_ADMIN')`, [admin.userId]);

    const branchRes = await request(app)
      .post('/owner/branches')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Main', address: 'Colombo' })
      .expect(201);
    const branchId = branchRes.body.branch.id as string;

    await request(app).get('/admin/businesses').set('Authorization', `Bearer ${owner.token}`).expect(403);

    const list = await request(app).get('/admin/businesses').set('Authorization', `Bearer ${admin.token}`).expect(200);
    expect(list.body.stats).toMatchObject({ businesses: 1, active: 1, suspended: 0, owners: 1, branches: 1 });
    const biz = list.body.businesses[0];
    expect(biz.owner_name).toBe('Owner One');

    await request(app)
      .patch(`/admin/businesses/${biz.id}/status`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ status: 'suspended' })
      .expect(403);
    await request(app)
      .patch(`/admin/businesses/${biz.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ status: 'suspended' })
      .expect(200);
    const after = await request(app).get('/admin/businesses').set('Authorization', `Bearer ${admin.token}`).expect(200);
    expect(after.body.stats).toMatchObject({ active: 0, suspended: 1 });

    // Owner summary: empty branch returns zeroed periods; strangers are rejected
    const summary = await request(app)
      .get(`/salon/branches/${branchId}/owner-summary`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(summary.body.today).toEqual({ income: 0, tips: 0, count: 0 });
    expect(summary.body.barbers).toEqual([]);
    await request(app)
      .get(`/salon/branches/${branchId}/owner-summary`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(404);
  });
});
