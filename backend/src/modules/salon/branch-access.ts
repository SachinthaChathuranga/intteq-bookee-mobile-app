import { ForbiddenException } from '@nestjs/common';
import type { QueryResult, QueryResultRow } from 'pg';

export interface BranchQuery {
  query<T extends QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<T>>;
}

export type BranchRole = 'OWNER' | 'MANAGER' | 'RECEPTIONIST' | 'BARBER';

export interface BranchAccess {
  id: string;
  businessId: string;
  ownerId: string;
  timeZone: string;
  today: string;
}

export async function requireBranch(client: BranchQuery, actorId: string, branchId: string,
  roles: readonly BranchRole[], lock = false) {
  const row = (await client.query<BranchAccess>(
    `SELECT br.id, br.business_id AS "businessId", b.owner_id AS "ownerId", br.time_zone AS "timeZone",
         to_char(now() AT TIME ZONE br.time_zone, 'YYYY-MM-DD') AS today
       FROM branches br JOIN businesses b ON b.id = br.business_id
       WHERE br.id = $2 AND br.archived_at IS NULL AND EXISTS (
         SELECT 1 FROM role_assignments r WHERE r.user_id = $1 AND r.business_id = b.id AND r.role = ANY($3::text[])
           AND ((r.role = 'OWNER' AND b.owner_id = $1) OR r.branch_id = br.id)
       )${lock ? ' FOR UPDATE OF br' : ''}`,
    [actorId, branchId, roles],
  )).rows[0];
  if (!row) throw new ForbiddenException({ code: 'BRANCH_ACCESS_DENIED' });
  return row;
}
