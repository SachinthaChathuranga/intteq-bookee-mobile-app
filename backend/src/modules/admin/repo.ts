import type { Queryable } from '../../db/pool.js';
import { pool } from '../../db/pool.js';

/** Generic platform-admin queries — Business-level only, no salon assumptions (SPEC §1.2, §4.5). */

export interface AdminBusinessRow {
  id: string;
  name: string;
  type: string;
  status: 'active' | 'suspended';
  created_at: Date;
  owner_id: string;
  owner_name: string | null;
  owner_phone: string;
  branch_count: number;
  staff_count: number;
}

export interface AdminStats {
  businesses: number;
  active: number;
  suspended: number;
  owners: number;
  branches: number;
}

export async function isSuperAdmin(userId: string, db: Queryable = pool): Promise<boolean> {
  const { rows } = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM role_assignments WHERE user_id = $1 AND role = 'SUPER_ADMIN'
     ) AS exists`,
    [userId],
  );
  return rows[0]?.exists ?? false;
}

export async function listBusinessesForAdmin(db: Queryable = pool): Promise<AdminBusinessRow[]> {
  const { rows } = await db.query<AdminBusinessRow>(
    `SELECT
       b.id, b.name, b.type, b.status, b.created_at,
       u.id AS owner_id, u.name AS owner_name, u.phone AS owner_phone,
       (SELECT COUNT(*) FROM branches br WHERE br.business_id = b.id)::int AS branch_count,
       (SELECT COUNT(DISTINCT ra.user_id) FROM role_assignments ra
         WHERE ra.business_id = b.id AND ra.role IN ('BARBER', 'RECEPTIONIST'))::int AS staff_count
     FROM businesses b
     JOIN users u ON u.id = b.owner_id
     ORDER BY b.status DESC, b.created_at DESC`,
  );
  return rows;
}

export function computeAdminStats(rows: AdminBusinessRow[]): AdminStats {
  return {
    businesses: rows.length,
    active: rows.filter((r) => r.status === 'active').length,
    suspended: rows.filter((r) => r.status === 'suspended').length,
    owners: new Set(rows.map((r) => r.owner_id)).size,
    branches: rows.reduce((sum, r) => sum + r.branch_count, 0),
  };
}

export async function setBusinessStatus(
  businessId: string,
  status: 'active' | 'suspended',
  db: Queryable = pool,
): Promise<boolean> {
  const { rowCount } = await db.query('UPDATE businesses SET status = $2 WHERE id = $1', [
    businessId,
    status,
  ]);
  return (rowCount ?? 0) > 0;
}
