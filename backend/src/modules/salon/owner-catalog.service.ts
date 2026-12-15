import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../../database/database.js';
import { MediaStorageService } from '../../services/storage/media-storage.service.js';
import { imageType } from '../accounts/mobile-profile.service.js';
import { AutomaticShifts } from './automatic-shifts.service.js';
import { requireBranch } from './branch-access.js';
import { branchServiceColumns, enableBranchTemplates, serviceColumns } from './branch-services.js';
import type { CreateBranchInput, CreateServiceInput, HoursDayInput, PatchBranchInput } from './owner-catalog.inputs.js';
import { SalonRealtime } from './realtime.service.js';

const branchColumns = `br.id, br.business_id AS "businessId", br.name, br.address, br.latitude, br.longitude,
  br.public_phone AS "publicPhone", br.description, br.audience, br.time_zone AS "timeZone",
  br.manual_status_date::text AS "manualStatusDate", br.manual_open AS "manualOpen",
  br.online_bookings_paused AS "onlineBookingsPaused", COALESCE('/api/v1/media/' || br.cover_media_id, br.cover_url) AS "coverUrl"`;
const activeBooking = "status IN ('PENDING','SUGGESTED','APPROVED') AND end_at > now()";

@Injectable()
export class OwnerCatalogService {
  constructor(
    private readonly database: Database,
    private readonly automaticShifts: AutomaticShifts,
    private readonly realtime: SalonRealtime,
    private readonly mediaStorage: MediaStorageService,
  ) {}

  async branches(ownerId: string) {
    await this.requireOwner(ownerId);
    const result = await this.database.query(
      `SELECT ${branchColumns}, b.name AS "businessName", b.status AS "businessStatus",
         ARRAY(SELECT COALESCE(s.template_id,s.id) FROM services s
           WHERE s.branch_id=br.id AND s.is_active ORDER BY s.name,s.id) AS "serviceIds"
       FROM branches br JOIN businesses b ON b.id = br.business_id
       WHERE b.owner_id = $1 AND br.archived_at IS NULL ORDER BY b.name, br.name, br.id`, [ownerId],
    );
    return result.rows;
  }

  async branch(ownerId: string, branchId: string) {
    await requireBranch(this.database, ownerId, branchId, ['OWNER']);
    const [branch, services, hours, gallery] = await Promise.all([
      this.database.query(`SELECT ${branchColumns}, b.name AS "businessName", b.status AS "businessStatus"
        FROM branches br JOIN businesses b ON b.id = br.business_id WHERE br.id = $1`, [branchId]),
      this.database.query(`SELECT ${branchServiceColumns} FROM services WHERE branch_id = $1 ORDER BY name, id`, [branchId]),
      this.database.query(`SELECT day_of_week AS day, to_char(opens_at, 'HH24:MI') AS opens, to_char(closes_at, 'HH24:MI') AS closes
        FROM branch_hours WHERE branch_id = $1 ORDER BY day_of_week`, [branchId]),
      this.database.query(`SELECT id, title, '/api/v1/media/' || media_id AS url FROM branch_gallery
        WHERE branch_id = $1 ORDER BY created_at, id`, [branchId]),
    ]);
    return { ...branch.rows[0], services: services.rows, hours: hours.rows, gallery: gallery.rows };
  }

  async createBranch(ownerId: string, businessId: string, body: CreateBranchInput) {
    const result = await this.database.query<{ id: string }>(
      `INSERT INTO branches (business_id, name, address, public_area, latitude, longitude, description, audience)
       SELECT b.id, $3, $4, $4, $5, $6, $7, $8 FROM businesses b
       WHERE b.id = $1 AND b.owner_id = $2 AND b.status <> 'REJECTED'
         AND EXISTS (SELECT 1 FROM role_assignments r WHERE r.business_id = b.id AND r.user_id = $2 AND r.role = 'OWNER')
       RETURNING id`,
      [businessId, ownerId, body.name.trim(), body.label.trim(), body.latitude, body.longitude, body.description?.trim() ?? '', body.audience ?? 'BOTH'],
    );
    if (!result.rows[0]) throw new ForbiddenException({ code: 'BUSINESS_ACCESS_DENIED' });
    return this.branch(ownerId, result.rows[0].id);
  }

  async patchBranch(ownerId: string, branchId: string, body: PatchBranchInput) {
    await this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      await client.query(
        `UPDATE branches SET name = COALESCE($2, name), description = COALESCE($3, description), audience = COALESCE($4, audience),
          address = COALESCE($5, address), public_area = COALESCE($5, public_area), latitude = COALESCE($6, latitude),
          longitude = COALESCE($7, longitude), public_phone = CASE WHEN $8 THEN $9 ELSE public_phone END WHERE id = $1`,
        [branchId, body.name?.trim(), body.description?.trim(), body.audience, body.location?.label.trim(),
          body.location?.latitude, body.location?.longitude, body.publicPhone !== undefined, body.publicPhone?.trim() ?? null],
      );
    });
    return this.branch(ownerId, branchId);
  }

  async replaceHours(ownerId: string, branchId: string, hours: HoursDayInput[]) {
    if (hours.some((day) => day.closes <= day.opens)) throw new BadRequestException({ code: 'INVALID_WORKING_HOURS' });
    const shifted = await this.database.transaction(async (client) => {
      const branch = await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      const draft = JSON.stringify(hours);
      const affected = await client.query(
        `SELECT 1 FROM appointments a WHERE a.branch_id = $1 AND ${activeBooking} AND NOT EXISTS (
           SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS h(day int, opens time, closes time)
           WHERE h.day = extract(dow from a.start_at AT TIME ZONE $3)
             AND (a.start_at AT TIME ZONE $3)::date = (a.end_at AT TIME ZONE $3)::date
             AND (a.start_at AT TIME ZONE $3)::time >= h.opens AND (a.end_at AT TIME ZONE $3)::time <= h.closes
         )
         UNION ALL
         SELECT 1 FROM salon_queue q WHERE q.branch_id = $1 AND q.service_date = $4
           AND q.status IN ('WAITING','CALLED','IN_SERVICE') AND NOT EXISTS (
           SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS h(day int, opens time, closes time)
           WHERE h.day = extract(dow from now() AT TIME ZONE $3)
             AND (now() AT TIME ZONE $3)::time < h.closes
         ) LIMIT 1`, [branchId, draft, branch.timeZone, branch.today],
      );
      if (affected.rowCount) throw new ConflictException({ code: 'BRANCH_HAS_ACTIVE_BOOKINGS' });
      await client.query('DELETE FROM branch_hours WHERE branch_id = $1', [branchId]);
      await client.query(
        `INSERT INTO branch_hours (branch_id, day_of_week, opens_at, closes_at)
         SELECT $1, day, opens, closes FROM jsonb_to_recordset($2::jsonb) AS h(day int, opens time, closes time)`,
        [branchId, draft],
      );
      return this.automaticShifts.synchronizeLocked(client, branchId);
    });
    if (shifted) this.realtime.publish({ type: 'shift.changed', branchId });
    return this.branch(ownerId, branchId);
  }

  async setOpen(ownerId: string, branchId: string, open: boolean) {
    const shifted = await this.database.transaction(async (client) => {
      const branch = await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      if (!open) await this.checkNoActiveBookings(client, [branchId]);
      await client.query('UPDATE branches SET manual_open = $2, manual_status_date = $3 WHERE id = $1', [branchId, open, branch.today]);
      return this.automaticShifts.synchronizeLocked(client, branchId);
    });
    if (shifted) this.realtime.publish({ type: 'shift.changed', branchId });
    return this.branch(ownerId, branchId);
  }

  async pause(ownerId: string, branchId: string, paused: boolean) {
    await this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      await client.query('UPDATE branches SET online_bookings_paused = $2 WHERE id = $1', [branchId, paused]);
    });
    return this.branch(ownerId, branchId);
  }

  async archive(ownerId: string, branchId: string) {
    await this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      await this.checkNoActiveBookings(client, [branchId]);
      await client.query("UPDATE salon_shifts SET status = 'ENDED', ended_at = now() WHERE branch_id = $1 AND status IN ('ACTIVE','PAUSED')", [branchId]);
      await client.query('UPDATE branches SET archived_at = now(), online_bookings_paused = true WHERE id = $1', [branchId]);
    });
  }

  async templates(ownerId: string) {
    await this.requireOwner(ownerId);
    return (await this.database.query(
      `SELECT ${serviceColumns} FROM service_templates WHERE owner_id = $1 AND archived_at IS NULL ORDER BY name, id`, [ownerId],
    )).rows;
  }

  async createTemplate(ownerId: string, input: CreateServiceInput) {
    await this.requireOwner(ownerId);
    return (await this.database.query(
      `INSERT INTO service_templates (owner_id, name, description, price_lkr, duration_minutes, category)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${serviceColumns}`,
      [ownerId, ...this.serviceValues(input)],
    )).rows[0];
  }

  async updateTemplate(ownerId: string, templateId: string, input: CreateServiceInput) {
    return this.database.transaction(async (client) => {
      const update = await client.query(
        `UPDATE service_templates SET name = $3, description = $4, price_lkr = $5, duration_minutes = $6, category = $7
         WHERE id = $1 AND owner_id = $2 AND archived_at IS NULL RETURNING ${serviceColumns}`,
        [templateId, ownerId, ...this.serviceValues(input)],
      );
      if (!update.rowCount) throw new NotFoundException({ code: 'SERVICE_UNAVAILABLE' });
      await client.query(
        `UPDATE services SET name = $2, description = $3, price_lkr = $4, duration_minutes = $5, category = $6 WHERE template_id = $1`,
        [templateId, ...this.serviceValues(input)],
      );
      return update.rows[0];
    });
  }

  async archiveTemplate(ownerId: string, templateId: string) {
    await this.database.transaction(async (client) => {
      await client.query(`SELECT br.id FROM branches br JOIN businesses b ON b.id=br.business_id
        WHERE b.owner_id=$1 ORDER BY br.id FOR UPDATE OF br`, [ownerId]);
      const template = await client.query(
        'SELECT id FROM service_templates WHERE id = $1 AND owner_id = $2 AND archived_at IS NULL FOR UPDATE', [templateId, ownerId],
      );
      if (!template.rowCount) throw new NotFoundException({ code: 'SERVICE_UNAVAILABLE' });
      const services = await client.query<{ id: string }>(
        'SELECT id FROM services WHERE template_id = $1 AND is_active ORDER BY branch_id', [templateId],
      );
      const ids = services.rows.map((service) => service.id);
      await this.checkServicesUnused(client, ids);
      await client.query('UPDATE services SET is_active = false WHERE template_id = $1', [templateId]);
      await client.query(`UPDATE salon_staff SET assigned_service_ids=ARRAY(
        SELECT id FROM unnest(salon_staff.assigned_service_ids) AS service(id) WHERE NOT(id=ANY($2::uuid[]))
      ) WHERE owner_id=$1 AND archived_at IS NULL`, [ownerId,[templateId,...ids]]);
      await client.query('UPDATE service_templates SET archived_at = now() WHERE id = $1', [templateId]);
    });
  }

  async assignTemplate(ownerId: string, branchId: string, templateId: string, enabled: boolean) {
    return this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      const template = await client.query(
        'SELECT id FROM service_templates WHERE id = $1 AND owner_id = $2 AND archived_at IS NULL FOR UPDATE', [templateId, ownerId],
      );
      if (!template.rowCount) throw new NotFoundException({ code: 'SERVICE_UNAVAILABLE' });
      if (enabled) {
        const [service] = await enableBranchTemplates(client,ownerId,[branchId],[templateId]);
        await this.restoreServiceCoverage(client, branchId, ownerId, service.id);
        return service;
      }
      const existing = await client.query<{ id: string }>('SELECT id FROM services WHERE branch_id = $1 AND template_id = $2', [branchId, templateId]);
      if (!existing.rows[0]) return null;
      await this.checkServicesUnused(client, [existing.rows[0].id]);
      return (await client.query(`UPDATE services SET is_active = false WHERE id = $1 RETURNING ${branchServiceColumns}`,
        [existing.rows[0].id])).rows[0];
    });
  }

  async setServiceEnabled(ownerId: string, branchId: string, serviceId: string, enabled: boolean) {
    return this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      const existing = await client.query<{ id: string; template_archived: boolean }>(
        `SELECT s.id, (t.archived_at IS NOT NULL) AS template_archived
         FROM services s LEFT JOIN service_templates t ON t.id = s.template_id
         WHERE s.branch_id = $1 AND s.id = $2 FOR UPDATE OF s`,
        [branchId, serviceId],
      );
      if (!existing.rows[0] || (enabled && existing.rows[0].template_archived)) {
        throw new NotFoundException({ code: 'SERVICE_UNAVAILABLE' });
      }
      if (!enabled) await this.checkServicesUnused(client, [serviceId]);
      const result = await client.query(
        `UPDATE services SET is_active = $3 WHERE branch_id = $1 AND id = $2 RETURNING ${branchServiceColumns}`,
        [branchId, serviceId, enabled],
      );
      if (enabled) await this.restoreServiceCoverage(client, branchId, ownerId, serviceId);
      return result.rows[0];
    });
  }

  private async restoreServiceCoverage(client: PoolClient, branchId: string, ownerId: string, serviceId: string) {
    await client.query(`INSERT INTO barber_services (barber_id,service_id)
      SELECT sh.user_id,svc.id FROM services svc JOIN role_assignments r ON r.branch_id=svc.branch_id AND r.role='BARBER'
      JOIN salon_staff sh ON sh.owner_id=$2 AND sh.user_id=r.user_id AND sh.archived_at IS NULL
      WHERE svc.branch_id=$1 AND svc.id=$3 AND (svc.id=ANY(sh.assigned_service_ids) OR svc.template_id=ANY(sh.assigned_service_ids))
      ON CONFLICT DO NOTHING`, [branchId, ownerId, serviceId]);
  }

  async uploadPhoto(ownerId: string, branchId: string, title: string, bytes: Buffer) {
    const contentType = imageType(bytes);
    let uploadedKey: string | null = null;
    let uploadedId: string | null = null;
    if (this.mediaStorage.isExternal) {
      await requireBranch(this.database, ownerId, branchId, ['OWNER']);
      const preCount = await this.database.query('SELECT 1 FROM branch_gallery WHERE branch_id = $1 OFFSET 29 LIMIT 1', [branchId]);
      if (preCount.rowCount) throw new ConflictException({ code: 'GALLERY_LIMIT' });
      uploadedId = randomUUID();
      uploadedKey = this.mediaStorage.buildKey(uploadedId, contentType);
      await this.mediaStorage.putObject(uploadedKey, contentType, bytes);
    }
    try {
      return await this.database.transaction(async (client) => {
        await requireBranch(client, ownerId, branchId, ['OWNER'], true);
        const count = await client.query('SELECT 1 FROM branch_gallery WHERE branch_id = $1 OFFSET 29 LIMIT 1', [branchId]);
        if (count.rowCount) throw new ConflictException({ code: 'GALLERY_LIMIT' });
        const asset = uploadedId && uploadedKey
          ? await client.query<{ id: string }>(
            'INSERT INTO media_assets (id, owner_id, content_type, storage_key, byte_size) VALUES ($1, $2, $3, $4, $5) RETURNING id',
            [uploadedId, ownerId, contentType, uploadedKey, bytes.length],
          )
          : await client.query<{ id: string }>(
            'INSERT INTO media_assets (owner_id, content_type, content, byte_size) VALUES ($1, $2, $3, $4) RETURNING id',
            [ownerId, contentType, bytes, bytes.length],
          );
        return (await client.query(
          "INSERT INTO branch_gallery (branch_id, media_id, title) VALUES ($1, $2, $3) RETURNING id, title, '/api/v1/media/' || media_id AS url",
          [branchId, asset.rows[0].id, title.trim()],
        )).rows[0];
      });
    } catch (error) {
      await this.mediaStorage.deleteObjectBestEffort(uploadedKey);
      throw error;
    }
  }

  async titlePhoto(ownerId: string, branchId: string, photoId: string, title: string) {
    return this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      const updated = await client.query('UPDATE branch_gallery SET title = $3 WHERE branch_id = $1 AND id = $2 RETURNING id, title',
        [branchId, photoId, title.trim()]);
      if (!updated.rowCount) throw new NotFoundException({ code: 'PHOTO_UNAVAILABLE' });
      return updated.rows[0];
    });
  }

  async cover(ownerId: string, branchId: string, photoId: string | null) {
    await this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      const photo = photoId ? await client.query<{ media_id: string }>(
        'SELECT media_id FROM branch_gallery WHERE branch_id = $1 AND id = $2', [branchId, photoId],
      ) : null;
      if (photo && !photo.rows[0]) throw new NotFoundException({ code: 'PHOTO_UNAVAILABLE' });
      await client.query('UPDATE branches SET cover_media_id = $2, cover_url = NULL WHERE id = $1', [branchId, photo?.rows[0].media_id ?? null]);
    });
    return this.branch(ownerId, branchId);
  }

  async deletePhoto(ownerId: string, branchId: string, photoId: string) {
    const storageKey = await this.database.transaction(async (client) => {
      await requireBranch(client, ownerId, branchId, ['OWNER'], true);
      const deleted = await client.query<{ media_id: string }>('DELETE FROM branch_gallery WHERE branch_id = $1 AND id = $2 RETURNING media_id',
        [branchId, photoId]);
      if (!deleted.rows[0]) throw new NotFoundException({ code: 'PHOTO_UNAVAILABLE' });
      const removed = await client.query<{ storage_key: string | null }>(
        'DELETE FROM media_assets WHERE id = $1 AND owner_id = $2 RETURNING storage_key', [deleted.rows[0].media_id, ownerId],
      );
      return removed.rows[0]?.storage_key ?? null;
    });
    await this.mediaStorage.deleteObjectBestEffort(storageKey);
  }

  private async requireOwner(ownerId: string) {
    const owner = await this.database.query("SELECT 1 FROM role_assignments WHERE user_id = $1 AND role = 'OWNER' LIMIT 1", [ownerId]);
    if (!owner.rowCount) throw new ForbiddenException({ code: 'BUSINESS_ACCESS_DENIED' });
  }

  private serviceValues(input: CreateServiceInput) {
    return [input.name.trim(), input.description?.trim() ?? null, input.priceLkr, input.durationMinutes, input.category];
  }

  private async checkNoActiveBookings(client: PoolClient, branchIds: string[]) {
    const result = await client.query(`SELECT 1 FROM appointments WHERE branch_id = ANY($1::uuid[]) AND ${activeBooking}
      UNION ALL SELECT 1 FROM salon_queue q JOIN branches br ON br.id=q.branch_id WHERE q.branch_id=ANY($1::uuid[])
        AND q.service_date=(now() AT TIME ZONE br.time_zone)::date AND q.status IN ('WAITING','CALLED','IN_SERVICE') LIMIT 1`, [branchIds]);
    if (result.rowCount) throw new ConflictException({ code: 'BRANCH_HAS_ACTIVE_BOOKINGS' });
  }

  private async checkServicesUnused(client: PoolClient, serviceIds: string[]) {
    const result = await client.query(
      `SELECT 1 FROM appointment_services s JOIN appointments a ON a.id = s.appointment_id
       WHERE s.service_id = ANY($1::uuid[]) AND ${activeBooking}
       UNION ALL SELECT 1 FROM salon_queue_services s JOIN salon_queue q ON q.id=s.entry_id JOIN branches br ON br.id=q.branch_id
       WHERE s.service_id=ANY($1::uuid[]) AND q.service_date=(now() AT TIME ZONE br.time_zone)::date
         AND q.status IN ('WAITING','CALLED','IN_SERVICE') LIMIT 1`, [serviceIds],
    );
    if (result.rowCount) throw new ConflictException({ code: 'SERVICE_HAS_ACTIVE_BOOKINGS' });
  }
}
