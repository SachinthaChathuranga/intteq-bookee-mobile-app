import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../../database/database.js';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { SmsService } from '../../services/sms/sms.service.js';
import { recordNotifications } from '../accounts/notifications.service.js';
import { normalizeContact } from '../auth/credentials.js';
import { requireBranch } from './branch-access.js';
import type { BranchAccess } from './branch-access.js';
import type { CompleteVisitInput, JoinQueueInput, QueueUpdateInput, WalkInInput } from './queue.inputs.js';
import type { RangeInput } from './finance.inputs.js';
import { validateRange } from './cashier.service.js';
import { SalonRealtime } from './realtime.service.js';
import { requireOpenDrawer } from './cash-access.js';
import { AutomaticShifts } from './automatic-shifts.service.js';
import { branchOpen } from './branch-opening.js';
import { bookableBarber } from './customer-barbers.js';
import { captureBarberWorkday, captureWorkday } from './payroll.service.js';
import { claimWorkBranch, requireDailyWorkBranch, requireManagerWorkBranch } from './work-branch.js';

type Status = 'WAITING' | 'CALLED' | 'IN_SERVICE' | 'COMPLETED' | 'NO_SHOW' | 'LEFT';
type Source = 'APP' | 'APPOINTMENT' | 'WALK_IN_ANON' | 'WALK_IN_VERIFIED';
type Action = 'seat' | 'no-show' | 'left';
type ShiftAction = 'start' | 'pause' | 'resume' | 'end';

interface Entry {
  id: string;
  branch_id: string;
  barber_id: string | null;
  customer_id: string | null;
  customer_name: string;
  appointment_id: string | null;
  source: Source;
  status: Status;
}

const branchStaff = ['OWNER', 'MANAGER', 'RECEPTIONIST', 'BARBER'] as const;
const deskRoles = ['OWNER', 'MANAGER', 'RECEPTIONIST'] as const;
const entrySelect = `q.id, q.branch_id AS "branchId", q.barber_id AS "barberId", q.customer_id AS "customerId",
  q.customer_name AS "customerName", q.appointment_id AS "appointmentId", q.source, q.status,
  q.service_date::text AS date, q.token_number AS "tokenNumber", q.joined_at AS "joinedAt", q.called_at AS "calledAt",
  q.started_at AS "startedAt", q.closed_at AS "closedAt", q.manual_position AS "manualPosition",
  q.no_show_flagged AS "noShowFlagged", ARRAY(SELECT s.service_id FROM salon_queue_services s WHERE s.entry_id = q.id ORDER BY s.service_id) AS "serviceIds",
  (SELECT COALESCE(json_agg(json_build_object('id',s.service_id,'name',s.name,'priceLkr',s.price_lkr,'durationMinutes',s.duration_minutes)
    ORDER BY s.name,s.service_id),'[]') FROM salon_queue_services s WHERE s.entry_id = q.id) AS services`;
const completedAmount = `p.id AS "paymentId",p.amount_lkr::float AS "amountLkr",p.original_lkr::float AS "originalLkr",
  p.completed_at AS "completedAt"`;

@Injectable()
export class QueueService {
  constructor(private readonly database: Database, private readonly realtime: SalonRealtime,
    private readonly automaticShifts: AutomaticShifts, @Inject(SmsService) private readonly sms: SmsService,
    @Inject(ENVIRONMENT) private readonly env: Environment) {}

  async floor(actorId: string, branchId: string) {
    const branch = await requireBranch(this.database, actorId, branchId, branchStaff);
    await requireManagerWorkBranch(this.database, actorId, branch);
    await this.automaticShifts.synchronize(branchId);
    const [entries, shifts, barbers, workspace, services] = await Promise.all([
      this.database.query(`SELECT ${entrySelect},${completedAmount},u.phone AS "customerPhone",p.completed_by AS "completedById",
        p.adjustment_reason AS "adjustmentReason"
        FROM salon_queue q LEFT JOIN users u ON u.id = q.customer_id LEFT JOIN salon_visit_payments p ON p.queue_entry_id=q.id
        WHERE q.branch_id = $1 AND q.service_date = $2 ORDER BY q.manual_position NULLS LAST,q.joined_at,q.id`, [branchId, branch.today]),
      this.database.query(`SELECT id, barber_id AS "barberId", status, started_at AS "startedAt", ended_at AS "endedAt"
        FROM salon_shifts WHERE branch_id = $1 AND service_date = $2 ORDER BY started_at,id`, [branchId, branch.today]),
      this.database.query(`SELECT u.id AS "barberId", s.id AS "staffId", COALESCE(s.name,u.name) AS name,
        COALESCE(s.role,'BARBER') AS role, COALESCE(s.specialty,'') AS specialty, b.has_app AS "hasApp",
        b.accepts_appointments AS "acceptsAppointments", '/api/v1/media/' || u.avatar_id AS "avatarUrl",
        ARRAY(SELECT svc.id FROM barber_services coverage JOIN services svc ON svc.id=coverage.service_id
          WHERE coverage.barber_id=u.id AND svc.branch_id=$1 AND svc.is_active ORDER BY svc.id) AS "serviceIds"
        FROM barber_booking_settings b JOIN users u ON u.id=b.barber_id
        LEFT JOIN salon_staff s ON s.user_id=u.id AND s.owner_id=$2 AND s.archived_at IS NULL
        WHERE b.branch_id=$1 AND u.suspended_at IS NULL AND EXISTS (
          SELECT 1 FROM role_assignments r WHERE r.branch_id=$1 AND r.user_id=u.id AND r.role='BARBER'
        )
        ORDER BY b.has_app,lower(COALESCE(s.name,u.name)),u.id`, [branchId, branch.ownerId]),
      this.database.query(`SELECT br.id,br.name,br.business_id AS "businessId",b.name AS "businessName",b.status AS "businessStatus",
        br.online_bookings_paused AS "onlineBookingsPaused",br.manual_status_date::text AS "manualStatusDate",br.manual_open AS "manualOpen",
        br.time_zone AS "timeZone",
        COALESCE((SELECT json_agg(json_build_object('day',h.day_of_week,'opens',to_char(h.opens_at,'HH24:MI'),
          'closes',to_char(h.closes_at,'HH24:MI')) ORDER BY h.day_of_week) FROM branch_hours h WHERE h.branch_id=br.id),'[]') AS hours
        FROM branches br JOIN businesses b ON b.id=br.business_id WHERE br.id=$1`,[branchId]),
      this.database.query(`SELECT id,name,template_id AS "templateId",description,category,price_lkr AS "priceLkr",
        duration_minutes AS "durationMinutes" FROM services WHERE branch_id=$1 AND is_active ORDER BY name,id`,[branchId]),
    ]);
    return { entries:entries.rows,shifts:shifts.rows,barbers:barbers.rows,date:branch.today,branch:workspace.rows[0],services:services.rows };
  }

  async mine(userId: string) {
    return (await this.database.query(`SELECT ${entrySelect},
      br.name AS "branchName",br.time_zone AS "timeZone",COALESCE(staff.name,barber.name) AS "barberName",
      (SELECT count(*)::int FROM salon_queue ahead WHERE ahead.branch_id = q.branch_id AND ahead.service_date = q.service_date
        AND ahead.barber_id IS NOT DISTINCT FROM q.barber_id AND ahead.status = 'WAITING'
        AND (COALESCE(ahead.manual_position,2147483647),ahead.joined_at,ahead.id) <
          (COALESCE(q.manual_position,2147483647),q.joined_at,q.id)) AS "peopleAhead",
      CASE WHEN q.status = 'WAITING' THEN (
        WITH eligible AS (
          SELECT q.barber_id AS barber_id WHERE q.barber_id IS NOT NULL
          UNION ALL SELECT sh.barber_id FROM salon_shifts sh JOIN barber_booking_settings s ON s.branch_id=sh.branch_id AND s.barber_id=sh.barber_id
            WHERE q.barber_id IS NULL AND sh.branch_id=q.branch_id
            AND sh.service_date=q.service_date AND sh.status='ACTIVE' AND ${bookableBarber} AND NOT EXISTS (
              SELECT 1 FROM salon_queue_services required WHERE required.entry_id=q.id AND NOT EXISTS (
                SELECT 1 FROM barber_services coverage WHERE coverage.barber_id=sh.barber_id AND coverage.service_id=required.service_id
              )
            )
        ), workload AS (
          SELECT GREATEST(0,sum(s.duration_minutes) - CASE WHEN other.started_at IS NULL THEN 0
            ELSE extract(epoch FROM now()-other.started_at)/60 END) AS minutes
          FROM salon_queue other JOIN salon_queue_services s ON s.entry_id=other.id
          WHERE other.branch_id=q.branch_id AND other.service_date=q.service_date AND other.id<>q.id
            AND (other.barber_id IN (SELECT barber_id FROM eligible) OR (q.barber_id IS NULL AND other.barber_id IS NULL))
            AND (other.status IN ('CALLED','IN_SERVICE') OR (other.status='WAITING' AND
              (other.barber_id IS DISTINCT FROM q.barber_id OR (COALESCE(other.manual_position,2147483647),other.joined_at,other.id)
               < (COALESCE(q.manual_position,2147483647),q.joined_at,q.id))))
          GROUP BY other.id
        ) SELECT (ceil(COALESCE(sum(minutes),0)/NULLIF((SELECT count(*) FROM eligible),0)/5)*5)::int FROM workload
      ) END AS "estimatedWaitMinutes"
      FROM salon_queue q JOIN branches br ON br.id = q.branch_id JOIN businesses b ON b.id=br.business_id
      LEFT JOIN users barber ON barber.id=q.barber_id
      LEFT JOIN salon_staff staff ON staff.user_id=q.barber_id AND staff.owner_id=b.owner_id AND staff.archived_at IS NULL
      WHERE q.customer_id = $1 AND q.service_date = (now() AT TIME ZONE br.time_zone)::date
      ORDER BY q.joined_at DESC`, [userId])).rows;
  }

  async history(userId:string,range:RangeInput) {
    validateRange(range);
    return (await this.database.query(`SELECT ${entrySelect},${completedAmount},br.name AS "branchName",br.time_zone AS "timeZone",
      b.name AS "salonName",COALESCE(staff.name,u.name) AS "barberName"
      FROM salon_queue q JOIN branches br ON br.id=q.branch_id JOIN businesses b ON b.id=br.business_id
      LEFT JOIN users u ON u.id=q.barber_id
      LEFT JOIN salon_staff staff ON staff.user_id=q.barber_id AND staff.owner_id=b.owner_id AND staff.archived_at IS NULL
      LEFT JOIN salon_visit_payments p ON p.queue_entry_id=q.id
      WHERE q.customer_id=$1 AND q.appointment_id IS NULL AND q.source <> 'APPOINTMENT' AND q.service_date BETWEEN $2 AND $3
        AND q.status IN ('COMPLETED','NO_SHOW','LEFT') ORDER BY q.service_date DESC,q.joined_at DESC,q.id`,
    [userId,range.from,range.to])).rows;
  }

  async lookupWalkIn(actorId: string, branchId: string, rawPhone: string) {
    const branch = await requireBranch(this.database, actorId, branchId, branchStaff);
    await requireManagerWorkBranch(this.database, actorId, branch);
    const phone = normalizeContact('phone', rawPhone);
    if (!phone) throw new BadRequestException({ code: 'INVALID_CUSTOMER_PHONE' });
    const result = await this.database.query<{ name: string }>(
      'SELECT name FROM users WHERE phone=$1 AND (phone_verified_at IS NOT NULL OR registered_at IS NULL)', [phone],
    );
    return { name: result.rows[0]?.name ?? null };
  }

  async shiftHistory(actorId: string, branchId: string, barberId: string, range: RangeInput) {
    validateRange(range);
    const roles = actorId === barberId ? ['OWNER', 'MANAGER', 'RECEPTIONIST', 'BARBER'] as const : ['OWNER', 'MANAGER', 'RECEPTIONIST'] as const;
    await requireBranch(this.database, actorId, branchId, roles);
    return (await this.database.query(
      `SELECT id, branch_id AS "branchId", barber_id AS "barberId", service_date::text AS date,
         status, started_at AS "startedAt", ended_at AS "endedAt",
         CASE WHEN ended_at IS NOT NULL THEN floor(extract(epoch FROM ended_at-started_at))::int END AS "durationSeconds"
       FROM salon_shifts WHERE branch_id=$1 AND barber_id=$2 AND service_date BETWEEN $3 AND $4
       ORDER BY service_date DESC, started_at DESC, id`,
      [branchId, barberId, range.from, range.to],
    )).rows;
  }

  async shift(actorId: string, branchId: string, action: ShiftAction, barberId = actorId) {
    const result = await this.withBranch(actorId, branchId, async (client, branch) => {
      await this.authorizeBarber(client, actorId, branch, barberId);
      if (action !== 'end') await requireDailyWorkBranch(client, [barberId], branchId, branch.today);
      if (action === 'start') {
        const current = await client.query(`SELECT id,branch_id AS "branchId",barber_id AS "barberId",status,started_at AS "startedAt"
          FROM salon_shifts WHERE barber_id=$1 AND branch_id=$2 AND service_date=$3 AND status='ACTIVE'`, [barberId,branchId,branch.today]);
        if (current.rows[0]) {
          await captureBarberWorkday(client,branch,barberId,actorId);
          return current.rows[0];
        }
        const paused = await client.query(`UPDATE salon_shifts SET status='ACTIVE'
          WHERE barber_id=$1 AND branch_id=$2 AND service_date=$3 AND status='PAUSED'
          RETURNING id,branch_id AS "branchId",barber_id AS "barberId",status,started_at AS "startedAt"`, [barberId,branchId,branch.today]);
        if (paused.rows[0]) {
          await captureBarberWorkday(client,branch,barberId,actorId);
          return paused.rows[0];
        }
        await client.query(`UPDATE salon_shifts SET ended_manually = false
          WHERE barber_id=$1 AND branch_id=$2 AND service_date=$3 AND ended_manually`, [barberId,branchId,branch.today]);
        await client.query(`UPDATE salon_shifts SET status = 'ENDED', ended_at = now() WHERE barber_id = $1
          AND status IN ('ACTIVE','PAUSED') AND service_date < $2`, [barberId, branch.today]);
        const started = await client.query(`INSERT INTO salon_shifts (branch_id,barber_id,service_date) VALUES ($1,$2,$3)
           ON CONFLICT (barber_id) WHERE status IN ('ACTIVE','PAUSED') DO NOTHING
           RETURNING id,branch_id AS "branchId",barber_id AS "barberId",status,started_at AS "startedAt"`,
        [branchId, barberId, branch.today]);
        if (!started.rows[0]) throw new ConflictException({ code: 'SHIFT_ALREADY_ACTIVE' });
        await captureBarberWorkday(client,branch,barberId,actorId);
        const followers = await client.query<{ user_id:string }>('SELECT user_id FROM favourite_barbers WHERE barber_id=$1 AND branch_id=$2',
          [barberId,branchId]);
        await recordNotifications(client,followers.rows.map(({ user_id }) => user_id),'barber-on-shift',
          'shift:'+started.rows[0].id,{ branchId,barberId });
        return started.rows[0];
      }
      let endingShiftId: string | null = null;
      if (action === 'end') {
        const active = await client.query(`SELECT 1 FROM salon_queue WHERE branch_id = $1 AND service_date = $2
          AND barber_id = $3 AND status IN ('WAITING','CALLED','IN_SERVICE') LIMIT 1`, [branchId, branch.today, barberId]);
        if (active.rowCount) throw new ConflictException({ code: 'SHIFT_HAS_CUSTOMERS' });
        endingShiftId = (await client.query<{ id: string }>(`SELECT id FROM salon_shifts
          WHERE branch_id = $1 AND barber_id = $2 AND service_date = $3 AND status IN ('ACTIVE','PAUSED')`, [branchId, barberId, branch.today])).rows[0]?.id ?? null;
        await this.automaticShifts.synchronizeLocked(client, branchId);
      }
      const target = action === 'end' ? 'ENDED' : action === 'pause' ? 'PAUSED' : 'ACTIVE';
      const allowed = action === 'end' ? ['ACTIVE','PAUSED'] : action === 'pause' ? ['ACTIVE'] : ['PAUSED'];
      const updated = await client.query(`UPDATE salon_shifts SET status = $4, ended_manually=($4='ENDED'),
        ended_at = CASE WHEN $4 = 'ENDED' THEN COALESCE(ended_at, now()) END
        WHERE branch_id = $1 AND barber_id = $2 AND service_date = $3 AND (status = ANY($5::text[]) OR ($4 = 'ENDED' AND id = $6::uuid))
        RETURNING id,branch_id AS "branchId",barber_id AS "barberId",status,started_at AS "startedAt",ended_at AS "endedAt"`,
      [branchId, barberId, branch.today, target, allowed, endingShiftId]);
      if (!updated.rows[0]) throw new ConflictException({ code: 'SHIFT_CHANGE_UNAVAILABLE' });
      return updated.rows[0];
    }, 'shift.changed', undefined, action === 'end' && barberId !== actorId);
    return result;
  }

  async walkIn(actorId: string, branchId: string, input: WalkInInput) {
    return this.withBranch(actorId, branchId, async (client, branch) => {
      const duplicate = await this.requested(client, actorId, branchId, input.requestId);
      if (duplicate) return duplicate;
      const phone = input.phone?.trim() ? normalizeContact('phone', input.phone) : null;
      if (input.phone?.trim() && !phone) throw new BadRequestException({ code: 'INVALID_CUSTOMER_PHONE' });
      const token = (await client.query<{ next_number: number }>(
        `INSERT INTO salon_queue_counters (branch_id,service_date,next_number) VALUES ($1,$2,1)
         ON CONFLICT (branch_id,service_date) DO UPDATE SET next_number = salon_queue_counters.next_number + 1
         RETURNING next_number`, [branchId, branch.today],
      )).rows[0].next_number;
      const guest = 'W-' + String(token).padStart(2,'0');
      let customer: { id: string; name: string } | undefined;
      if (phone) {
        customer = (await client.query<{ id: string; name: string }>(
          `SELECT id,name FROM users WHERE phone = $1`, [phone],
        )).rows[0];
        if (!customer) {
          if (!input.customerName?.trim()) throw new BadRequestException({ code: 'CUSTOMER_NAME_REQUIRED' });
          customer = (await client.query<{ id: string; name: string }>(
            `INSERT INTO users (phone,name) VALUES ($1,$2)
             ON CONFLICT (phone) DO UPDATE SET phone = EXCLUDED.phone RETURNING id,name`, [phone,input.customerName.trim()],
          )).rows[0];
        }
      }
      return this.add(client, actorId, branch, input, phone ? 'WALK_IN_VERIFIED' : 'WALK_IN_ANON',
        customer?.id ?? null, customer?.name ?? (input.customerName?.trim() || guest), token);
    }, 'queue.changed', 'customerId');
  }

  async join(customerId: string, branchId: string, input: JoinQueueInput) {
    return this.database.transaction(async (client) => {
      const branch = (await client.query<BranchAccess>(`SELECT br.id,br.business_id AS "businessId",b.owner_id AS "ownerId",
        br.time_zone AS "timeZone",to_char(now() AT TIME ZONE br.time_zone,'YYYY-MM-DD') AS today
        FROM branches br JOIN businesses b ON b.id=br.business_id
        WHERE br.id=$1 AND b.status='PUBLISHED' AND br.archived_at IS NULL AND NOT br.online_bookings_paused
          AND ${branchOpen}
        FOR UPDATE OF br`, [branchId])).rows[0];
      if (!branch) throw new ConflictException({ code: 'QUEUE_UNAVAILABLE' });
      const duplicate = await this.requested(client, customerId, branchId, input.requestId);
      if (duplicate) return duplicate;
      await requireOpenDrawer(client, branchId, branch.today);
      const user = (await client.query<{ name: string }>('SELECT name FROM users WHERE id=$1 AND registered_at IS NOT NULL', [customerId])).rows[0];
      if (!user) throw new ForbiddenException();
      await this.automaticShifts.synchronizeLocked(client, branchId);
      await this.requireCustomerQueueBarber(client,branchId,branch.today,input.serviceIds,input.barberId);
      return this.add(client, customerId, branch, input, 'APP', customerId, user.name, null);
    }).then((entry) => {
      this.realtime.publish({ type: 'queue.changed', branchId, customerIds: [customerId] });
      return entry;
    }).catch((error: unknown) => this.conflict(error));
  }

  async arrive(actorId: string, branchId: string, appointmentId: string) {
    const entry = await this.withBranch(actorId, branchId, async (client, branch) => {
      const appointment = await this.lockApprovedAppointment(client,branch,actorId,appointmentId);
      await requireDailyWorkBranch(client,[appointment.barber_id],branchId,branch.today);
      const existing = (await client.query<{ id: string }>('SELECT id FROM salon_queue WHERE appointment_id=$1', [appointmentId])).rows[0];
      if (existing) return this.readEntry(client, existing.id);
      const active = await client.query(`SELECT 1 FROM salon_queue WHERE customer_id=$1 AND service_date=$2
        AND (barber_id=$3 OR appointment_id IS NULL) AND status IN ('WAITING','CALLED','IN_SERVICE') LIMIT 1`,
        [appointment.customer_id, branch.today, appointment.barber_id]);
      if (active.rowCount) throw new ConflictException({ code:'CUSTOMER_ALREADY_IN_QUEUE' });
      const entry = (await client.query<{ id: string }>(
        `INSERT INTO salon_queue (branch_id,barber_id,customer_id,customer_name,appointment_id,service_date,source,created_by,no_show_flagged)
         VALUES ($1,$2,$3,$4,$5,$6,'APPOINTMENT',$7,$8) RETURNING id`,
        [branchId,appointment.barber_id,appointment.customer_id,appointment.name,appointmentId,branch.today,actorId,appointment.no_show_flagged],
      )).rows[0];
      await client.query('UPDATE appointments SET no_show_flagged=false WHERE id=$1',[appointmentId]);
      await client.query(`INSERT INTO salon_queue_services (entry_id,service_id,name,price_lkr,duration_minutes)
        SELECT $1,service_id,service_name,price_lkr,duration_minutes FROM appointment_services WHERE appointment_id=$2`, [entry.id,appointmentId]);
      return this.readEntry(client, entry.id);
    }, 'queue.changed', 'customerId');
    this.realtime.publish({ type: 'appointments.changed', branchId, customerIds: entry.customerId ? [entry.customerId] : undefined });
    return entry;
  }

  async editWalkIn(actorId: string, branchId: string, entryId: string, input: QueueUpdateInput) {
    return this.withBranch(actorId, branchId, async (client, branch) => {
      const entry = await this.lockEntry(client, branch, entryId);
      if (!['WAITING','CALLED','IN_SERVICE'].includes(entry.status) || !entry.source.startsWith('WALK_IN')) {
        throw new ConflictException({ code: 'QUEUE_CHANGE_CLOSED' });
      }
      if (entry.barber_id) await this.authorizeBarber(client, actorId, branch, entry.barber_id);
      const barberId = input.barberId === undefined ? entry.barber_id : input.barberId;
      if (entry.status !== 'WAITING' && !barberId) throw new BadRequestException({ code:'BARBER_REQUIRED' });
      if (barberId) await this.authorizeBarber(client, actorId, branch, barberId);
      await this.checkServiceChoice(client, branchId, input.serviceIds, barberId ?? undefined);
      if (entry.status === 'IN_SERVICE' && barberId && barberId !== entry.barber_id) {
        await claimWorkBranch(client, branch, actorId, barberId);
        await captureBarberWorkday(client,branch,barberId,actorId);
      }
      await client.query(`UPDATE salon_queue SET barber_id=$2,manual_position=NULL,
        started_at=CASE WHEN status='IN_SERVICE' AND barber_id IS DISTINCT FROM $2 THEN now() ELSE started_at END,
        customer_name=COALESCE(NULLIF($3,''),customer_name) WHERE id=$1`, [entryId,barberId,input.customerName?.trim()]);
      const previous = await this.entryServices(client,entryId);
      if (previous.length !== input.serviceIds.length || previous.some((id) => !input.serviceIds.includes(id))) {
        await client.query('DELETE FROM salon_queue_services WHERE entry_id=$1', [entryId]);
        await this.copyServices(client, entryId, input.serviceIds);
      }
      return this.readEntry(client, entryId);
    }, 'queue.changed', 'customerId');
  }

  async assign(actorId: string, branchId: string, entryId: string, barberId: string | null) {
    const entry = await this.withBranch(actorId, branchId, async (client, branch) => {
      const entry = await this.lockEntry(client, branch, entryId);
      if (entry.status !== 'WAITING') throw new ConflictException({ code: 'QUEUE_CHANGE_CLOSED' });
      if (entry.barber_id !== actorId && (entry.barber_id !== null || barberId !== actorId)) {
        await requireBranch(client, actorId, branchId, deskRoles);
      }
      if (barberId) await this.checkServiceChoice(client, branchId, await this.entryServices(client, entryId), barberId);
      if (entry.appointment_id) {
        if (!barberId) throw new BadRequestException({ code: 'BARBER_REQUIRED' });
        await client.query('UPDATE appointments SET barber_id=$2,updated_at=now() WHERE id=$1', [entry.appointment_id,barberId]);
      }
      await client.query('UPDATE salon_queue SET barber_id=$2,manual_position=NULL WHERE id=$1', [entryId,barberId]);
      if (entry.customer_id && barberId !== entry.barber_id) await recordNotifications(client,[entry.customer_id],'queue-reassigned',
        'assign:'+entryId+':'+barberId,{ entryId,branchId,barberId });
      return this.readEntry(client, entryId);
    }, 'queue.changed', 'customerId');
    if (entry.appointmentId) {
      this.realtime.publish({ type: 'appointments.changed', branchId, customerIds: entry.customerId ? [entry.customerId] : undefined });
    }
    return entry;
  }

  async callNext(actorId: string, branchId: string, barberId = actorId, start = false) {
    return this.withBranch(actorId, branchId, async (client, branch) => {
      await this.authorizeBarber(client, actorId, branch, barberId);
      await requireDailyWorkBranch(client, [barberId], branchId, branch.today);
      await this.requireActiveShift(client, branch, barberId);
      const chair = (await client.query<Entry>(`SELECT * FROM salon_queue
        WHERE branch_id=$1 AND service_date=$2 AND barber_id=$3 AND status IN ('CALLED','IN_SERVICE')`, [branchId,branch.today,barberId])).rows[0];
      if (chair && !start) return null;
      if (chair?.status === 'IN_SERVICE') throw new ConflictException({ code:'BARBER_CHAIR_BUSY' });
      let entry = chair ?? (await client.query<Entry>(`SELECT q.* FROM salon_queue q
        WHERE q.branch_id=$1 AND q.service_date=$2 AND (q.barber_id=$3 OR q.barber_id IS NULL)
          AND q.status='WAITING' AND NOT q.no_show_flagged
          AND NOT EXISTS (SELECT 1 FROM salon_queue_services s WHERE s.entry_id=q.id AND NOT EXISTS (
            SELECT 1 FROM barber_services bs JOIN services svc ON svc.id=bs.service_id AND svc.is_active
            WHERE bs.barber_id=$3 AND bs.service_id=s.service_id
          ))
        ORDER BY q.barber_id IS DISTINCT FROM $3,
          CASE WHEN q.barber_id=$3 THEN q.manual_position END NULLS LAST,q.joined_at,q.id LIMIT 1`,
      [branchId,branch.today,barberId])).rows[0];
      if (!entry) return null;
      if (!entry.appointment_id) {
        const reservation = await this.overlappingReservation(client,branch,entry.id,barberId);
        if (reservation) {
          if (chair || !reservation.waitingId) throw new ConflictException({ code:'NEXT_APPOINTMENT_CONFLICT' });
          entry = await this.lockEntry(client,branch,reservation.waitingId);
        }
      }
      const id = entry.id;
      if (start) {
        await this.startEntry(client, branch, actorId, entry, barberId);
      } else {
        await client.query("UPDATE salon_queue SET barber_id=$2,status='CALLED',called_at=now() WHERE id=$1",[id,barberId]);
      }
      if (entry.customer_id) await recordNotifications(client,[entry.customer_id],'queue-called','call:'+id,{ entryId:id,branchId,barberId });
      const following = (await client.query<{ id:string;customer_id:string|null }>(`SELECT id,customer_id FROM salon_queue
        WHERE branch_id=$1 AND service_date=$2 AND barber_id=$3 AND status='WAITING'
        ORDER BY manual_position NULLS LAST,joined_at,id LIMIT 1`,[branchId,branch.today,barberId])).rows[0];
      if (following?.customer_id) await recordNotifications(client,[following.customer_id],'queue-up-next','up-next:'+following.id,
        { entryId:following.id,branchId,barberId });
      return this.readEntry(client, id);
    }, 'queue.changed', 'customerId');
  }

  async reorder(actorId: string, branchId: string, entryIds: string[], barberId = actorId) {
    const result = await this.withBranch(actorId, branchId, async (client, branch) => {
      await this.authorizeBarber(client, actorId, branch, barberId);
      const entries = await client.query<{ id: string; customer_id: string | null }>(`SELECT id, customer_id FROM salon_queue
        WHERE branch_id=$1 AND service_date=$2 AND barber_id=$3 AND status='WAITING'`, [branchId,branch.today,barberId]);
      if (entries.rowCount !== entryIds.length || entries.rows.some(({ id }) => !entryIds.includes(id))) {
        throw new ConflictException({ code: 'QUEUE_CHANGED' });
      }
      await client.query(`UPDATE salon_queue q SET manual_position=p.position
        FROM unnest($1::uuid[]) WITH ORDINALITY AS p(id,position) WHERE q.id=p.id`, [entryIds]);
      const customerIds = [...new Set(entries.rows.flatMap(({ customer_id }) => customer_id ? [customer_id] : []))];
      return { entryIds, customerIds };
    }, 'queue.changed', 'customerIds');
    return { entryIds: result.entryIds };
  }

  async act(actorId: string, branchId: string, entryId: string, action: Action, barberId?: string | null, force = false) {
    const entry = await this.withBranch(actorId, branchId, async (client, branch) => {
      const entry = await this.lockEntry(client, branch, entryId);
      const worker = barberId ?? entry.barber_id;
      if (action === 'seat') {
        if (!worker || (entry.barber_id && worker !== entry.barber_id) || !['WAITING','CALLED'].includes(entry.status)) {
          throw new ConflictException({ code: 'QUEUE_CHANGE_CLOSED' });
        }
        await this.authorizeBarber(client, actorId, branch, worker);
        if (!entry.barber_id) await this.requireActiveShift(client, branch, worker);
        if (!force && !entry.appointment_id && await this.overlappingReservation(client,branch,entryId,worker)) {
          throw new ConflictException({ code:'NEXT_APPOINTMENT_CONFLICT' });
        }
        await this.startEntry(client,branch,actorId,entry,worker);
      } else {
        if (entry.barber_id) await this.authorizeBarber(client, actorId, branch, entry.barber_id);
        if (!['WAITING','CALLED'].includes(entry.status) || (action === 'left' && ['APP','APPOINTMENT'].includes(entry.source))) {
          throw new ConflictException({ code: 'QUEUE_CHANGE_CLOSED' });
        }
        await client.query('UPDATE salon_queue SET status=$2,closed_at=now(),no_show_flagged=false WHERE id=$1',
          [entryId,action === 'no-show' ? 'NO_SHOW' : 'LEFT']);
        if (entry.appointment_id) await client.query("UPDATE appointments SET status='NO_SHOW',updated_at=now() WHERE id=$1", [entry.appointment_id]);
      }
      return this.readEntry(client, entryId);
    }, 'queue.changed', 'customerId');
    if (action === 'no-show' && entry.appointmentId) {
      this.realtime.publish({ type: 'appointments.changed', branchId, customerIds: entry.customerId ? [entry.customerId] : undefined });
    }
    return entry;
  }

  async flag(actorId: string, branchId: string, entryId: string, flagged: boolean) {
    return this.withBranch(actorId, branchId, async (client, branch) => {
      const entry = await this.lockEntry(client, branch, entryId);
      if (entry.barber_id) await this.authorizeBarber(client, actorId, branch, entry.barber_id);
      await this.setQueueFlag(client,entry,flagged);
      return this.readEntry(client, entryId);
    }, 'queue.changed', 'customerId');
  }

  async flagAppointment(actorId:string,branchId:string,appointmentId:string,flagged:boolean) {
    return this.withBranch(actorId,branchId,async (client,branch) => {
      const appointment = await this.lockApprovedAppointment(client,branch,actorId,appointmentId);
      const entry = (await client.query<Entry>('SELECT * FROM salon_queue WHERE appointment_id=$1 FOR UPDATE',[appointmentId])).rows[0];
      if (entry) {
        await this.setQueueFlag(client,entry,flagged);
      } else {
        await client.query('UPDATE appointments SET no_show_flagged=$2,updated_at=now() WHERE id=$1',[appointmentId,flagged]);
      }
      return { id:appointmentId,customerId:appointment.customer_id,noShowFlagged:flagged };
    }, 'appointments.changed', 'customerId');
  }

  async leave(customerId: string, entryId: string) {
    const result = await this.database.transaction(async (client) => {
      const entry = (await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM salon_queue WHERE id=$1 AND customer_id=$2', [entryId,customerId],
      )).rows[0];
      if (!entry) throw new NotFoundException({ code: 'QUEUE_ENTRY_UNAVAILABLE' });
      await client.query('SELECT id FROM branches WHERE id=$1 FOR UPDATE', [entry.branch_id]);
      const left = await client.query(`UPDATE salon_queue SET status='LEFT',closed_at=now()
        WHERE id=$1 AND customer_id=$2 AND status='WAITING' AND source IN ('APP','WALK_IN_VERIFIED')`, [entryId,customerId]);
      if (!left.rowCount) throw new ConflictException({ code: 'QUEUE_CHANGE_CLOSED' });
      return entry;
    });
    this.realtime.publish({ type: 'queue.changed', branchId: result.branch_id, customerIds: [customerId] });
  }

  async complete(actorId: string, branchId: string, entryId: string, input: CompleteVisitInput) {
    let hadAppointment = false;
    let newlyCompleted = false;
    const receipt = await this.withBranch(actorId, branchId, async (client, branch) => {
      const entry = await this.lockEntry(client, branch, entryId);
      if (!entry.barber_id) throw new ConflictException({ code: 'QUEUE_CHANGE_CLOSED' });
      await this.authorizeBarber(client, actorId, branch, entry.barber_id);
      if (entry.status === 'COMPLETED') {
        const receipt = (await client.query('SELECT id,amount_lkr::float AS "amountLkr" FROM salon_visit_payments WHERE queue_entry_id=$1',
          [entryId])).rows[0];
        return { ...receipt, customerId: entry.customer_id };
      }
      if (!['IN_SERVICE','CALLED'].includes(entry.status)) throw new ConflictException({ code: 'QUEUE_CHANGE_CLOSED' });
      if (entry.status === 'CALLED') await claimWorkBranch(client, branch, actorId, entry.barber_id);
      const price = (await client.query<{ total: number }>(
        'SELECT COALESCE(sum(price_lkr),0)::float AS total FROM salon_queue_services WHERE entry_id=$1', [entryId],
      )).rows[0].total;
      const amount = input.amountLkr ?? price;
      const reason = input.adjustmentReason?.trim() || null;
      if (amount !== price && !reason) throw new BadRequestException({ code: 'PRICE_ADJUSTMENT_REASON_REQUIRED' });
      if (amount === 0 && amount !== price) await requireBranch(client, actorId, branchId, ['OWNER','MANAGER']);
      const receipt = (await client.query<{ id: string; staff_id: string | null }>(`INSERT INTO salon_visit_payments
        (queue_entry_id,appointment_id,branch_id,barber_id,customer_id,staff_id,service_date,original_lkr,amount_lkr,tip_lkr,method,
         adjustment_reason,completed_by,commission_type,commission_value)
        SELECT $1,$2,$3,$4,$5,s.id,$6,$7,$8,$9,$10,$11,$12,COALESCE(s.commission_type,'PERCENT'),COALESCE(s.commission_value,0)
        FROM (SELECT 1) payment LEFT JOIN salon_staff s ON s.owner_id=$13 AND s.user_id=$4 AND s.archived_at IS NULL
        RETURNING id,staff_id,amount_lkr::float AS "amountLkr",tip_lkr::float AS "tipLkr",method`,
      [entryId,entry.appointment_id,branchId,entry.barber_id,entry.customer_id,branch.today,price,amount,input.tipLkr ?? 0,
        input.method ?? 'CASH',reason,actorId,branch.ownerId])).rows[0];
      if (receipt.staff_id) await captureWorkday(client, receipt.staff_id, branchId, branch.today, actorId);
      await client.query("UPDATE salon_queue SET status='COMPLETED',closed_at=now() WHERE id=$1", [entryId]);
      if (entry.appointment_id) {
        hadAppointment = true;
        await client.query("UPDATE appointments SET status='COMPLETED',updated_at=now() WHERE id=$1", [entry.appointment_id]);
      }
      newlyCompleted = true;
      if (entry.customer_id) await recordNotifications(client,[entry.customer_id],'visit-completed','visit:'+receipt.id,{ paymentId:receipt.id,branchId });
      return { ...receipt, customerId: entry.customer_id };
    }, 'queue.changed', 'customerId');
    if (newlyCompleted) {
      this.realtime.publish({ type: 'cashier.changed', branchId });
      if (hadAppointment) {
        this.realtime.publish({ type: 'appointments.changed', branchId, customerIds: receipt.customerId ? [receipt.customerId] : undefined });
      }
    }
    return receipt;
  }

  async bulkReassign(actorId:string,branchId:string,barberId=actorId) {
    let movedAppointments = false;
    const result = await this.withBranch(actorId,branchId,async (client,branch) => {
      await this.authorizeBarber(client,actorId,branch,barberId);
      const pending = await client.query<Entry>(`SELECT * FROM salon_queue
       WHERE branch_id=$1 AND service_date=$2 AND barber_id=$3 AND status='WAITING' ORDER BY joined_at,id`,[branchId,branch.today,barberId]);
      const moved: string[] = [];
      const customerIds: string[] = [];
      for (const entry of pending.rows) {
        const candidate = (await client.query<{ barber_id:string }>(`SELECT sh.barber_id FROM salon_shifts sh
          WHERE sh.branch_id=$1 AND sh.service_date=$2 AND sh.barber_id<>$3 AND sh.status='ACTIVE'
            AND NOT EXISTS (SELECT 1 FROM salon_queue_services s WHERE s.entry_id=$4 AND NOT EXISTS (
              SELECT 1 FROM barber_services b WHERE b.barber_id=sh.barber_id AND b.service_id=s.service_id
            ))
            AND NOT EXISTS (SELECT 1 FROM appointments original JOIN appointments other ON other.barber_id=sh.barber_id
              WHERE original.id=$5 AND other.status IN ('APPROVED','COMPLETED') AND other.start_at<original.end_at AND other.end_at>original.start_at
            ) ORDER BY
              (SELECT count(*) FROM salon_queue q WHERE q.branch_id=$1 AND q.service_date=$2 AND q.barber_id=sh.barber_id
                AND q.status NOT IN ('LEFT','NO_SHOW')),sh.barber_id LIMIT 1`,
        [branchId,branch.today,barberId,entry.id,entry.appointment_id])).rows[0];
        if (!candidate) continue;
        await client.query('UPDATE salon_queue SET barber_id=$2,manual_position=NULL WHERE id=$1',[entry.id,candidate.barber_id]);
        if (entry.appointment_id) {
          movedAppointments = true;
          await client.query('UPDATE appointments SET barber_id=$2,updated_at=now() WHERE id=$1',
            [entry.appointment_id,candidate.barber_id]);
        }
        if (entry.customer_id) {
          customerIds.push(entry.customer_id);
          await recordNotifications(client,[entry.customer_id],'queue-reassigned',
            'bulk:'+entry.id+':'+candidate.barber_id,{ branchId,entryId:entry.id,barberId:candidate.barber_id });
        }
        moved.push(entry.id);
      }
      return { moved,remaining:pending.rows.map(({ id }) => id).filter((id) => !moved.includes(id)),customerIds:[...new Set(customerIds)] };
    }, 'queue.changed', 'customerIds');
    if (movedAppointments) {
      this.realtime.publish({ type:'appointments.changed',branchId,customerIds:result.customerIds.length ? result.customerIds : undefined });
    }
    return { moved: result.moved, remaining: result.remaining };
  }

  async confirmFlagged(actorId:string,branchId:string) {
    const result = await this.withBranch(actorId,branchId,async (client,branch) => {
      const desk = await client.query("SELECT 1 FROM role_assignments WHERE user_id=$1 AND business_id=$2 AND (role='OWNER' OR (branch_id=$3 AND role IN ('MANAGER','RECEPTIONIST'))) LIMIT 1",
        [actorId,branch.businessId,branchId]);
      const closed = await client.query<{ appointment_id:string|null; customer_id:string|null }>(`UPDATE salon_queue SET status='NO_SHOW',closed_at=now(),no_show_flagged=false
        WHERE branch_id=$1 AND service_date=$2 AND ($3 OR barber_id=$4) AND no_show_flagged AND status IN ('WAITING','CALLED')
        RETURNING appointment_id,customer_id`,[branchId,branch.today,Boolean(desk.rowCount),actorId]);
      const appointments = closed.rows.flatMap(({ appointment_id }) => appointment_id ? [appointment_id] : []);
      await client.query(`UPDATE appointments SET status='NO_SHOW',no_show_flagged=false,updated_at=now()
        WHERE status='APPROVED' AND id=ANY($1::uuid[])`,[appointments]);
      const unarrived = await client.query<{ customer_id:string }>(`UPDATE appointments a SET status='NO_SHOW',no_show_flagged=false,updated_at=now()
        WHERE a.status='APPROVED' AND a.branch_id=$1 AND (a.start_at AT TIME ZONE $5)::date=$2
          AND ($3 OR a.barber_id=$4) AND a.no_show_flagged
          AND NOT EXISTS (SELECT 1 FROM salon_queue q WHERE q.appointment_id=a.id)
        RETURNING a.customer_id`,[branchId,branch.today,Boolean(desk.rowCount),actorId,branch.timeZone]);
      const customers = [...closed.rows,...unarrived.rows].flatMap(({ customer_id }) => customer_id ? [customer_id] : []);
      return { count:closed.rows.length+unarrived.rows.length,customerIds:[...new Set(customers)],hasAppointments:appointments.length > 0 || unarrived.rows.length > 0 };
    },'queue.changed','customerIds');
    if (result.hasAppointments) {
      this.realtime.publish({ type:'appointments.changed',branchId,customerIds:result.customerIds.length ? result.customerIds : undefined });
    }
    return { count:result.count };
  }

  async requestCancellation(actorId:string,branchId:string,entryId:string) {
    const customer = await this.withBranch(actorId,branchId,async (client,branch) => {
      const entry = await this.lockEntry(client,branch,entryId);
      if (entry.status !== 'WAITING' || !entry.barber_id || !entry.customer_id) throw new ConflictException({ code:'QUEUE_CHANGE_CLOSED' });
      await this.authorizeBarber(client,actorId,branch,entry.barber_id);
      const account = (await client.query<{ phone:string|null; registered_at:Date|null }>(
        'SELECT phone,registered_at FROM users WHERE id=$1',[entry.customer_id],
      )).rows[0];
      const saved = await client.query<{ id:string }>(`INSERT INTO salon_cancellation_requests (entry_id,actor_id) VALUES ($1,$2)
        ON CONFLICT (entry_id) DO NOTHING RETURNING id`,[entryId,actorId]);
      if (account?.registered_at) await recordNotifications(client,[entry.customer_id],'queue-cancel-request','cancel-request:'+entryId,{ entryId,branchId });
      return saved.rowCount && account && !account.registered_at ? account : null;
    });
    if (!customer?.phone || !this.env.sms) return { sentSms:false };
    try {
      await this.sms.send(customer.phone,`Your ${this.env.appName} barber is ending their shift. Please leave the queue or ask the salon to select another barber.`);
      return { sentSms:true };
    } catch {
      await this.database.query('DELETE FROM salon_cancellation_requests WHERE entry_id=$1 AND actor_id=$2',[entryId,actorId]);
      return { sentSms:false };
    }
  }

  async changeCustomerBarber(customerId:string,entryId:string,barberId?:string|null) {
    const result = await this.database.transaction(async (client) => {
      const row = (await client.query<{ branch_id:string }>(
        "SELECT branch_id FROM salon_queue WHERE id=$1 AND customer_id=$2 AND source IN ('APP','WALK_IN_VERIFIED')", [entryId,customerId],
      )).rows[0];
      if (!row) throw new NotFoundException({ code:'QUEUE_ENTRY_UNAVAILABLE' });
      const state = (await client.query<{ today:string }>(`SELECT to_char(now() AT TIME ZONE time_zone,'YYYY-MM-DD') AS today
        FROM branches WHERE id=$1 AND archived_at IS NULL FOR UPDATE`,[row.branch_id])).rows[0];
      if (!state) throw new ConflictException({ code:'QUEUE_CHANGE_CLOSED' });
      await requireOpenDrawer(client,row.branch_id,state.today);
      const entry = (await client.query<Entry>(`SELECT * FROM salon_queue WHERE id=$1 AND service_date=$2 AND status='WAITING' FOR UPDATE`,
        [entryId,state.today])).rows[0];
      if (!entry) throw new ConflictException({ code:'QUEUE_CHANGE_CLOSED' });
      const serviceIds = await this.entryServices(client,entryId);
      await this.checkServiceChoice(client,row.branch_id,serviceIds,barberId ?? undefined);
      await this.requireCustomerQueueBarber(client,row.branch_id,state.today,serviceIds,barberId);
      await client.query('UPDATE salon_queue SET barber_id=$2,manual_position=NULL WHERE id=$1',[entryId,barberId ?? null]);
      return { branchId:row.branch_id,entry:await this.readEntry(client,entryId) };
    });
    this.realtime.publish({ type:'queue.changed',branchId:result.branchId,customerIds:[customerId] });
    return result.entry;
  }

  private async add(client: PoolClient, actorId: string, branch: BranchAccess, input: JoinQueueInput, source: Source,
    customerId: string | null, customerName: string, token: number | null) {
    await this.checkServiceChoice(client, branch.id, input.serviceIds, input.barberId);
    const entry = (await client.query<{ id: string }>(
      `INSERT INTO salon_queue (branch_id,barber_id,customer_id,customer_name,service_date,token_number,source,request_id,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [branch.id,input.barberId ?? null,customerId,customerName,branch.today,token,source,input.requestId,actorId],
    )).rows[0];
    await this.copyServices(client, entry.id, input.serviceIds);
    return this.readEntry(client,entry.id);
  }

  private async requested(client: PoolClient, actorId: string, branchId: string, requestId: string) {
    const row = (await client.query<{ id: string; branch_id: string }>(
      'SELECT id,branch_id FROM salon_queue WHERE created_by=$1 AND request_id=$2', [actorId,requestId],
    )).rows[0];
    if (!row) return undefined;
    if (row.branch_id !== branchId) throw new ConflictException({ code: 'QUEUE_RETRY_CONFLICT' });
    return this.readEntry(client,row.id);
  }

  private async authorizeBarber(client: PoolClient, actorId: string, branch: BranchAccess, barberId: string) {
    if (actorId !== barberId) await requireBranch(client, actorId, branch.id, deskRoles);
    await requireBranch(client, barberId, branch.id, ['BARBER']);
    if (barberId !== actorId) await requireManagerWorkBranch(client, barberId, branch);
  }

  private async checkServiceChoice(client: PoolClient, branchId: string, serviceIds: string[], barberId?: string) {
    const result = await client.query(`SELECT s.id FROM services s WHERE branch_id=$1 AND id=ANY($2::uuid[]) AND is_active
      AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM barber_booking_settings b
        JOIN users u ON u.id=b.barber_id AND u.suspended_at IS NULL
        JOIN barber_services m ON m.barber_id=b.barber_id
        WHERE b.branch_id=$1 AND b.barber_id=$3 AND b.accepts_appointments AND m.service_id=s.id
          AND EXISTS (SELECT 1 FROM role_assignments r WHERE r.branch_id=$1 AND r.user_id=b.barber_id AND r.role='BARBER')))`,
    [branchId,serviceIds,barberId ?? null]);
    if (!serviceIds.length || result.rowCount !== serviceIds.length) throw new BadRequestException({ code: 'SERVICE_UNAVAILABLE' });
    if (!barberId) {
      const eligible = await client.query(`SELECT 1 FROM barber_booking_settings b
        JOIN users u ON u.id=b.barber_id AND u.suspended_at IS NULL
        WHERE b.branch_id=$1 AND b.accepts_appointments
          AND EXISTS (SELECT 1 FROM role_assignments r WHERE r.branch_id=$1 AND r.user_id=b.barber_id AND r.role='BARBER')
          AND NOT EXISTS (SELECT 1 FROM unnest($2::uuid[]) AS wanted(id) WHERE NOT EXISTS (
            SELECT 1 FROM barber_services s WHERE s.barber_id=b.barber_id AND s.service_id=wanted.id
          )) LIMIT 1`, [branchId,serviceIds]);
      if (!eligible.rowCount) throw new ConflictException({ code: 'NO_AVAILABLE_BARBER' });
    }
  }

  private async requireActiveShift(client: PoolClient, branch: BranchAccess, barberId: string) {
    await this.automaticShifts.synchronizeLocked(client, branch.id);
    const result = await client.query(`SELECT 1 FROM salon_shifts
      WHERE barber_id=$1 AND branch_id=$2 AND service_date=$3 AND status='ACTIVE'`, [barberId, branch.id, branch.today]);
    if (!result.rowCount) throw new ConflictException({ code: 'SHIFT_NOT_ACTIVE' });
  }

  private async requireCustomerQueueBarber(client:PoolClient,branchId:string,date:string,serviceIds:string[],barberId?:string|null) {
    const eligible = await client.query(`SELECT 1 FROM barber_booking_settings s
      JOIN salon_shifts sh ON sh.branch_id=s.branch_id AND sh.barber_id=s.barber_id AND sh.service_date=$2 AND sh.status='ACTIVE'
      WHERE s.branch_id=$1 AND ($3::uuid IS NULL OR s.barber_id=$3) AND ${bookableBarber}
        AND NOT EXISTS (SELECT 1 FROM unnest($4::uuid[]) AS wanted(id) WHERE NOT EXISTS (
          SELECT 1 FROM barber_services m WHERE m.barber_id=s.barber_id AND m.service_id=wanted.id
        )) LIMIT 1`, [branchId,date,barberId ?? null,serviceIds]);
    if (!eligible.rowCount) throw new ConflictException({ code:'NO_AVAILABLE_BARBER' });
  }

  private async copyServices(client: PoolClient, entryId: string, serviceIds: string[]) {
    await client.query(`INSERT INTO salon_queue_services (entry_id,service_id,name,price_lkr,duration_minutes)
      SELECT $1,id,name,price_lkr,duration_minutes FROM services WHERE id=ANY($2::uuid[])`, [entryId,serviceIds]);
  }

  private async entryServices(client: PoolClient, entryId: string) {
    return (await client.query<{ service_id: string }>('SELECT service_id FROM salon_queue_services WHERE entry_id=$1', [entryId]))
      .rows.map(({ service_id }) => service_id);
  }

  private async lockEntry(client: PoolClient, branch: BranchAccess, entryId: string) {
    const row = (await client.query<Entry>(
      'SELECT * FROM salon_queue WHERE id=$1 AND branch_id=$2 AND service_date=$3 FOR UPDATE', [entryId,branch.id,branch.today],
    )).rows[0];
    if (!row) throw new NotFoundException({ code: 'QUEUE_ENTRY_UNAVAILABLE' });
    return row;
  }

  private async lockApprovedAppointment(client:PoolClient,branch:BranchAccess,actorId:string,appointmentId:string) {
    const appointment = (await client.query<{ barber_id:string; customer_id:string; name:string; no_show_flagged:boolean }>(
      `SELECT a.barber_id,a.customer_id,u.name,a.no_show_flagged FROM appointments a JOIN users u ON u.id=a.customer_id
       WHERE a.id=$1 AND a.branch_id=$2 AND a.status='APPROVED' AND (a.start_at AT TIME ZONE $3)::date=$4 FOR UPDATE OF a`,
      [appointmentId,branch.id,branch.timeZone,branch.today],
    )).rows[0];
    if (!appointment) throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
    await this.authorizeBarber(client,actorId,branch,appointment.barber_id);
    return appointment;
  }

  private async setQueueFlag(client:PoolClient,entry:Entry,flagged:boolean) {
    if (!['WAITING','CALLED'].includes(entry.status)) throw new ConflictException({ code:'QUEUE_CHANGE_CLOSED' });
    await client.query('UPDATE salon_queue SET no_show_flagged=$2 WHERE id=$1',[entry.id,flagged]);
  }

  private async overlappingReservation(client:PoolClient,branch:BranchAccess,entryId:string,barberId:string) {
    return (await client.query<{ waitingId:string|null }>(`SELECT
      CASE WHEN q.status='WAITING' AND NOT q.no_show_flagged THEN q.id END AS "waitingId"
      FROM appointments a LEFT JOIN salon_queue q ON q.appointment_id=a.id
      WHERE a.branch_id=$1 AND a.barber_id=$2 AND a.status='APPROVED'
        AND (a.start_at AT TIME ZONE $3)::date=$4 AND (q.id IS NULL OR q.status='WAITING')
        AND a.start_at < clock_timestamp() + (SELECT sum(duration_minutes) FROM salon_queue_services WHERE entry_id=$5) * interval '1 minute'
      ORDER BY a.start_at,a.id LIMIT 1`, [branch.id,barberId,branch.timeZone,branch.today,entryId])).rows[0];
  }

  private async startEntry(client:PoolClient,branch:BranchAccess,actorId:string,entry:Entry,barberId:string) {
    await this.checkServiceChoice(client,branch.id,await this.entryServices(client,entry.id),barberId);
    await claimWorkBranch(client,branch,actorId,barberId);
    await captureBarberWorkday(client,branch,barberId,actorId);
    await client.query(`UPDATE salon_queue SET barber_id=$2,status='IN_SERVICE',started_at=now(),no_show_flagged=false WHERE id=$1`,
      [entry.id,barberId]);
  }

  private async readEntry(client: PoolClient, entryId: string) {
    return (await client.query(`SELECT ${entrySelect} FROM salon_queue q WHERE q.id=$1`, [entryId])).rows[0];
  }

  private async withBranch<T>(actorId: string, branchId: string, run: (client: PoolClient, branch: BranchAccess) => Promise<T>,
    event: 'queue.changed' | 'shift.changed' | 'appointments.changed' = 'queue.changed', customerKey?: string, skipActorDailyLock = false) {
    try {
      const result = await this.database.transaction(async (client) => {
        const branch = await requireBranch(client,actorId,branchId,branchStaff,true);
        await requireManagerWorkBranch(client, actorId, branch);
        if (!skipActorDailyLock) await requireDailyWorkBranch(client, [actorId], branchId, branch.today);
        if (event !== 'shift.changed') await requireOpenDrawer(client,branchId,branch.today);
        return run(client,branch);
      });
      const audience = customerKey && result && typeof result === 'object' && customerKey in result
        ? (result as Record<string, unknown>)[customerKey] : undefined;
      const customerIds = Array.isArray(audience)
        ? audience.filter((value):value is string => typeof value === 'string')
        : typeof audience === 'string' ? [audience] : undefined;
      this.realtime.publish({ type:event,branchId,customerIds });
      return result;
    } catch (error) {
      return this.conflict(error);
    }
  }

  private conflict(error: unknown): never {
    if (typeof error === 'object' && error !== null && 'constraint' in error) {
      if (error.constraint === 'salon_queue_active_customer' || error.constraint === 'salon_queue_active_customer_barber') {
        throw new ConflictException({ code:'CUSTOMER_ALREADY_IN_QUEUE' });
      }
      if (error.constraint === 'salon_queue_chair') throw new ConflictException({ code:'BARBER_CHAIR_BUSY' });
    }
    if (typeof error === 'object' && error !== null && 'code' in error &&
      ['23505','23P01','40P01'].includes(String(error.code))) throw new ConflictException({ code: 'QUEUE_CHANGED' });
    throw error;
  }
}
