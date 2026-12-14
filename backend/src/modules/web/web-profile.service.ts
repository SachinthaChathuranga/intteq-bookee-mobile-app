import { Injectable, UnauthorizedException } from '@nestjs/common';
import { Database } from '../../database/database.js';

const deletionColumns = `id, status, requested_at AS "requestedAt"`;

@Injectable()
export class WebProfileService {
  constructor(private readonly database: Database) {}

  async profile(userId: string) {
    const [profile, salons] = await Promise.all([
      this.database.query('SELECT id, name, email, phone, language FROM users WHERE id = $1 AND registered_at IS NOT NULL', [userId]),
      this.database.query(
        `SELECT b.name FROM businesses b JOIN role_assignments r ON r.business_id = b.id AND r.role = 'OWNER'
         WHERE r.user_id = $1 AND b.owner_id = $1 ORDER BY b.name`, [userId],
      ),
    ]);
    if (!profile.rows[0]) throw new UnauthorizedException();
    return { ...profile.rows[0], ownedSalons: salons.rows.map((item) => item.name as string) };
  }

  async updateProfile(userId: string, name: string, language: 'en' | 'si' | 'ta') {
    await this.database.query('UPDATE users SET name = $2, language = $3 WHERE id = $1', [userId, name.trim(), language]);
    return this.profile(userId);
  }

  async accountDeletionRequest(userId: string) {
    const result = await this.database.query(
      `SELECT ${deletionColumns} FROM account_deletion_requests
       WHERE user_id = $1 OR EXISTS (
         SELECT 1 FROM users u WHERE u.id = $1 AND (
           (contact_channel = 'email' AND u.email_verified_at IS NOT NULL AND u.email = contact_value) OR
           (contact_channel = 'phone' AND u.phone_verified_at IS NOT NULL AND u.phone = contact_value)
         )
       ) ORDER BY requested_at DESC, id DESC LIMIT 1`, [userId],
    );
    return { request: result.rows[0] ?? null };
  }

  async requestAccountDeletion(userId: string) {
    const result = await this.database.query(
      `INSERT INTO account_deletion_requests (user_id) VALUES ($1)
       ON CONFLICT (user_id) WHERE status IN ('PENDING', 'IN_REVIEW') AND user_id IS NOT NULL
       DO UPDATE SET user_id = EXCLUDED.user_id RETURNING ${deletionColumns}`, [userId],
    );
    return { request: result.rows[0] };
  }
}
