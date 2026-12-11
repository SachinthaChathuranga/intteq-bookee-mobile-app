import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Database } from '../../database/database.js';
import { normalizeContact } from '../auth/credentials.js';
import { SessionService } from '../auth/session.service.js';

export const accountStatuses = ['ACTIVE', 'SUSPENDED'] as const;
export type AccountStatus = typeof accountStatuses[number];

const accountFields = `u.id, u.name, u.email, u.phone, u.registered_at AS "registeredAt", u.suspended_at AS "suspendedAt",
  CASE WHEN u.suspended_at IS NULL THEN 'ACTIVE' ELSE 'SUSPENDED' END AS status,
  ARRAY['CUSTOMER'] || ARRAY(SELECT DISTINCT r.role FROM role_assignments r WHERE r.user_id=u.id ORDER BY r.role) AS roles`;

interface AccountSummary {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  registeredAt: Date;
  suspendedAt: Date | null;
  status: AccountStatus;
  roles: string[];
}

@Injectable()
export class AdminAccountService {
  constructor(private readonly database: Database, private readonly sessions: SessionService) {}

  async list({ status, search, before, limit }: { status?: AccountStatus; search?: string; before?: string; limit: number }) {
    const query = search?.trim().toLowerCase() || null;
    const { rows } = await this.database.query<AccountSummary>(
      `SELECT ${accountFields} FROM users u
       LEFT JOIN users cursor ON cursor.id=$3 AND cursor.registered_at IS NOT NULL
       WHERE u.registered_at IS NOT NULL
         AND ($1::text IS NULL OR (u.suspended_at IS NULL)=($1='ACTIVE'))
         AND ($2::text IS NULL OR strpos(lower(u.name),$2)>0 OR strpos(u.email,$2)>0 OR u.phone=$4)
         AND ($3::uuid IS NULL OR (u.created_at,u.id)<(cursor.created_at,cursor.id))
       ORDER BY u.created_at DESC,u.id DESC LIMIT $5`,
      [status ?? null, query, before ?? null, query ? normalizeContact('phone', query) : null, limit + 1],
    );
    const items = rows.slice(0, limit);
    return { items, nextCursor: rows.length > limit ? items[limit - 1].id : null };
  }

  async setStatus(actorId: string, userId: string, status: AccountStatus) {
    if (actorId === userId && status === 'SUSPENDED') {
      throw new ConflictException({ code: 'ADMIN_SELF_SUSPENSION' });
    }
    const suspend = status === 'SUSPENDED';
    const { result, changed } = await this.database.transaction(async (client) => {
      // Concurrent decisions lock both accounts in the same order and recheck the actor after waiting.
      await client.query('SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[actorId, userId]]);
      const actor = await client.query(
        `SELECT 1 FROM users u JOIN role_assignments r ON r.user_id=u.id AND r.role='SUPER_ADMIN'
         WHERE u.id=$1 AND u.registered_at IS NOT NULL AND u.suspended_at IS NULL`, [actorId],
      );
      if (!actor.rowCount) throw new ForbiddenException();
      const updated = await client.query(
        `UPDATE users SET suspended_at=CASE WHEN $2::boolean THEN now() ELSE NULL END
         WHERE id=$1 AND registered_at IS NOT NULL AND (suspended_at IS NOT NULL)<>$2`, [userId, suspend],
      );
      const result = (await client.query<AccountSummary>(
        `SELECT ${accountFields} FROM users u WHERE u.id=$1 AND u.registered_at IS NOT NULL`, [userId],
      )).rows[0];
      if (!result) throw new NotFoundException({ code: 'ACCOUNT_UNAVAILABLE' });
      if (updated.rowCount) {
        await client.query('INSERT INTO account_status_events (user_id,changed_by,status) VALUES ($1,$2,$3)', [userId, actorId, status]);
        if (suspend) {
          await client.query('UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [userId]);
        }
      }
      return { result, changed: Boolean(updated.rowCount) };
    });
    if (suspend && changed) this.sessions.notifyAccountSuspended(userId);
    return result;
  }
}
