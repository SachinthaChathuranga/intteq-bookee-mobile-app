import { BadRequestException, ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../../database/database.js';
import { AuthService } from '../auth/auth.service.js';
import { OtpService } from '../auth/otp.service.js';

export interface ProfilePatch {
  name?: string;
  language?: 'en' | 'si' | 'ta';
  theme?: 'system' | 'light' | 'dark';
  location?: { label: string; latitude: number; longitude: number } | null;
}

export const maxImageBytes = 5 * 1024 * 1024;
export const maxPickerImageLength = 750_000;

export function pickerImage(data: string) {
  if (data.length > maxPickerImageLength || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new BadRequestException({ code: 'INVALID_IMAGE' });
  }
  return Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
}

export function imageType(content: Buffer) {
  if (content.length < 12 || content.length > maxImageBytes) throw new BadRequestException({ code: 'INVALID_IMAGE' });
  if (content[0] === 0xff && content[1] === 0xd8 && content[2] === 0xff) return 'image/jpeg';
  if (content.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (content.toString('ascii', 0, 4) === 'RIFF' && content.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  throw new BadRequestException({ code: 'INVALID_IMAGE' });
}

@Injectable()
export class AccountProfileService {
  constructor(private readonly database: Database, private readonly auth: AuthService, private readonly otp: OtpService) {}

  async update(userId: string, input: ProfilePatch) {
    const location = input.location;
    await this.database.query(
      `UPDATE users SET name = COALESCE($2, name), language = COALESCE($3, language), theme = COALESCE($4, theme),
        location_label = CASE WHEN $5 THEN $6 ELSE location_label END,
        latitude = CASE WHEN $5 THEN $7 ELSE latitude END,
        longitude = CASE WHEN $5 THEN $8 ELSE longitude END
       WHERE id = $1 AND registered_at IS NOT NULL`,
      [userId, input.name?.trim(), input.language, input.theme, location !== undefined,
        location?.label.trim() ?? null, location?.latitude ?? null, location?.longitude ?? null],
    );
    return this.auth.profile(userId);
  }

  async confirmContact(userId: string, proofToken: string) {
    try {
      await this.database.transaction(async (client) => {
        const proof = await this.otp.consume(client, proofToken, 'contact_change', undefined, userId);
        const column = proof.channel === 'phone' ? 'phone' : 'email';
        if (proof.channel === 'phone') await this.linkWalkInHistory(client,userId,proof.destination);
        const result = await client.query(
          `UPDATE users SET ${column} = $2, ${column}_verified_at = now() WHERE id = $1 AND registered_at IS NOT NULL`,
          [userId, proof.destination],
        );
        if (!result.rowCount) throw new UnauthorizedException();
      });
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') throw new ConflictException({ code: 'CONTACT_IN_USE' });
      throw error;
    }
    return this.auth.profile(userId);
  }

  async uploadAvatar(userId: string, content: Buffer) {
    const contentType = imageType(content);
    return this.database.transaction(async (client) => {
      const user = await client.query<{ avatar_id: string | null }>(
        'SELECT avatar_id FROM users WHERE id = $1 AND registered_at IS NOT NULL FOR UPDATE', [userId],
      );
      if (!user.rows[0]) throw new UnauthorizedException();
      const result = await client.query<{ id: string }>(
        'INSERT INTO media_assets (owner_id, content_type, content) VALUES ($1, $2, $3) RETURNING id', [userId, contentType, content],
      );
      const { id } = result.rows[0];
      await client.query('UPDATE users SET avatar_id = $2 WHERE id = $1', [userId, id]);
      const previous = user.rows[0].avatar_id;
      if (previous) await client.query('DELETE FROM media_assets WHERE id = $1 AND owner_id = $2', [previous, userId]);
      return { avatarUrl: `/api/v1/media/${id}` };
    });
  }

  async readImage(id: string) {
    const result = await this.database.query<{ content: Buffer; content_type: string }>(
      'SELECT content, content_type FROM media_assets WHERE id = $1', [id],
    );
    if (!result.rows[0]) throw new NotFoundException();
    return result.rows[0];
  }

  private async linkWalkInHistory(client: PoolClient, userId: string, phone: string) {
    const placeholder = (await client.query<{ id:string }>(`SELECT u.id FROM users u WHERE u.phone=$1 AND u.id<>$2
      AND u.registered_at IS NULL AND NOT EXISTS (SELECT 1 FROM role_assignments r WHERE r.user_id=u.id) FOR UPDATE`,
    [phone,userId])).rows[0];
    if (!placeholder) return;
    await client.query('UPDATE salon_queue SET customer_id=$2 WHERE customer_id=$1',[placeholder.id,userId]);
    await client.query('UPDATE salon_visit_payments SET customer_id=$2 WHERE customer_id=$1',[placeholder.id,userId]);
    await client.query('UPDATE appointments SET customer_id=$2 WHERE customer_id=$1',[placeholder.id,userId]);
    await client.query(`INSERT INTO salon_customer_notes (barber_id,customer_id,note,updated_at)
      SELECT barber_id,$2,note,updated_at FROM salon_customer_notes WHERE customer_id=$1
      ON CONFLICT (barber_id,customer_id) DO UPDATE SET note=EXCLUDED.note,updated_at=EXCLUDED.updated_at
      WHERE salon_customer_notes.updated_at < EXCLUDED.updated_at`,[placeholder.id,userId]);
    await client.query('DELETE FROM salon_customer_notes WHERE customer_id=$1',[placeholder.id]);
    await client.query('UPDATE users SET phone=NULL,phone_verified_at=NULL WHERE id=$1',[placeholder.id]);
  }
}
