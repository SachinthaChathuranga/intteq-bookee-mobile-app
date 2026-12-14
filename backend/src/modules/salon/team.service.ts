import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../../database/database.js';
import { normalizeContact } from '../auth/credentials.js';
import { AuthRateLimit } from '../auth/rate-limit.js';
import { SalonRealtime } from './realtime.service.js';
import { enableBranchTemplates } from './branch-services.js';
import type { BonusScheduleInput, PatchStaffInput, StaffInput } from './team.inputs.js';
import { lockWorkUsers, requireDailyWorkBranch } from './work-branch.js';

type Role = StaffInput['role'];
type Commission = StaffInput['commissionType'];
type Tier = BonusScheduleInput['tiers'][number];

interface Member {
  id: string;
  owner_id: string;
  user_id: string;
  name: string;
  contact: string | null;
  role: Role;
  specialty: string;
  has_smartphone: boolean;
  can_perform_services: boolean;
  commission_type: Commission;
  commission_value: string;
  bonus_enabled: boolean;
  assigned_service_ids: string[];
  working_branch_id: string | null;
  accepted_at: Date | null;
  invited_at: Date | null;
  invite_expires_at: Date | null;
}

function contactIdentifier(input: string | null | undefined) {
  if (!input?.trim()) return null;
  const contact = normalizeContact('phone', input) ?? normalizeContact('email', input);
  if (!contact) throw new BadRequestException({ code: 'INVALID_STAFF_CONTACT' });
  return contact;
}

const staffView = `s.id, s.user_id AS "userId", s.name, s.contact, s.role, s.specialty,
  s.working_branch_id AS "workingBranchId",
  s.has_smartphone AS "hasSmartphone", s.can_perform_services AS "canPerformServices", s.commission_type AS "commissionType",
  s.commission_value::float AS "commissionValue", s.bonus_enabled AS "bonusEnabled", s.invited_at AS "invitedAt",
  s.invite_expires_at AS "inviteExpiresAt", s.archived_at AS "archivedAt", s.assigned_service_ids AS "serviceIds",
  CASE WHEN NOT s.has_smartphone THEN 'NO_PHONE' WHEN s.accepted_at IS NOT NULL THEN 'ACCEPTED' ELSE 'PENDING' END AS "inviteStatus",
  '/api/v1/media/' || u.avatar_id AS "avatarUrl",
  ARRAY(SELECT r.branch_id FROM salon_staff_branches r JOIN branches br ON br.id = r.branch_id
    WHERE r.staff_id = s.id AND br.archived_at IS NULL ORDER BY r.branch_id) AS "branchIds"`;

@Injectable()
export class TeamService {
  constructor(private readonly database: Database, private readonly rateLimit: AuthRateLimit, private readonly realtime: SalonRealtime) {}

  async list(ownerId: string) {
    await this.requireOwner(ownerId);
    return (await this.database.query(`SELECT ${staffView} FROM salon_staff s JOIN users u ON u.id = s.user_id
      WHERE s.owner_id = $1 AND s.archived_at IS NULL ORDER BY s.name, s.id`, [ownerId])).rows;
  }

  async myMemberships(userId: string) {
    return (await this.database.query(`SELECT ${staffView},s.owner_id AS "ownerId",o.name AS "ownerName"
      FROM salon_staff s JOIN users u ON u.id=s.user_id JOIN users o ON o.id=s.owner_id
      WHERE s.user_id=$1 AND s.archived_at IS NULL AND s.accepted_at IS NOT NULL ORDER BY o.name,s.id`,[userId])).rows;
  }

  async detail(ownerId: string, staffId: string) {
    const result = await this.database.query(`SELECT ${staffView} FROM salon_staff s JOIN users u ON u.id = s.user_id
      WHERE s.owner_id = $1 AND s.id = $2`, [ownerId, staffId]);
    if (!result.rows[0]) throw new NotFoundException({ code: 'STAFF_UNAVAILABLE' });
    return result.rows[0];
  }

  async lookupContact(ownerId:string, identifier:string) {
    await this.requireOwner(ownerId);
    const contact = contactIdentifier(identifier);
    return { name:contact ? await this.verifiedContactName(ownerId,contact) : null };
  }

  private async verifiedContactName(ownerId:string, contact:string) {
    await this.rateLimit.hit(`staff-contact:${ownerId}`, 30, 60);
    const row = (await this.database.query<{ name:string }>(`SELECT name FROM users
      WHERE registered_at IS NOT NULL AND suspended_at IS NULL AND (
        (email=$1 AND email_verified_at IS NOT NULL) OR (phone=$1 AND phone_verified_at IS NOT NULL)
      )`, [contact])).rows[0];
    return row?.name ?? null;
  }

  async add(ownerId: string, input: StaffInput) {
    await this.requireOwner(ownerId);
    const contact = contactIdentifier(input.identifier);
    this.checkSettings(input.role, input.commissionType, input.commissionValue, input.hasSmartphone, contact, input.branchIds ?? []);
    if (contact && input.role !== 'BARBER') {
      const self = await this.database.query(
        `SELECT 1 FROM users WHERE id=$1 AND ((email=$2 AND email_verified_at IS NOT NULL) OR (phone=$2 AND phone_verified_at IS NOT NULL))`,
        [ownerId, contact],
      );
      if (self.rowCount) throw new BadRequestException({ code: 'INVALID_STAFF_CONTACT' });
    }
    const name = input.name?.trim() ?? (contact ? await this.verifiedContactName(ownerId,contact) : null);
    if (!name) throw new BadRequestException({ code:'STAFF_NAME_REQUIRED' });
    const id = await this.write(async (client) => {
      const branchIds = input.branchIds ?? [];
      await this.checkBranches(client, ownerId, branchIds);
      const serviceIds = await this.resolveServices(client, ownerId, input.serviceIds ?? []);
      const workingBranch = this.managerWorkBranch(input.role, branchIds, input.workingBranchId);
      const user = await client.query<{ id: string }>('INSERT INTO users (name) VALUES ($1) RETURNING id', [name]);
      const member = (await client.query<Member>(
        `INSERT INTO salon_staff (owner_id, user_id, name, contact, role, specialty, has_smartphone, can_perform_services,
           commission_type, commission_value, bonus_enabled, assigned_service_ids, invited_at, invite_expires_at, working_branch_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $7 THEN now() END, CASE WHEN $7 THEN now() + interval '7 days' END,$13)
         RETURNING *`,
        [ownerId, user.rows[0].id, name, contact, input.role, input.specialty?.trim() ?? '', input.hasSmartphone,
          input.canPerformServices ?? (input.role !== 'BARBER' && serviceIds.length > 0),
          input.commissionType, input.commissionValue, input.bonusEnabled ?? false, serviceIds, workingBranch],
      )).rows[0];
      await this.saveBranches(client, member.id, branchIds);
      await this.projectRoles(client, member);
      return member.id;
    });
    return this.detail(ownerId, id);
  }

  async edit(ownerId: string, staffId: string, input: PatchStaffInput) {
    const affected = await this.write(async (client) => {
      await this.lockOwnerBranches(client, ownerId);
      const member = await this.lockMember(client, ownerId, staffId);
      const oldBranches = await this.branchIds(client, staffId);
      const branchIds = input.branchIds ?? oldBranches;
      const serviceIds = input.serviceIds === undefined ? member.assigned_service_ids
        : await this.resolveServices(client, ownerId, input.serviceIds);
      const contact = input.identifier === undefined ? member.contact : contactIdentifier(input.identifier);
      const hasApp = input.hasSmartphone ?? member.has_smartphone;
      const role = input.role ?? member.role;
      const commission = input.commissionType ?? member.commission_type;
      const value = input.commissionValue ?? Number(member.commission_value);
      const rateChanged = commission !== member.commission_type || value !== Number(member.commission_value);
      const bonusEnabled = input.bonusEnabled ?? member.bonus_enabled;
      const bonusChanged = bonusEnabled !== member.bonus_enabled;
      const addedServices = serviceIds.filter((id) => !member.assigned_service_ids.includes(id));
      const removedServices = member.assigned_service_ids.filter((id) => !serviceIds.includes(id));
      const performer = input.canPerformServices ?? (role !== member.role || addedServices.length > 0
        ? role !== 'BARBER' && serviceIds.length > 0
        : member.can_perform_services && (role === 'BARBER' || input.serviceIds === undefined || serviceIds.length > 0));
      const inviteChanged = contact !== member.contact || (hasApp && !member.has_smartphone);
      this.checkSettings(role, commission, value, hasApp, contact, branchIds);
      await this.checkBranches(client, ownerId, branchIds);
      const membershipChanged = oldBranches.length !== branchIds.length || oldBranches.some((id) => !branchIds.includes(id));
      const workingBranch = this.managerWorkBranch(role, branchIds, input.workingBranchId, member.working_branch_id);
      const previousWork = member.role === 'MANAGER'
        ? this.managerWorkBranch(member.role, oldBranches, undefined, member.working_branch_id) : oldBranches[0] ?? null;
      const nextWork = role === 'MANAGER' ? workingBranch : branchIds[0] ?? null;
      const identityChanged = Boolean(member.accepted_at && (inviteChanged || !hasApp));
      const allowedWorkBranches = identityChanged ? null : role === 'MANAGER' ? (workingBranch ? [workingBranch] : []) : branchIds;
      const workChanged = previousWork !== nextWork || (role !== 'MANAGER' && membershipChanged);
      if (workChanged || identityChanged) {
        await lockWorkUsers(client, [member.user_id]);
        await requireDailyWorkBranch(client, [member.user_id], allowedWorkBranches);
      }
      if (workChanged || role !== member.role || performer !== member.can_perform_services || inviteChanged ||
          hasApp !== member.has_smartphone) await this.checkNoBookings(client, member);
      else if (removedServices.length) await this.checkNoBookings(client, member, removedServices);
      let workerId = member.user_id;
      if (identityChanged) {
        workerId = (await client.query<{ id: string }>('INSERT INTO users (name) VALUES ($1) RETURNING id',
          [input.name?.trim() ?? member.name])).rows[0].id;
        await this.removeRoles(client, member);
      }
      const updated = (await client.query<Member>(
        `UPDATE salon_staff SET user_id = $2, name = $3, contact = $4, role = $5, specialty = $6, has_smartphone = $7,
           can_perform_services = $8, commission_type = $9, commission_value = $10, bonus_enabled = $11, assigned_service_ids = $12,
           accepted_at = CASE WHEN $13 OR NOT $7 THEN NULL ELSE accepted_at END,
           invited_at = CASE WHEN NOT $7 THEN NULL WHEN $13 THEN now() ELSE invited_at END,
           invite_expires_at = CASE WHEN NOT $7 THEN NULL WHEN $13 THEN now() + interval '7 days' ELSE invite_expires_at END,
           working_branch_id = $14
         WHERE id = $1 RETURNING *`,
        [staffId, workerId, input.name?.trim() ?? member.name, contact, role, input.specialty?.trim() ?? member.specialty,
          hasApp, performer, commission, value, bonusEnabled, serviceIds, inviteChanged, workingBranch],
      )).rows[0];
      if (rateChanged) {
        await client.query(`UPDATE salon_workdays w SET commission_type=$2, commission_value=$3, rate_updated_at=clock_timestamp()
          FROM branches br WHERE w.staff_id=$1 AND w.branch_id=br.id
            AND w.service_date=(now() AT TIME ZONE br.time_zone)::date`, [staffId, commission, value]);
      }
      if (bonusChanged) {
        await client.query(`UPDATE salon_workdays w SET bonus_enabled=$2, bonus_tiers=COALESCE((SELECT jsonb_agg(
          jsonb_build_object('min',t.minimum,'max',t.maximum,'rate',t.rate) ORDER BY t.minimum)
          FROM owner_bonus_tiers t WHERE t.owner_id=$3),'[]'::jsonb), bonus_updated_at=clock_timestamp()
          FROM branches br WHERE w.staff_id=$1 AND w.branch_id=br.id
            AND w.service_date=(now() AT TIME ZONE br.time_zone)::date`, [staffId, bonusEnabled, ownerId]);
      }
      if (membershipChanged) await this.saveBranches(client, staffId, branchIds);
      await client.query('UPDATE users SET name = $2 WHERE id = $1 AND registered_at IS NULL', [workerId, updated.name]);
      const previousServiceBranches = member.role === 'MANAGER' ? oldBranches.filter((id) => id === previousWork) : oldBranches;
      await this.projectRoles(client, updated, {
        branches: branchIds.filter((id) => !(member.role === 'BARBER' || member.can_perform_services) || !previousServiceBranches.includes(id)),
        services: addedServices,
      });
      return rateChanged || bonusChanged || workChanged || addedServices.length > 0 || removedServices.length > 0 || performer !== member.can_perform_services
        ? [...new Set([...oldBranches, ...branchIds])] : [];
    });
    for (const branchId of affected) this.realtime.publish({ type:'cashier.changed', branchId });
    return this.detail(ownerId, staffId);
  }

  async remove(ownerId: string, staffId: string) {
    await this.database.transaction(async (client) => {
      await this.lockOwnerBranches(client, ownerId);
      const member = await this.lockMember(client, ownerId, staffId);
      await this.checkNoBookings(client, member);
      await this.removeRoles(client, member);
      await client.query('UPDATE salon_staff SET archived_at = now() WHERE id = $1', [staffId]);
    });
  }

  async renew(ownerId: string, staffId: string) {
    const result = await this.database.query(
      `UPDATE salon_staff SET invited_at = now(), invite_expires_at = now() + interval '7 days'
       WHERE id = $1 AND owner_id = $2 AND archived_at IS NULL AND has_smartphone AND accepted_at IS NULL`,
      [staffId, ownerId],
    );
    if (!result.rowCount) throw new NotFoundException({ code: 'INVITE_UNAVAILABLE' });
    return this.detail(ownerId, staffId);
  }

  async invitations(userId: string) {
    return (await this.database.query(
      `SELECT s.id, o.name AS "ownerName", s.name, s.role, s.invited_at AS "invitedAt", s.invite_expires_at AS "expiresAt",
         ARRAY(SELECT br.name FROM salon_staff_branches sb JOIN branches br ON br.id = sb.branch_id
           WHERE sb.staff_id = s.id AND br.archived_at IS NULL ORDER BY br.name) AS branches
       FROM salon_staff s JOIN users o ON o.id = s.owner_id JOIN users u ON u.id = $1
       WHERE s.archived_at IS NULL AND s.has_smartphone AND s.accepted_at IS NULL
         AND s.invite_expires_at > now() AND (
           (u.email_verified_at IS NOT NULL AND s.contact = u.email) OR (u.phone_verified_at IS NOT NULL AND s.contact = u.phone))
       ORDER BY s.invited_at DESC`, [userId],
    )).rows;
  }

  async decideInvitation(userId: string, staffId: string, accept: boolean) {
    return this.write(async (client) => {
      const invitation = `SELECT s.* FROM salon_staff s JOIN users u ON u.id = $1
         WHERE s.id = $2 AND s.archived_at IS NULL AND has_smartphone AND accepted_at IS NULL
           AND invite_expires_at > now() AND ((u.email_verified_at IS NOT NULL AND s.contact = u.email)
           OR (u.phone_verified_at IS NOT NULL AND s.contact = u.phone))`;
      if (accept) {
        const available = (await client.query<Member>(invitation, [userId, staffId])).rows[0];
        if (!available) throw new NotFoundException({ code: 'INVITE_UNAVAILABLE' });
        await this.lockOwnerBranches(client, available.owner_id);
      }
      const member = (await client.query<Member>(`${invitation} FOR UPDATE OF s`, [userId, staffId])).rows[0];
      if (!member) throw new NotFoundException({ code: 'INVITE_UNAVAILABLE' });
      if (!accept) {
        await client.query('UPDATE salon_staff SET archived_at = now() WHERE id = $1', [staffId]);
        return;
      }
      const branches = await this.branchIds(client, staffId);
      const work = member.role === 'MANAGER'
        ? this.managerWorkBranch(member.role, branches, undefined, member.working_branch_id) : branches;
      await lockWorkUsers(client, [userId]);
      await requireDailyWorkBranch(client, [userId], work);
      const updated = (await client.query<Member>(
        'UPDATE salon_staff SET user_id = $2, accepted_at = now() WHERE id = $1 RETURNING *', [staffId, userId],
      )).rows[0];
      await this.projectRoles(client, updated);
    });
  }

  async enableOwnerBarber(ownerId: string, branchId: string) {
    await this.requireOwner(ownerId);
    const staffId = await this.write(async (client) => {
      await this.lockOwnerBranches(client, ownerId);
      await this.checkBranches(client, ownerId, [branchId]);
      const existing = (await client.query<Member>(
        'SELECT * FROM salon_staff WHERE owner_id = $1 AND user_id = $1 AND archived_at IS NULL FOR UPDATE', [ownerId],
      )).rows[0];
      await lockWorkUsers(client, [ownerId]);
      await requireDailyWorkBranch(client, [ownerId], branchId);
      if (existing) {
        const branches = await this.branchIds(client, existing.id);
        if (branches.includes(branchId) && (existing.role === 'BARBER' || existing.can_perform_services)) return existing.id;
        await this.checkNoBookings(client, existing);
      }
      const member = existing ?? (await client.query<Member>(
        `INSERT INTO salon_staff (owner_id, user_id, name, contact, role, accepted_at)
         SELECT id, id, name, COALESCE(phone,email), 'BARBER', now() FROM users WHERE id = $1 RETURNING *`, [ownerId],
      )).rows[0];
      if (member.role !== 'BARBER' && !member.can_perform_services) {
        member.role = 'BARBER';
        member.can_perform_services = true;
        await client.query("UPDATE salon_staff SET role = 'BARBER', can_perform_services = true WHERE id = $1", [member.id]);
      }
      const services = await client.query<{ id: string }>('SELECT COALESCE(template_id,id) AS id FROM services WHERE branch_id = $1 AND is_active', [branchId]);
      member.assigned_service_ids = services.rows.map((row) => row.id);
      await client.query('UPDATE salon_staff SET assigned_service_ids = $2 WHERE id = $1', [member.id, member.assigned_service_ids]);
      await this.saveBranches(client, member.id, [branchId]);
      await this.projectRoles(client, member);
      return member.id;
    });
    return this.detail(ownerId, staffId);
  }

  async bonusTiers(ownerId: string) {
    await this.requireOwner(ownerId);
    return (await this.database.query(
      'SELECT minimum::float AS min, maximum::float AS max, rate::float FROM owner_bonus_tiers WHERE owner_id = $1 ORDER BY minimum', [ownerId],
    )).rows;
  }

  async setBonusTiers(ownerId: string, tiers: Tier[]) {
    await this.requireOwner(ownerId);
    const sorted = [...tiers].sort((a, b) => a.min - b.min);
    if (sorted.some((tier, index) => (tier.max !== null && tier.max <= tier.min) ||
      (index > 0 && (sorted[index - 1].max ?? Infinity) > tier.min))) {
      throw new BadRequestException({ code: 'BONUS_TIER_CONFLICT' });
    }
    const affected = await this.database.transaction(async (client) => {
      await this.lockOwnerBranches(client, ownerId);
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [ownerId]);
      await client.query('DELETE FROM owner_bonus_tiers WHERE owner_id = $1', [ownerId]);
      await client.query(`INSERT INTO owner_bonus_tiers (owner_id, minimum, maximum, rate)
        SELECT $1, min, max, rate FROM jsonb_to_recordset($2::jsonb) AS t(min numeric,max numeric,rate numeric)`,
        [ownerId, JSON.stringify(sorted)]);
      return (await client.query<{ branch_id: string }>(`UPDATE salon_workdays w SET bonus_enabled=s.bonus_enabled,
          bonus_tiers=$2::jsonb, bonus_updated_at=clock_timestamp()
        FROM salon_staff s, branches br WHERE w.staff_id=s.id AND s.owner_id=$1 AND s.archived_at IS NULL AND br.id=w.branch_id
          AND w.service_date=(now() AT TIME ZONE br.time_zone)::date AND (w.bonus_enabled OR s.bonus_enabled)
          AND (w.bonus_enabled,w.bonus_tiers) IS DISTINCT FROM (s.bonus_enabled,$2::jsonb) RETURNING w.branch_id`,
      [ownerId,JSON.stringify(sorted)])).rows;
    });
    for (const branchId of new Set(affected.map(({ branch_id }) => branch_id))) this.realtime.publish({ type:'cashier.changed',branchId });
    return sorted;
  }

  private checkSettings(role: Role, commission: Commission, value: number, hasApp: boolean, contact: string | null, branches: string[]) {
    if ((commission === 'PERCENT' || commission === 'PER_SERVICE_PERCENT') && value > 100) {
      throw new BadRequestException({ code: 'INVALID_COMMISSION' });
    }
    if (hasApp && !contact) throw new BadRequestException({ code: 'STAFF_CONTACT_REQUIRED' });
    if (role === 'RECEPTIONIST' && branches.length > 1) throw new BadRequestException({ code: 'INVALID_STAFF_BRANCH' });
  }

  private async requireOwner(ownerId: string) {
    const result = await this.database.query("SELECT 1 FROM role_assignments WHERE user_id = $1 AND role = 'OWNER' LIMIT 1", [ownerId]);
    if (!result.rowCount) throw new ForbiddenException({ code: 'BUSINESS_ACCESS_DENIED' });
  }

  private async lockMember(client: PoolClient, ownerId: string, staffId: string) {
    const result = await client.query<Member>('SELECT * FROM salon_staff WHERE id = $1 AND owner_id = $2 AND archived_at IS NULL FOR UPDATE',
      [staffId, ownerId]);
    if (!result.rows[0]) throw new NotFoundException({ code: 'STAFF_UNAVAILABLE' });
    return result.rows[0];
  }

  private async branchIds(client: PoolClient, staffId: string) {
    return (await client.query<{ branch_id: string }>(
      `SELECT sb.branch_id FROM salon_staff_branches sb JOIN branches br ON br.id = sb.branch_id
       WHERE sb.staff_id = $1 AND br.archived_at IS NULL ORDER BY sb.branch_id`, [staffId],
    )).rows.map((row) => row.branch_id);
  }

  private managerWorkBranch(role: Role, branches: string[], requested?: string | null, current?: string | null) {
    if (requested && (role !== 'MANAGER' || !branches.includes(requested))) {
      throw new BadRequestException({ code: 'INVALID_STAFF_BRANCH' });
    }
    if (role !== 'MANAGER') return null;
    return requested ?? (current && branches.includes(current) ? current : [...branches].sort()[0] ?? null);
  }

  private async checkBranches(client: PoolClient, ownerId: string, branchIds: string[]) {
    const result = await client.query(
      `SELECT br.id FROM branches br JOIN businesses b ON b.id = br.business_id WHERE b.owner_id = $1
       AND b.status <> 'REJECTED' AND br.id = ANY($2::uuid[]) AND br.archived_at IS NULL ORDER BY br.id FOR UPDATE OF br`, [ownerId, branchIds],
    );
    if (result.rowCount !== branchIds.length) throw new BadRequestException({ code: 'INVALID_STAFF_BRANCH' });
  }

  private async resolveServices(client: PoolClient, ownerId: string, serviceIds: string[]) {
    if (!serviceIds.length) return [];
    const result = await client.query<{ selected: string; id: string }>(
      `SELECT id AS selected, id FROM service_templates WHERE owner_id = $1 AND archived_at IS NULL AND id = ANY($2::uuid[])
       UNION
       SELECT s.id AS selected, COALESCE(s.template_id,s.id) AS id FROM services s
       JOIN branches br ON br.id = s.branch_id JOIN businesses b ON b.id = br.business_id
       LEFT JOIN service_templates t ON t.id = s.template_id
       WHERE b.owner_id = $1 AND s.id = ANY($2::uuid[]) AND br.archived_at IS NULL
         AND (t.archived_at IS NULL AND (s.template_id IS NULL OR t.owner_id = $1))`,
      [ownerId, serviceIds],
    );
    if (new Set(result.rows.map(({ selected }) => selected)).size !== serviceIds.length) throw new BadRequestException({ code: 'SERVICE_UNAVAILABLE' });
    return [...new Set(result.rows.map(({ id }) => id))];
  }

  private async saveBranches(client: PoolClient, staffId: string, branchIds: string[]) {
    await client.query('DELETE FROM salon_staff_branches WHERE staff_id = $1', [staffId]);
    await client.query('INSERT INTO salon_staff_branches (staff_id, branch_id) SELECT $1, unnest($2::uuid[])', [staffId, branchIds]);
  }

  private async lockOwnerBranches(client: PoolClient, ownerId: string) {
    await client.query(`SELECT br.id FROM branches br JOIN businesses b ON b.id = br.business_id
      WHERE b.owner_id = $1 AND br.archived_at IS NULL ORDER BY br.id FOR UPDATE OF br`, [ownerId]);
  }

  private async checkNoBookings(client: PoolClient, member: Member, serviceIds: string[] | null = null) {
    const active = await client.query(
      `SELECT 1 FROM appointments a JOIN branches br ON br.id = a.branch_id JOIN businesses b ON b.id = br.business_id
       WHERE a.barber_id = $1 AND b.owner_id = $2 AND a.status IN ('PENDING','SUGGESTED','APPROVED')
         AND a.end_at > now() AND ($3::uuid[] IS NULL OR EXISTS (
           SELECT 1 FROM appointment_services ap JOIN services svc ON svc.id=ap.service_id
           WHERE ap.appointment_id=a.id AND COALESCE(svc.template_id,svc.id)=ANY($3)))
       UNION ALL SELECT 1 FROM salon_queue q JOIN branches br ON br.id=q.branch_id JOIN businesses b ON b.id=br.business_id
       WHERE q.barber_id=$1 AND b.owner_id=$2 AND q.service_date=(now() AT TIME ZONE br.time_zone)::date
         AND q.status IN ('WAITING','CALLED','IN_SERVICE') AND ($3::uuid[] IS NULL OR EXISTS (
           SELECT 1 FROM salon_queue_services qs JOIN services svc ON svc.id=qs.service_id
           WHERE qs.entry_id=q.id AND COALESCE(svc.template_id,svc.id)=ANY($3))) LIMIT 1`, [member.user_id, member.owner_id, serviceIds],
    );
    if (active.rowCount) throw new ConflictException({ code: 'STAFF_HAS_ACTIVE_BOOKINGS' });
  }

  private async removeRoles(client: PoolClient, member: Member) {
    const values = [member.user_id, member.owner_id];
    await client.query(`UPDATE salon_shifts sh SET status = 'ENDED', ended_at = now()
      FROM branches br JOIN businesses b ON b.id = br.business_id
      WHERE sh.branch_id = br.id AND sh.barber_id = $1 AND b.owner_id = $2 AND sh.status IN ('ACTIVE','PAUSED')`, values);
    await client.query(`DELETE FROM role_assignments r USING businesses b WHERE r.business_id = b.id
      AND r.user_id = $1 AND b.owner_id = $2 AND r.role IN ('BARBER','RECEPTIONIST','MANAGER')`, values);
    await client.query(`UPDATE barber_booking_settings s SET accepts_appointments = false FROM branches br JOIN businesses b ON b.id = br.business_id
      WHERE s.branch_id = br.id AND s.barber_id = $1 AND b.owner_id = $2`, values);
    await client.query(`DELETE FROM barber_services bs USING services svc, branches br, businesses b
      WHERE bs.service_id = svc.id AND svc.branch_id = br.id AND br.business_id = b.id AND bs.barber_id = $1 AND b.owner_id = $2`,
    values);
  }

  private async projectRoles(client: PoolClient, member: Member, added?: { branches: string[]; services: string[] }) {
    await this.removeRoles(client, member);
    if (member.has_smartphone && !member.accepted_at) return;
    const roles: Role[] = member.role === 'BARBER' || !member.can_perform_services ? [member.role] : [member.role, 'BARBER'];
    const branches = await this.branchIds(client, member.id);
    const workingBranch = this.managerWorkBranch(member.role, branches, undefined, member.working_branch_id);
    const assignments = [member.user_id, member.id, roles, workingBranch];
    await client.query(`INSERT INTO role_assignments (user_id, role, business_id, branch_id)
      SELECT $1, granted.role, br.business_id, br.id FROM salon_staff_branches sb JOIN branches br ON br.id = sb.branch_id
      CROSS JOIN unnest($3::text[]) AS granted(role)
      WHERE sb.staff_id = $2 AND br.archived_at IS NULL AND (granted.role <> 'BARBER' OR $4::uuid IS NULL OR br.id = $4)
      ON CONFLICT DO NOTHING`, assignments);
    if (!roles.includes('BARBER')) return;
    const serviceBranches = workingBranch ? [workingBranch] : branches;
    await enableBranchTemplates(client, member.owner_id, serviceBranches, added?.services ?? member.assigned_service_ids);
    if (added) await enableBranchTemplates(client, member.owner_id,
      serviceBranches.filter((id) => added.branches.includes(id)), member.assigned_service_ids);
    await client.query(`INSERT INTO barber_booking_settings (branch_id, barber_id, accepts_appointments, has_app)
      SELECT br.id,$1,true,$3 FROM salon_staff_branches sb JOIN branches br ON br.id = sb.branch_id
      WHERE sb.staff_id = $2 AND br.archived_at IS NULL AND ($4::uuid IS NULL OR br.id = $4)
      ON CONFLICT (branch_id,barber_id) DO UPDATE SET accepts_appointments = true, has_app = EXCLUDED.has_app`,
    [member.user_id, member.id, member.has_smartphone, workingBranch]);
    await client.query(`INSERT INTO barber_services (barber_id, service_id) SELECT $1,s.id FROM services s
      JOIN salon_staff_branches sb ON sb.branch_id = s.branch_id WHERE sb.staff_id = $2 AND s.is_active
        AND ($4::uuid IS NULL OR s.branch_id = $4)
        AND (s.id = ANY($3::uuid[]) OR s.template_id = ANY($3::uuid[])) ON CONFLICT DO NOTHING`,
    [member.user_id, member.id, member.assigned_service_ids, workingBranch]);
  }

  private async write<T>(run: (client: PoolClient) => Promise<T>) {
    try {
      return await this.database.transaction(run);
    } catch (error) {
      if ((error as { code?: string })?.code === '23505') throw new ConflictException({ code: 'DUPLICATE_STAFF' });
      throw error;
    }
  }
}
