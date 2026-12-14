import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import type { BranchAccess, BranchQuery } from './branch-access.js';

export async function requireManagerWorkBranch(client: BranchQuery, userId: string, branch: BranchAccess) {
  const manager = (await client.query<{ branchId: string | null }>(`
    SELECT COALESCE((SELECT br.id FROM branches br JOIN salon_staff_branches sb ON sb.branch_id = br.id
      WHERE sb.staff_id = s.id AND br.id = s.working_branch_id AND br.archived_at IS NULL),
      (SELECT br.id FROM salon_staff_branches sb JOIN branches br ON br.id = sb.branch_id
       WHERE sb.staff_id = s.id AND br.archived_at IS NULL ORDER BY br.id LIMIT 1)) AS "branchId"
    FROM salon_staff s WHERE s.user_id = $1 AND s.owner_id = $2 AND s.role = 'MANAGER' AND s.archived_at IS NULL`,
  [userId, branch.ownerId])).rows[0];
  if (manager && manager.branchId !== branch.id) throw new ForbiddenException({ code: 'STAFF_WORK_BRANCH_ONLY' });
}

export async function requireDailyWorkBranch(
  client: BranchQuery, userIds: string[], allowed: string | readonly string[] | null, serviceDate?: string,
) {
  const allowedIds = allowed === null ? [] : typeof allowed === 'string' ? [allowed] : [...allowed];
  const existing = await client.query(`SELECT 1 FROM salon_work_branch_days w JOIN branches br ON br.id = w.branch_id
    WHERE w.user_id = ANY($1::uuid[]) AND NOT (w.branch_id = ANY($2::uuid[]))
      AND (w.service_date = (now() AT TIME ZONE br.time_zone)::date OR w.service_date = $3::date) LIMIT 1`,
  [userIds, allowedIds, serviceDate ?? null]);
  if (existing.rowCount) throw new ConflictException({ code: 'STAFF_WORK_BRANCH_LOCKED' });
}

export async function lockWorkUsers(client: PoolClient, userIds: string[]) {
  // Every service start and working-branch reassignment serializes on these same rows.
  await client.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR NO KEY UPDATE', [userIds]);
}

export async function claimWorkBranch(client: PoolClient, branch: BranchAccess, actorId: string, barberId: string) {
  const users = [...new Set([actorId, barberId])];
  await lockWorkUsers(client, users);
  await requireDailyWorkBranch(client, users, branch.id, branch.today);
  await client.query(`INSERT INTO salon_work_branch_days (user_id, service_date, branch_id)
    SELECT u, $2, $3 FROM unnest($1::uuid[]) AS u ON CONFLICT (user_id, service_date) DO NOTHING`, [users, branch.today, branch.id]);
}
