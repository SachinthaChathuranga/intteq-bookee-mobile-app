import 'reflect-metadata';
import { parseArgs } from 'node:util';
import { readEnvironment } from '../config/environment.js';
import { hashPassword, isValidPassword, verifyPassword } from '../modules/auth/credentials.js';
import { Database } from './database.js';

const accounts = [
  { id: '10000000-0000-4000-8000-000000000001', name: 'Demo Customer', email: 'web-customer@example.test' },
  { id: '10000000-0000-4000-8000-000000000002', name: 'Demo Owner', email: 'web-owner@example.test' },
  { id: '10000000-0000-4000-8000-000000000003', name: 'Demo Barber', email: 'web-barber@example.test' },
  { id: '10000000-0000-4000-8000-000000000004', name: 'Demo Super Admin', email: 'deletion-admin@example.test' },
  { id: '10000000-0000-4000-8000-000000000005', name: 'Demo Receptionist', email: 'demo-receptionist@example.test' },
  { id: '10000000-0000-4000-8000-000000000006', name: 'Demo Manager', email: 'demo-manager@example.test' },
];
const salons = [
  { name: 'The Good Cut', branch: 'Colombo 07', address: 'Cinnamon Gardens, Colombo 07', latitude: 6.9091, longitude: 79.8649, photo: 'cover-brick' },
  { name: 'Studio Bloom', branch: 'Nugegoda', address: 'High Level Road, Nugegoda', latitude: 6.8725, longitude: 79.8896, photo: 'cover-ivory' },
  { name: 'The Corner Chair', branch: 'Mount Lavinia', address: 'Galle Road, Mount Lavinia', latitude: 6.8389, longitude: 79.8669, photo: 'cover-noir' },
];
const menu = [
  { name: 'Classic haircut', category: 'STANDARD', price: 1600, duration: 30 },
  { name: 'Beard trim', category: 'STANDARD', price: 900, duration: 15 },
  { name: 'Wash and style', category: 'SPECIAL', price: 2200, duration: 30 },
  { name: 'Haircut and beard trim', category: 'PACKAGE', price: 2300, duration: 45 },
];

const env = readEnvironment();
const { values } = parseArgs({ options: { 'reset-passwords': { type: 'boolean', default: false } } });
const password = process.env.DEMO_WEB_PASSWORD;
if (env.nodeEnv !== 'development' || !password || !isValidPassword(password)) {
  throw new Error('Set NODE_ENV=development and DEMO_WEB_PASSWORD to a local password of 8–128 characters');
}
if (values['reset-passwords'] && !['localhost', '127.0.0.1', '[::1]'].includes(new URL(env.databaseUrl).hostname)) {
  throw new Error('Demo password resets require a local development database');
}

const database = new Database(env);

try {
  const passwordHash = await hashPassword(password);
  const resetCount = await database.transaction(async (client) => {
    let changedPasswords = 0;
    for (const account of accounts) {
      await client.query(
        `INSERT INTO users (id, name, email, password_hash, email_verified_at, registered_at, location_label, latitude, longitude)
         VALUES ($1, $2, $3, $4, now(), now(), 'Colombo', 6.927, 79.861) ON CONFLICT (id) DO NOTHING`,
        [account.id, account.name, account.email, passwordHash],
      );
      if (values['reset-passwords']) {
        const { rows } = await client.query<{ password_hash: string | null }>(
          'SELECT password_hash FROM users WHERE id = $1 AND email = $2 AND registered_at IS NOT NULL FOR UPDATE',
          [account.id, account.email],
        );
        if (rows[0] && !await verifyPassword(password, rows[0].password_hash ?? undefined)) {
          await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [account.id, passwordHash]);
          await client.query('UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [account.id]);
          changedPasswords++;
        }
      }
    }
    await client.query(
      `INSERT INTO role_assignments (user_id, role) SELECT id, 'SUPER_ADMIN' FROM users
       WHERE id = $1 AND email = $2 ON CONFLICT DO NOTHING`, [accounts[3].id, accounts[3].email],
    );

    for (const [index, salon] of salons.entries()) {
      const businessId = `20000000-0000-4000-8000-00000000000${index + 1}`;
      const branchId = `30000000-0000-4000-8000-00000000000${index + 1}`;
      await client.query(
        `INSERT INTO businesses (id, owner_id, name, status) VALUES ($1, $2, $3, 'PUBLISHED') ON CONFLICT (id) DO NOTHING`,
        [businessId, accounts[1].id, salon.name],
      );
      await client.query(
        `INSERT INTO branches (id, business_id, name, public_area, address, public_phone, latitude, longitude, cover_url)
         VALUES ($1, $2, $3, $3, $4, '+94 11 000 0000', $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
        [branchId, businessId, salon.branch, salon.address, salon.latitude, salon.longitude, `/images/${salon.photo}.jpg`],
      );
      await client.query(
        `INSERT INTO role_assignments (user_id, role, business_id, branch_id)
         VALUES ($1, 'OWNER', $3, NULL), ($2, 'BARBER', $3, $4) ON CONFLICT DO NOTHING`,
        [accounts[1].id, accounts[2].id, businessId, branchId],
      );
      if (index === 0) await client.query(
        `INSERT INTO role_assignments (user_id, role, business_id, branch_id)
         VALUES ($1, 'RECEPTIONIST', $2, $3) ON CONFLICT DO NOTHING`, [accounts[4].id, businessId, branchId],
      );
      if (index < 2) await client.query(
        `INSERT INTO role_assignments (user_id, role, business_id, branch_id)
         VALUES ($1, 'MANAGER', $2, $3) ON CONFLICT DO NOTHING`, [accounts[5].id, businessId, branchId],
      );
      await client.query(
        `INSERT INTO branch_hours (branch_id, day_of_week, opens_at, closes_at)
         SELECT $1, day, '09:00', '21:00' FROM generate_series(0, 6) AS day ON CONFLICT DO NOTHING`, [branchId],
      );
      await client.query(
        'INSERT INTO barber_booking_settings (branch_id, barber_id, has_app) VALUES ($1, $2, true) ON CONFLICT DO NOTHING',
        [branchId, accounts[2].id],
      );
      for (const [menuIndex, service] of menu.entries()) {
        const serviceId = `40000000-0000-4000-8000-0000000000${index + 1}${menuIndex + 1}`;
        const templateId = `40000000-0000-4000-8000-00000000001${menuIndex + 1}`;
        await client.query(`INSERT INTO service_templates (id,owner_id,name,price_lkr,duration_minutes,category)
          VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [templateId, accounts[1].id, service.name, service.price, service.duration, service.category]);
        await client.query(
          `INSERT INTO services (id, branch_id, name, price_lkr, duration_minutes, category, template_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (id) DO NOTHING`,
          [serviceId, branchId, service.name, service.price, service.duration, service.category, templateId],
        );
        await client.query('INSERT INTO barber_services VALUES ($1, $2) ON CONFLICT DO NOTHING', [accounts[2].id, serviceId]);
      }
    }
    await client.query(`INSERT INTO salon_staff (owner_id,user_id,name,contact,role,accepted_at,can_perform_services,assigned_service_ids)
      SELECT $1,u.id,u.name,u.email,granted.role,now(),granted.role='BARBER',
        ARRAY(SELECT DISTINCT COALESCE(s.template_id,s.id) FROM barber_services m JOIN services s ON s.id=m.service_id WHERE m.barber_id=u.id)
      FROM users u JOIN (VALUES ($2::uuid,'BARBER'),($3::uuid,'RECEPTIONIST'),($4::uuid,'MANAGER')) granted(id,role) ON granted.id=u.id
      ON CONFLICT DO NOTHING`,[accounts[1].id,accounts[2].id,accounts[4].id,accounts[5].id]);
    await client.query(`INSERT INTO salon_staff_branches (staff_id,branch_id)
      SELECT s.id,r.branch_id FROM salon_staff s JOIN role_assignments r ON r.user_id=s.user_id AND r.role=s.role
      JOIN businesses b ON b.id=r.business_id AND b.owner_id=s.owner_id
      WHERE s.owner_id=$1 AND s.user_id=ANY($2::uuid[]) AND s.archived_at IS NULL ON CONFLICT DO NOTHING`,
    [accounts[1].id,[accounts[2].id,accounts[4].id,accounts[5].id]]);
    return changedPasswords;
  });
  console.log('Development accounts and salon data are ready.');
  if (values['reset-passwords']) console.log(`Updated ${resetCount} existing demo passwords.`);
} finally {
  await database.onModuleDestroy();
}
