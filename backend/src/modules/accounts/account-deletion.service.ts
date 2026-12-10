import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Database } from '../../database/database.js';
import { normalizeContact } from '../auth/credentials.js';
import { AuthRateLimit } from '../auth/rate-limit.js';

export const reviewActions = ['review', 'complete', 'reject'] as const;
export type ReviewAction = (typeof reviewActions)[number];
export const deletionReasons = ['NO_LONGER_USING', 'PRIVACY', 'BOOKING_EXPERIENCE', 'DUPLICATE_ACCOUNT', 'OTHER'] as const;
export type DeletionReason = (typeof deletionReasons)[number];

interface DeletionRequestDetails {
  name: string;
  identifier: string;
  reason?: DeletionReason;
  reasonDetails?: string;
}

const transitions = {
  review: { from: ['PENDING'], to: 'IN_REVIEW' },
  complete: { from: ['IN_REVIEW'], to: 'COMPLETED' },
  reject: { from: ['PENDING', 'IN_REVIEW'], to: 'REJECTED' },
};

@Injectable()
export class AccountDeletionService {
  constructor(private readonly database: Database, private readonly rateLimit: AuthRateLimit) {}

  async request({ name, identifier, reason, reasonDetails }: DeletionRequestDetails, clientIp: string) {
    const channel = identifier.includes('@') ? 'email' : 'phone';
    const contact = normalizeContact(channel, identifier);
    if (!contact || !name.trim()) throw new BadRequestException({ code: 'INVALID_DELETION_DETAILS' });
    await this.rateLimit.hit(`account-deletion:${clientIp}`, 12, 3600);
    await this.database.query(
      `INSERT INTO account_deletion_requests (requester_name, contact_channel, contact_value, reason, reason_details)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
      [name.trim(), channel, contact, reason ?? null, reasonDetails?.trim() || null],
    );
  }

  async list(closed: boolean, before?: string) {
    const result = await this.database.query<{ id: string }>(
      `SELECT d.id, d.status, d.requested_at AS "requestedAt", d.reviewed_at AS "reviewedAt", d.reason,
              d.reason_details AS "reasonDetails",
              COALESCE(d.requester_name, u.name) AS "requesterName",
              COALESCE(d.contact_value, u.email, u.phone) AS contact,
              CASE WHEN u.registered_at IS NOT NULL THEN u.id END AS "matchedUserId",
              CASE WHEN u.registered_at IS NOT NULL THEN u.name END AS "matchedUserName"
       FROM account_deletion_requests d
       LEFT JOIN users u ON u.id = d.user_id OR (
         d.user_id IS NULL AND u.registered_at IS NOT NULL AND (
           (d.contact_channel = 'email' AND u.email_verified_at IS NOT NULL AND u.email = d.contact_value) OR
           (d.contact_channel = 'phone' AND u.phone_verified_at IS NOT NULL AND u.phone = d.contact_value)
         )
       )
       WHERE (d.status IN ('COMPLETED', 'REJECTED')) = $1
         AND ($2::uuid IS NULL OR (d.requested_at, d.id) < (
           SELECT requested_at, id FROM account_deletion_requests WHERE id = $2
         ))
       ORDER BY d.requested_at DESC, d.id DESC LIMIT 41`, [closed, before ?? null],
    );
    const requests = result.rows.slice(0, 40);
    return { requests, nextCursor: result.rows.length > requests.length ? requests.at(-1)?.id ?? null : null };
  }

  async review(adminId: string, id: string, action: ReviewAction, confirmed?: boolean) {
    if (action === 'complete' && confirmed !== true) throw new BadRequestException();
    const transition = transitions[action];
    const result = await this.database.query(
      `UPDATE account_deletion_requests SET status = $1, reviewed_by = $2, reviewed_at = now()
       WHERE id = $3 AND status = ANY($4::text[]) AND EXISTS (
         SELECT 1 FROM role_assignments WHERE user_id = $2 AND role = 'SUPER_ADMIN'
       ) RETURNING id, status`, [transition.to, adminId, id, transition.from],
    );
    if (!result.rowCount) throw new ConflictException({ code: 'DELETION_REQUEST_CHANGED' });
    return result.rows[0];
  }
}
