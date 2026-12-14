import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { Database } from '../../database/database.js';
import { recordNotifications } from '../accounts/notifications.service.js';
import { requireBranch, type BranchAccess } from './branch-access.js';
import { requireOpenDrawer } from './cash-access.js';
import { historyPage } from './customer-history.js';
import { bookableBarber, notEndedForToday } from './customer-barbers.js';
import { branchManuallyClosed, drawerClosed } from './branch-opening.js';
import type { CustomerHistoryQuery } from './customer-history.js';
import { captureBarberWorkday, captureWorkday } from './payroll.service.js';
import type { CompleteVisitInput } from './queue.inputs.js';
import { SalonRealtime } from './realtime.service.js';
import { claimWorkBranch, requireDailyWorkBranch, requireManagerWorkBranch } from './work-branch.js';

const minute = 60_000;
const slotLength = 15 * minute;
const leadTime = 60 * minute;
const changeCutoffMinutes = 15;
interface Connection {
  query<T extends QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<T>>;
}
type Status = 'PENDING' | 'SUGGESTED' | 'APPROVED' | 'CANCELLED' | 'REJECTED' | 'COMPLETED' | 'NO_SHOW';
const assignedWorkStatuses: readonly Status[] = ['APPROVED', 'COMPLETED', 'NO_SHOW'];
const workRoles = ['OWNER', 'MANAGER', 'RECEPTIONIST', 'BARBER'] as const;

export interface BookingChoice {
  serviceIds: string[];
  barberId?: string;
}

interface Window {
  opensAt: Date;
  closesAt: Date;
  now: Date;
}

interface Service {
  id: string;
  name: string;
  priceLkr: number;
  durationMinutes: number;
}

interface Barber {
  id: string;
  hasApp: boolean;
  count: number;
}

interface Appointment {
  id: string;
  branchId: string;
  barberId: string;
  customerId: string;
  requestTarget: 'BARBER' | 'DESK';
  bookingMode: 'SPECIFIC' | 'ANY';
  startAt: Date;
  endAt: Date;
  status: Status;
  originalBarberId: string | null;
}
type ScheduleInterval = Pick<Appointment,'id'|'branchId'|'barberId'|'startAt'|'endAt'> &
  ({ status:Status; customerId:string } | { status:'IN_SERVICE'; customerId:string|null });

const appointmentFields = `id, branch_id AS "branchId", barber_id AS "barberId", customer_id AS "customerId",
  start_at AS "startAt", end_at AS "endAt", booking_mode AS "bookingMode", status, request_target AS "requestTarget",
  original_requested_barber_id AS "originalBarberId"`;
const timingFields = `(a.start_at AT TIME ZONE br.time_zone)::date::text AS date,br.time_zone AS "timeZone",
  a.suggested_from_start_at AS "suggestedFromStartAt",a.shifted_by_minutes AS "shiftedByMinutes",
  CASE WHEN a.status='SUGGESTED' THEN a.start_at END AS "suggestedStartAt",
  CASE WHEN a.status='SUGGESTED' THEN a.barber_id END AS "suggestedBarberId",
  q.id AS "queueEntryId",q.status AS "queueStatus",q.joined_at AS "joinedAt",q.manual_position AS "manualPosition",
  (a.status='APPROVED' AND COALESCE(q.no_show_flagged,a.no_show_flagged)) AS "noShowFlagged",q.started_at AS "startedAt",
  p.completed_at AS "completedAt",p.amount_lkr::float AS "amountLkr",p.original_lkr::float AS "originalLkr"`;
const overlap = (start: number, end: number, item: ScheduleInterval) => start < +item.endAt && end > +item.startAt;

function fit(window: Window, branchId: string, start: number, end: number, intervals: ScheduleInterval[]) {
  if (!Number.isFinite(start) || start < +window.opensAt || end > +window.closesAt) return null;
  const conflicts = intervals.filter((item) => overlap(start, end, item));
  if (conflicts.length === 0) return { shift: null };
  const [next] = conflicts;
  if (conflicts.length !== 1 || next.branchId !== branchId || +next.startAt <= start ||
      end - +next.startAt > slotLength || !['PENDING', 'APPROVED'].includes(next.status)) return null;
  const shiftedEnd = end + (+next.endAt - +next.startAt);
  if (shiftedEnd > +window.closesAt || intervals.some((item) => item.id !== next.id && overlap(end, shiftedEnd, item))) return null;
  return { shift: { id: next.id, startAt: new Date(end), endAt: new Date(shiftedEnd) } };
}

@Injectable()
export class BookingService {
  constructor(private readonly database: Database, private readonly realtime: SalonRealtime) {}

  async slots(branchId: string, choice: BookingChoice, customerId?: string) {
    const published = await this.database.query(
      `SELECT 1 FROM branches br JOIN businesses b ON b.id = br.business_id
       WHERE br.id = $1 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL`, [branchId],
    );
    if (!published.rowCount) throw new NotFoundException({ code: 'SALON_UNAVAILABLE' });
    const services = await this.readServices(this.database, branchId, choice.serviceIds);
    const duration = Math.max(15, services.reduce((sum, service) => sum + service.durationMinutes, 0)) * minute;
    return this.availableSlots(branchId, choice, duration, undefined, true, customerId);
  }

  async rescheduleSlots(userId: string, bookingId: string) {
    const result = await this.database.query<Appointment & { now: Date; queueStatus: string | null }>(
      `SELECT ${appointmentFields.replaceAll(/(^|,\s+)([a-z_]+)/g, '$1a.$2')}, now() AS now, q.status AS "queueStatus"
       FROM appointments a LEFT JOIN salon_queue q ON q.appointment_id = a.id
       WHERE a.id = $1 AND a.customer_id = $2`, [bookingId, userId],
    );
    const booking = result.rows[0];
    if (!booking) throw new NotFoundException({ code: 'BOOKING_UNAVAILABLE' });
    if (['CALLED', 'IN_SERVICE', 'COMPLETED'].includes(booking.queueStatus ?? '')) {
      throw new ConflictException({ code: 'BOOKING_CHANGE_CLOSED' });
    }
    this.checkChangeWindow(booking, +booking.now);
    const choice = {
      serviceIds: await this.bookedServices(this.database, booking.id),
      barberId: booking.bookingMode === 'SPECIFIC' ? booking.originalBarberId ?? booking.barberId : undefined,
    };
    return this.availableSlots(booking.branchId, choice, +booking.endAt - +booking.startAt, booking, true, userId);
  }

  async staffSlots(userId: string, bookingId: string) {
    const booking = (await this.database.query<Appointment>(
      `SELECT ${appointmentFields} FROM appointments WHERE id=$1`, [bookingId],
    )).rows[0];
    if (!booking) throw new NotFoundException({ code:'BOOKING_UNAVAILABLE' });
    if (!await this.canReview(this.database,userId,booking.branchId,booking)) throw new ForbiddenException();
    await requireManagerWorkBranch(this.database,userId,await requireBranch(this.database,userId,booking.branchId,workRoles));
    return this.availableSlots(booking.branchId, { barberId:booking.barberId,serviceIds:await this.bookedServices(this.database,booking.id) },
      +booking.endAt - +booking.startAt,booking,false);
  }

  async branchAvailability(actorId: string, branchId: string, input: BookingChoice) {
    await requireManagerWorkBranch(this.database,actorId,await requireBranch(this.database,actorId,branchId,workRoles));
    const services = await this.readServices(this.database,branchId,input.serviceIds);
    return this.availableSlots(branchId,input,Math.max(15,services.reduce((sum,svc) => sum+svc.durationMinutes,0))*minute,undefined,false);
  }

  private async availableSlots(branchId: string, choice: BookingChoice, duration: number, booking?: Appointment, online = true, customerId?: string) {
    const window = await this.readWindow(this.database, branchId, online);
    if (!window) return [];
    const barbers = await this.readBarbers(this.database, window, branchId, choice, online);
    if (!barbers.length) return [];
    const intervals = await this.readIntervals(this.database, window, barbers.map((barber) => barber.id), booking?.id);
    const customerIntervals = customerId ? (await this.database.query<{ startAt: Date; endAt: Date }>(
      `SELECT start_at AS "startAt", end_at AS "endAt" FROM appointments
       WHERE customer_id = $1 AND status IN ('PENDING','SUGGESTED','APPROVED','COMPLETED')
         AND start_at < $2 AND end_at > $3 AND ($4::uuid IS NULL OR id <> $4)`,
      [customerId, window.closesAt, window.opensAt, booking?.id ?? null],
    )).rows : [];
    const first = +window.opensAt + Math.max(0, Math.ceil((+window.now + (online ? leadTime : 0) - +window.opensAt) / slotLength)) * slotLength;
    const slots: { startAt: Date; tightGap: boolean }[] = [];
    for (let start = first; start + duration <= +window.closesAt; start += slotLength) {
      if (customerIntervals.some((item) => start < +item.endAt && start + duration > +item.startAt)) continue;
      const best = this.pick(window, branchId, start, start + duration, barbers, intervals);
      if (best && (!booking || start !== +booking.startAt)) slots.push({ startAt: new Date(start), tightGap: Boolean(best.fit.shift) });
    }
    return slots;
  }

  async create(userId: string, branchId: string, choice: BookingChoice, requestedStart: string, requestId: string) {
    const result = await this.transaction(async (client) => {
      await this.lockBranch(client, branchId);
      const published = await client.query(
        `SELECT 1 FROM branches br JOIN businesses b ON b.id = br.business_id
         WHERE br.id = $1 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL`, [branchId],
      );
      if (!published.rowCount) throw new NotFoundException({ code: 'SALON_UNAVAILABLE' });
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const duplicate = await client.query<Appointment>(
        `SELECT ${appointmentFields} FROM appointments WHERE customer_id = $1 AND request_id = $2`, [userId, requestId],
      );
      if (duplicate.rows[0]) {
        if (duplicate.rows[0].branchId !== branchId) throw new ConflictException({ code: 'BOOKING_RETRY_CONFLICT' });
        return { id: duplicate.rows[0].id, status: duplicate.rows[0].status };
      }

      const date = await this.branchDate(client, branchId);
      await requireOpenDrawer(client, branchId, date);
      const services = await this.readServices(client, branchId, choice.serviceIds);
      const duration = Math.max(15, services.reduce((sum, service) => sum + service.durationMinutes, 0)) * minute;
      const assignment = await this.assignment(client, branchId, choice, requestedStart, duration);
      await this.checkCustomerTime(client, userId, assignment.startAt, assignment.endAt);
      const result = await client.query<{ id: string; status: Status }>(
        `INSERT INTO appointments (customer_id, branch_id, barber_id, request_id, booking_mode, request_target, start_at, end_at, tight_gap, original_requested_barber_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id, status`,
        [userId, branchId, assignment.barber.id, requestId, choice.barberId ? 'SPECIFIC' : 'ANY', assignment.target,
          assignment.startAt, assignment.endAt, Boolean(assignment.fit.shift), choice.barberId ?? null],
      );
      const booking = result.rows[0];
      for (const service of services) {
        await client.query(
          `INSERT INTO appointment_services (appointment_id, service_id, service_name, price_lkr, duration_minutes)
           VALUES ($1, $2, $3, $4, $5)`, [booking.id, service.id, service.name, service.priceLkr, service.durationMinutes],
        );
      }
      await this.notifyDesk(client,branchId,booking.id,assignment.barber.id,assignment.target,'booking-request');
      return booking;
    });
    this.realtime.publish({ type:'appointments.changed',branchId,customerIds:[userId] });
    return result;
  }

  async list(userId: string) {
    return this.listRows(userId, 200);
  }

  async history(userId: string, query: CustomerHistoryQuery) {
    return historyPage(await this.listRows(userId, query.limit + 1, query.cursor), query.limit);
  }

  private async listRows(userId: string, limit: number, cursor?: string) {
    let before: string | null = null;
    if (cursor) {
      const row = (await this.database.query<{ time: string }>(
        'SELECT start_at::text AS time FROM appointments WHERE id=$1 AND customer_id=$2', [cursor, userId],
      )).rows[0];
      if (!row) throw new BadRequestException({ code: 'INVALID_HISTORY_CURSOR' });
      before = row.time;
    }
    const result = await this.database.query<QueryResultRow & { id: string }>(
      `SELECT a.id, a.status, a.start_at AS "startAt", a.end_at AS "endAt", a.tight_gap AS "tightGap",
         a.branch_id AS "branchId", a.customer_id AS "customerId", a.barber_id AS "barberId", br.name AS "branchName",
         b.name AS "salonName", COALESCE(staff.name,u.name) AS "barberName",
         a.booking_mode AS "bookingMode",a.request_target AS "requestTarget",a.original_requested_barber_id AS "requestedBarberId",
         ${timingFields},
         a.decision_note AS "suggestedNote", a.rejection_reason AS "rejectionReason",
         (a.status IN ('PENDING','SUGGESTED','APPROVED') AND COALESCE(q.status, '') NOT IN ('CALLED','IN_SERVICE','COMPLETED') AND a.start_at > now()
          AND (a.status <> 'APPROVED' OR a.start_at >= now() + $2 * interval '1 minute')) AS "canChange",
         COALESCE(json_agg(json_build_object('id', s.service_id, 'name', s.service_name, 'priceLkr', s.price_lkr,
           'durationMinutes', s.duration_minutes) ORDER BY s.service_name) FILTER (WHERE s.service_id IS NOT NULL), '[]') AS services
       FROM appointments a JOIN branches br ON br.id = a.branch_id JOIN businesses b ON b.id = br.business_id
       JOIN users u ON u.id = a.barber_id LEFT JOIN appointment_services s ON s.appointment_id = a.id
       LEFT JOIN salon_staff staff ON staff.owner_id=b.owner_id AND staff.user_id=u.id AND staff.archived_at IS NULL
       LEFT JOIN salon_queue q ON q.appointment_id=a.id LEFT JOIN salon_visit_payments p ON p.appointment_id=a.id
       WHERE a.customer_id=$1 AND ($4::timestamptz IS NULL OR a.start_at<$4 OR (a.start_at=$4 AND a.id>$5::uuid))
       GROUP BY a.id,br.id,b.id,u.id,staff.id,q.id,p.id ORDER BY a.start_at DESC,a.id LIMIT $3`,
      [userId, changeCutoffMinutes, limit, before, cursor ?? null],
    );
    return result.rows;
  }

  async change(userId: string, bookingId: string, action: 'cancel' | 'reschedule' | 'accept', startAt?: string) {
    const result = await this.transaction(async (client) => {
      const booking = await this.lockAppointment(client, bookingId, userId);
      const now = +(await client.query<{ now: Date }>('SELECT now() AS now')).rows[0].now;
      this.checkChangeWindow(booking, now);
      await requireOpenDrawer(client,booking.branchId,await this.branchDate(client,booking.branchId));
      let updated;
      let queueChanged = false;
      let shiftedCustomerId: string | null = null;
      if (action === 'cancel') {
        queueChanged = await this.finishWaitingAppointment(client,booking,'CANCELLED');
        await this.notifyDesk(client,booking.branchId,booking.id,booking.barberId,booking.requestTarget,'booking-cancelled');
        updated = await this.setStatus(client, booking.id, 'CANCELLED');
      } else if (action === 'accept') {
        if (booking.status !== 'SUGGESTED') throw new ConflictException({ code: 'BOOKING_CHANGE_CLOSED' });
        const approved = await this.approve(client, booking);
        updated = approved.updated;
        shiftedCustomerId = approved.shiftedCustomerId;
        await this.notifyDesk(client,booking.branchId,booking.id,booking.barberId,booking.requestTarget,'booking-approved');
      } else {
        const requested = new Date(startAt ?? '');
        if (+requested === +booking.startAt) throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
        const serviceIds = await this.bookedServices(client, booking.id);
        const choice = { serviceIds, barberId: booking.bookingMode === 'SPECIFIC' ? booking.originalBarberId ?? booking.barberId : undefined };
        const assignment = await this.assignment(client, booking.branchId, choice, startAt ?? '', +booking.endAt - +booking.startAt, booking.id);
        await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [booking.customerId]);
        await this.checkCustomerTime(client, userId, assignment.startAt, assignment.endAt, booking.id);
        queueChanged = await this.finishWaitingAppointment(client,booking,'CANCELLED',true);
        await client.query(
          `UPDATE appointments SET start_at = $2, end_at = $3, status = 'PENDING', barber_id = $4,
             request_target = $5, tight_gap = $6, decision_note=NULL,rejection_reason=NULL,
             suggested_from_start_at=NULL,shifted_by_minutes=0,no_show_flagged=false,updated_at = now() WHERE id = $1`,
          [booking.id, assignment.startAt, assignment.endAt, assignment.barber.id, assignment.target, Boolean(assignment.fit.shift)],
        );
        await this.notifyDesk(client,booking.branchId,booking.id,assignment.barber.id,assignment.target,'booking-request');
        updated = { id: booking.id, status: 'PENDING' };
      }
      return { updated,branchId:booking.branchId,queueChanged,shiftedCustomerId };
    });
    const customerIds = result.shiftedCustomerId ? [...new Set([userId, result.shiftedCustomerId])] : [userId];
    this.realtime.publish({ type:'appointments.changed',branchId:result.branchId,customerIds });
    if (result.queueChanged) this.realtime.publish({ type:'queue.changed',branchId:result.branchId,customerIds:[userId] });
    return result.updated;
  }

  async staffList(userId: string, branchId: string) {
    if (!await this.canReview(this.database, userId, branchId)) throw new ForbiddenException();
    await requireManagerWorkBranch(this.database,userId,await requireBranch(this.database,userId,branchId,workRoles));
    return (await this.database.query(
      `SELECT a.id, a.status, a.start_at AS "startAt", a.end_at AS "endAt", a.request_target AS "requestTarget",
         a.branch_id AS "branchId",a.customer_id AS "customerId",a.barber_id AS "barberId",a.booking_mode AS "bookingMode",
         u.name AS "customerName",u.phone AS "customerPhone",a.tight_gap AS "tightGap",
         a.original_requested_barber_id AS "requestedBarberId", a.decision_note AS "suggestedNote", a.rejection_reason AS "rejectionReason",
         ${timingFields},p.adjustment_reason AS "adjustmentReason",p.completed_by AS "completedById",
         COALESCE((SELECT json_agg(json_build_object('id',s.service_id,'name',s.service_name,'priceLkr',s.price_lkr,
           'durationMinutes',s.duration_minutes) ORDER BY s.service_name) FROM appointment_services s WHERE s.appointment_id=a.id),'[]') AS services
       FROM appointments a JOIN users u ON u.id = a.customer_id JOIN branches br ON br.id = a.branch_id
       LEFT JOIN salon_queue q ON q.appointment_id=a.id LEFT JOIN salon_visit_payments p ON p.appointment_id=a.id
       WHERE a.branch_id = $1
         AND (a.start_at AT TIME ZONE br.time_zone)::date = (now() AT TIME ZONE br.time_zone)::date
         AND (EXISTS (SELECT 1 FROM role_assignments r WHERE r.user_id = $2 AND
           ((r.role = 'OWNER' AND r.business_id = br.business_id) OR
            (r.role IN ('MANAGER','RECEPTIONIST') AND r.branch_id = br.id)))
           OR (a.barber_id=$2 AND (a.request_target='BARBER' OR a.status=ANY($3::text[]))))
       ORDER BY a.start_at, a.id`, [branchId, userId, assignedWorkStatuses],
    )).rows;
  }

  async staffUpdate(userId: string, bookingId: string, input: CompleteVisitInput & {
    action: 'approve' | 'suggest' | 'reject' | 'complete' | 'cancel' | 'no-show'; startAt?: string; barberId?: string; note?: string;
  }) {
    const result = await this.transaction(async (client) => {
      const booking = await this.lockAppointment(client, bookingId);
      if (!await this.canReview(client, userId, booking.branchId, booking)) throw new ForbiddenException();
      const branch = await requireBranch(client,userId,booking.branchId,workRoles);
      await requireManagerWorkBranch(client,userId,branch);
      const context = { branchId:booking.branchId,customerId:booking.customerId };
      if (input.action === 'complete' && booking.status === 'COMPLETED') return { ...context,updated:{ id:booking.id,status:'COMPLETED' } };
      await requireDailyWorkBranch(client,[userId],branch.id,branch.today);
      const date = await this.branchDate(client,booking.branchId,booking.startAt);
      await requireOpenDrawer(client,booking.branchId,date);
      if (input.action === 'complete') {
        if (booking.status !== 'APPROVED' || date !== branch.today) {
          throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
        }
        const { payment, queueChanged } = await this.completeVisit(client,userId,booking,branch,input);
        return { ...context,updated:{ ...await this.setStatus(client,booking.id,'COMPLETED'),payment },queueChanged,cashierChanged:true,shiftedCustomerId:null };
      }
      if (input.action === 'cancel' || input.action === 'no-show') {
        if (booking.status !== 'APPROVED') throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
        if (input.action === 'cancel') await requireBranch(client,userId,booking.branchId,['OWNER','MANAGER','RECEPTIONIST']);
        if (input.action === 'no-show' && (date !== branch.today ||
            (await client.query('SELECT 1 WHERE $1::timestamptz > now()', [booking.startAt])).rowCount)) {
          throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
        }
        const status = input.action === 'cancel' ? 'CANCELLED' : 'NO_SHOW';
        const queueChanged = await this.finishWaitingAppointment(client,booking,status,false,true);
        await recordNotifications(client,[booking.customerId],'booking-cancelled',status+':'+booking.id,{ bookingId,branchId:booking.branchId });
        return { ...context,updated:await this.setStatus(client,booking.id,status),queueChanged,cashierChanged:false,shiftedCustomerId:null };
      }
      if (!['PENDING','SUGGESTED'].includes(booking.status)) throw new ConflictException({ code: 'BOOKING_CHANGE_CLOSED' });
      const notification = { bookingId,branchId:booking.branchId };
      if (input.action === 'reject') {
        await client.query('UPDATE appointments SET rejection_reason=$2 WHERE id=$1',[bookingId,input.note?.trim() || null]);
        await recordNotifications(client,[booking.customerId],'booking-rejected','reject:'+bookingId,notification);
        return { ...context,updated:await this.setStatus(client,booking.id,'REJECTED'),queueChanged:false,cashierChanged:false,shiftedCustomerId:null };
      }
      const barberId = input.barberId ?? booking.barberId;
      if (barberId !== booking.barberId) await requireBranch(client,userId,booking.branchId,['OWNER','MANAGER','RECEPTIONIST']);
      if (input.action === 'approve') {
        if (booking.status !== 'PENDING') throw new ConflictException({ code: 'BOOKING_CHANGE_CLOSED' });
        if (barberId !== booking.barberId) {
          const settings = (await client.query<{ has_app: boolean }>(
            'SELECT has_app FROM barber_booking_settings WHERE branch_id=$1 AND barber_id=$2', [booking.branchId, barberId],
          )).rows[0];
          const nextTarget = booking.bookingMode === 'SPECIFIC' && settings?.has_app ? 'BARBER' : 'DESK';
          await client.query('UPDATE appointments SET barber_id=$2,request_target=$3 WHERE id=$1',[bookingId,barberId,nextTarget]);
        }
        const approved = await this.approve(client, { ...booking,barberId });
        await recordNotifications(client,[booking.customerId],'booking-approved','approve:'+bookingId+':'+(+booking.startAt),notification);
        return { ...context,updated:approved.updated,queueChanged:false,cashierChanged:false,shiftedCustomerId:approved.shiftedCustomerId };
      }
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [booking.customerId]);
      const choice = { serviceIds:await this.bookedServices(client,booking.id),barberId };
      const assignment = await this.assignment(client,booking.branchId,choice,input.startAt ?? '',+booking.endAt - +booking.startAt,booking.id,false);
      await this.checkCustomerTime(client,booking.customerId,assignment.startAt,assignment.endAt,booking.id);
      await client.query(
        `UPDATE appointments SET suggested_from_start_at=COALESCE(suggested_from_start_at,start_at),
           start_at=$2,end_at=$3,status='SUGGESTED',tight_gap=$4,barber_id=$5,request_target=$6,decision_note=$7,shifted_by_minutes=0,updated_at=now()
         WHERE id=$1`,
        [booking.id,assignment.startAt,assignment.endAt,Boolean(assignment.fit.shift),barberId,assignment.target,input.note?.trim() || null],
      );
      await recordNotifications(client,[booking.customerId],'booking-suggested','suggest:'+bookingId+':'+(+assignment.startAt),notification);
      return { ...context,updated:{ id:booking.id,status:'SUGGESTED' },queueChanged:false,cashierChanged:false,shiftedCustomerId:null };
    });
    const customerIds = 'shiftedCustomerId' in result && result.shiftedCustomerId
      ? [...new Set([result.customerId, result.shiftedCustomerId])] : [result.customerId];
    this.realtime.publish({ type:'appointments.changed',branchId:result.branchId,customerIds });
    if ('queueChanged' in result && result.queueChanged) {
      this.realtime.publish({ type:'queue.changed',branchId:result.branchId,customerIds:[result.customerId] });
    }
    if ('cashierChanged' in result && result.cashierChanged) {
      this.realtime.publish({ type:'cashier.changed',branchId:result.branchId });
    }
    return result.updated;
  }

  async editApproved(userId: string, bookingId: string, input: BookingChoice & { startAt?: string }) {
    const edited = await this.transaction(async (client) => {
      const booking = await this.lockAppointment(client,bookingId);
      if (!await this.canReview(client,userId,booking.branchId,booking)) throw new ForbiddenException();
      const branch = await requireBranch(client,userId,booking.branchId,workRoles);
      await requireManagerWorkBranch(client,userId,branch);
      await requireDailyWorkBranch(client,[userId],branch.id,branch.today);
      if (booking.status !== 'APPROVED') throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
      const today = branch.today;
      if (today !== await this.branchDate(client,booking.branchId,booking.startAt)) throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
      await requireOpenDrawer(client,booking.branchId,today);
      const barberId = input.barberId ?? booking.barberId;
      if (barberId !== booking.barberId) await requireBranch(client,userId,booking.branchId,['OWNER','MANAGER','RECEPTIONIST']);
      const services = await this.readServices(client,booking.branchId,input.serviceIds);
      const previous = await this.bookedServices(client,bookingId);
      const different = previous.length !== services.length || previous.some((id) => !input.serviceIds.includes(id));
      const queued = (await client.query<{ id:string;status:string }>('SELECT id,status FROM salon_queue WHERE appointment_id=$1 FOR UPDATE',[bookingId])).rows[0];
      if (queued && !['WAITING','CALLED','IN_SERVICE'].includes(queued.status)) throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
      if (queued && input.startAt) throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
      if (queued && ['CALLED', 'IN_SERVICE'].includes(queued.status) && barberId !== booking.barberId) {
        await requireManagerWorkBranch(client,barberId,branch);
        await claimWorkBranch(client,branch,userId,barberId);
        await captureBarberWorkday(client,branch,barberId,userId);
      }
      const start = input.startAt ? new Date(input.startAt) : booking.startAt;
      const duration = different ? Math.max(15,services.reduce((sum,svc) => sum+svc.durationMinutes,0))*minute : +booking.endAt-+booking.startAt;
      const end = new Date(+start+duration);
      const window = await this.readWindow(client,booking.branchId);
      if (!window || !Number.isFinite(+start) || (input.startAt && +start <= +window.now)) throw new ConflictException({ code:'SLOT_UNAVAILABLE' });
      const eligible = await this.readBarbers(client,window,booking.branchId,{ ...input,barberId });
      if (!eligible.length) throw new ConflictException({ code:'SLOT_UNAVAILABLE' });
      const intervals = await this.readIntervals(client,window,[barberId],booking.id);
      const availability = fit(window,booking.branchId,+start,+end,intervals);
      if (!availability || availability.shift) throw new ConflictException({ code:'SLOT_UNAVAILABLE' });
      await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[booking.customerId]);
      await this.checkCustomerTime(client,booking.customerId,start,end,booking.id);
      await client.query(
        'UPDATE appointments SET barber_id=$2,start_at=$3,end_at=$4,updated_at=now() WHERE id=$1', [bookingId,barberId,start,end],
      );
      if (different) {
        await client.query('DELETE FROM appointment_services WHERE appointment_id=$1',[bookingId]);
        await client.query(`INSERT INTO appointment_services (appointment_id,service_id,service_name,price_lkr,duration_minutes)
          SELECT $1,id,name,price_lkr,duration_minutes FROM services WHERE id=ANY($2::uuid[])`,[bookingId,input.serviceIds]);
      }
      if (queued) {
        await client.query(`UPDATE salon_queue SET started_at=CASE WHEN status='IN_SERVICE' AND barber_id<>$2 THEN now() ELSE started_at END,
          barber_id=$2 WHERE id=$1`,[queued.id,barberId]);
        if (different) {
          await client.query('DELETE FROM salon_queue_services WHERE entry_id=$1',[queued.id]);
          await client.query(`INSERT INTO salon_queue_services (entry_id,service_id,name,price_lkr,duration_minutes)
            SELECT $1,service_id,service_name,price_lkr,duration_minutes FROM appointment_services WHERE appointment_id=$2`,[queued.id,bookingId]);
        }
      }
      if (barberId !== booking.barberId || +start !== +booking.startAt) await recordNotifications(client,[booking.customerId],
        'booking-shifted','edit:'+booking.id+':'+barberId+':'+(+start),{ bookingId,branchId:booking.branchId });
      return { response: { id:booking.id,barberId,startAt:start,endAt:end,branchId:booking.branchId,customerId:booking.customerId }, queueChanged: Boolean(queued) };
    });
    this.realtime.publish({ type:'appointments.changed',branchId:edited.response.branchId,customerIds:[edited.response.customerId] });
    if (edited.queueChanged) {
      this.realtime.publish({ type:'queue.changed',branchId:edited.response.branchId,customerIds:[edited.response.customerId] });
    }
    return edited.response;
  }

  private async finishWaitingAppointment(client:PoolClient,booking:Appointment,status:'CANCELLED'|'NO_SHOW',reschedule=false,allowCalled=false) {
    const entry = (await client.query<{ id:string; status:string }>('SELECT id,status FROM salon_queue WHERE appointment_id=$1 FOR UPDATE',[booking.id])).rows[0];
    if (!entry) return false;
    const blocked = allowCalled ? ['IN_SERVICE', 'COMPLETED'] : ['CALLED', 'IN_SERVICE', 'COMPLETED'];
    if (blocked.includes(entry.status)) throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
    await client.query(`UPDATE salon_queue SET status=$2,closed_at=now(),appointment_id=CASE WHEN $3 THEN NULL ELSE appointment_id END WHERE id=$1`,
      [entry.id,status === 'NO_SHOW' ? 'NO_SHOW' : 'LEFT',reschedule]);
    return true;
  }

  private async completeVisit(client:PoolClient,actorId:string,booking:Appointment,
    branch: BranchAccess,input:CompleteVisitInput) {
    const original = (await client.query<{ total:number }>(
      'SELECT COALESCE(sum(price_lkr),0)::float AS total FROM appointment_services WHERE appointment_id=$1',[booking.id],
    )).rows[0].total;
    const amount = input.amountLkr ?? original;
    const reason = input.adjustmentReason?.trim() || null;
    if (amount !== original && !reason) throw new BadRequestException({ code:'PRICE_ADJUSTMENT_REASON_REQUIRED' });
    if (amount === 0 && amount !== original) await requireBranch(client,actorId,booking.branchId,['OWNER','MANAGER']);
    const queue = (await client.query<{ id:string; status:string }>(
      'SELECT id,status FROM salon_queue WHERE appointment_id=$1 FOR UPDATE',[booking.id],
    )).rows[0];
    if (queue && !['WAITING','CALLED','IN_SERVICE'].includes(queue.status)) throw new ConflictException({ code:'BOOKING_CHANGE_CLOSED' });
    await requireManagerWorkBranch(client,booking.barberId,branch);
    if (queue?.status !== 'IN_SERVICE') await claimWorkBranch(client,branch,actorId,booking.barberId);
    const date = branch.today;
    const payment = (await client.query<{ id:string; staff_id:string|null }>(
      `INSERT INTO salon_visit_payments (queue_entry_id,appointment_id,branch_id,barber_id,customer_id,staff_id,service_date,
        original_lkr,amount_lkr,tip_lkr,method,adjustment_reason,completed_by,commission_type,commission_value)
       SELECT $1,$2,$3,$4,$5,s.id,$6,$7,$8,$9,$10,$11,$12,COALESCE(s.commission_type,'PERCENT'),COALESCE(s.commission_value,0)
       FROM branches br JOIN businesses b ON b.id=br.business_id LEFT JOIN salon_staff s
         ON s.owner_id=b.owner_id AND s.user_id=$4 AND s.archived_at IS NULL WHERE br.id=$3 RETURNING id,staff_id`,
      [queue?.id ?? null,booking.id,booking.branchId,booking.barberId,booking.customerId,date,original,amount,input.tipLkr ?? 0,input.method ?? 'CASH',reason,actorId],
    )).rows[0];
    if (payment.staff_id) await captureWorkday(client,payment.staff_id,booking.branchId,date,actorId);
    if (queue) await client.query("UPDATE salon_queue SET status='COMPLETED',closed_at=now() WHERE id=$1",[queue.id]);
    await recordNotifications(client,[booking.customerId],'visit-completed','visit:'+payment.id,{ paymentId:payment.id,branchId:booking.branchId });
    return { payment: { id:payment.id,amountLkr:amount }, queueChanged: Boolean(queue) };
  }

  private async branchDate(client:PoolClient,branchId:string,timestamp?:Date) {
    return (await client.query<{ date:string }>(`SELECT to_char(COALESCE($2::timestamptz,now()) AT TIME ZONE time_zone,'YYYY-MM-DD') AS date
      FROM branches WHERE id=$1`,[branchId,timestamp ?? null])).rows[0].date;
  }

  private async notifyDesk(client:PoolClient,branchId:string,bookingId:string,barberId:string,target:'BARBER'|'DESK',
    kind:'booking-request'|'booking-approved'|'booking-cancelled') {
    const recipients = target === 'BARBER' ? [barberId] : (await client.query<{ user_id:string }>(
      `SELECT DISTINCT r.user_id FROM role_assignments r JOIN branches br ON br.business_id=r.business_id
       WHERE br.id=$1 AND (r.role='OWNER' OR (r.branch_id=br.id AND r.role IN ('MANAGER','RECEPTIONIST')))`,[branchId],
    )).rows.map(({ user_id }) => user_id);
    const key = (await client.query<{ key:string }>("SELECT txid_current()::text AS key")).rows[0].key;
    await recordNotifications(client,recipients,kind,kind+':'+bookingId+':'+key,{ bookingId,branchId });
  }

  private async approve(client: PoolClient, booking: Appointment) {
    const window = await this.readWindow(client, booking.branchId);
    if (!window || +booking.startAt <= +window.now) throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
    const eligible = await this.readBarbers(client, window, booking.branchId, {
      barberId: booking.barberId, serviceIds: await this.bookedServices(client, booking.id),
    });
    if (!eligible.length) throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
    const intervals = await this.readIntervals(client, window, [booking.barberId], booking.id);
    const result = fit(window, booking.branchId, +booking.startAt, +booking.endAt, intervals);
    if (!result) throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
    const shifted = result.shift ? intervals.find((appointment) => appointment.id === result.shift?.id) : undefined;
    if (result.shift) {
      if (!shifted || shifted.status === 'IN_SERVICE' || shifted.customerId === booking.customerId) {
        throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
      }
      const shiftedQueue = (await client.query<{ status: string }>(
        'SELECT status FROM salon_queue WHERE appointment_id=$1 FOR UPDATE', [shifted.id],
      )).rows[0];
      if (shiftedQueue && ['CALLED', 'IN_SERVICE', 'COMPLETED'].includes(shiftedQueue.status)) {
        throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
      }
    }
    const customerIdsToLock = [...new Set([booking.customerId, ...(shifted?.customerId ? [shifted.customerId] : [])])];
    await client.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [customerIdsToLock]);
    await this.checkCustomerTime(client, booking.customerId, booking.startAt, booking.endAt, booking.id);
    let shiftedInfo: { bookingId: string; customerName: string; startAt: Date; shiftMinutes: number } | undefined;
    let shiftedCustomerId: string | null = null;
    if (result.shift && shifted && shifted.status !== 'IN_SERVICE') {
      await this.checkCustomerTime(client, shifted.customerId, result.shift.startAt, result.shift.endAt, shifted.id);
      const shiftMinutes = Math.ceil((+result.shift.startAt - +shifted.startAt) / minute);
      await client.query(`UPDATE appointments SET start_at=$2,end_at=$3,
        shifted_by_minutes=shifted_by_minutes+ceil(extract(epoch FROM ($2::timestamptz-start_at))/60)::int,
        updated_at=now() WHERE id=$1`,
        [result.shift.id, result.shift.startAt, result.shift.endAt]);
      await recordNotifications(client,[shifted.customerId],'booking-shifted','shift:'+shifted.id+':'+(+result.shift.startAt),
        { bookingId:shifted.id,branchId:shifted.branchId });
      const shiftedCustomer = (await client.query<{ name: string }>('SELECT name FROM users WHERE id=$1', [shifted.customerId])).rows[0];
      shiftedCustomerId = shifted.customerId;
      shiftedInfo = { bookingId: shifted.id, customerName: shiftedCustomer?.name ?? '', startAt: result.shift.startAt, shiftMinutes };
    }
    const status = await this.setStatus(client, booking.id, 'APPROVED');
    return { updated: shiftedInfo ? { ...status, shifted: shiftedInfo } : status, shiftedCustomerId };
  }

  private async assignment(client: PoolClient, branchId: string, choice: BookingChoice, start: string, duration: number,
    ignoreId?: string, enforceLead = true) {
    const window = await this.readWindow(client, branchId, enforceLead);
    const startAt = new Date(start);
    const endAt = new Date(+startAt + duration);
    if (!window || +startAt < +window.now + (enforceLead ? leadTime : 0) || (+startAt - +window.opensAt) % slotLength !== 0) {
      throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
    }
    const barbers = await this.readBarbers(client, window, branchId, choice, true);
    const intervals = await this.readIntervals(client, window, barbers.map((barber) => barber.id), ignoreId);
    const best = this.pick(window, branchId, +startAt, +endAt, barbers, intervals);
    if (!best) throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
    return { ...best, startAt, endAt, target: choice.barberId && best.barber.hasApp ? 'BARBER' as const : 'DESK' as const };
  }

  private pick(window: Window, branchId: string, start: number, end: number, barbers: Barber[], intervals: ScheduleInterval[]) {
    let tightMatch: { barber: Barber; fit: NonNullable<ReturnType<typeof fit>> } | null = null;
    for (const barber of barbers) {
      const result = fit(window, branchId, start, end, intervals.filter((item) => item.barberId === barber.id));
      if (result) {
        if (!result.shift) return { barber, fit: result };
        tightMatch ??= { barber, fit: result };
      }
    }
    return tightMatch;
  }

  private async readWindow(client: Connection, branchId: string, online = false) {
    const result = await client.query<Window>(
      `SELECT ((now() AT TIME ZONE br.time_zone)::date + h.opens_at) AT TIME ZONE br.time_zone AS "opensAt",
         ((now() AT TIME ZONE br.time_zone)::date + h.closes_at) AT TIME ZONE br.time_zone AS "closesAt", now() AS now
       FROM branches br JOIN businesses b ON b.id = br.business_id JOIN branch_hours h ON h.branch_id = br.id
       WHERE br.id = $1 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL
         AND h.day_of_week = extract(dow from now() AT TIME ZONE br.time_zone)
         AND NOT ${branchManuallyClosed}
         AND (NOT $2 OR (NOT br.online_bookings_paused AND NOT (${drawerClosed})))`, [branchId, online],
    );
    return result.rows[0];
  }

  private async readServices(client: Connection, branchId: string, ids: string[]) {
    const result = await client.query<Service>(
      `SELECT id, name, price_lkr AS "priceLkr", duration_minutes AS "durationMinutes"
       FROM services WHERE branch_id = $1 AND id = ANY($2::uuid[]) AND is_active`, [branchId, ids],
    );
    if (!ids.length || result.rowCount !== ids.length) throw new BadRequestException({ code: 'SERVICE_UNAVAILABLE' });
    return result.rows;
  }

  private async readBarbers(client: Connection, window: Window, branchId: string, choice: BookingChoice, online = false) {
    const result = await client.query<Barber>(
      `SELECT s.barber_id AS id, s.has_app AS "hasApp", (
         SELECT count(*)::int FROM appointments a WHERE a.barber_id = s.barber_id
           AND a.start_at >= $4 AND a.start_at < $5 AND a.status NOT IN ('CANCELLED','REJECTED','NO_SHOW')
       ) AS count
       FROM barber_booking_settings s JOIN branches br ON br.id=s.branch_id
       WHERE s.branch_id = $1 AND ${bookableBarber} AND ($2::uuid IS NULL OR s.barber_id = $2)
         AND (NOT $6 OR ${notEndedForToday})
         AND NOT EXISTS (SELECT 1 FROM unnest($3::uuid[]) as wanted(id) WHERE NOT EXISTS (
           SELECT 1 FROM barber_services m WHERE m.barber_id = s.barber_id AND m.service_id = wanted.id
         ))
       ORDER BY count, s.barber_id`,
      [branchId, choice.barberId ?? null, choice.serviceIds, window.opensAt, window.closesAt, online],
    );
    return result.rows;
  }

  private async readIntervals(client: Connection, window: Window, barberIds: string[], ignoreId?: string) {
    return (await client.query<ScheduleInterval>(
      `SELECT id,branch_id AS "branchId",barber_id AS "barberId",start_at AS "startAt",end_at AS "endAt",status,customer_id AS "customerId"
       FROM appointments WHERE barber_id = ANY($1::uuid[])
       AND status IN ('PENDING','SUGGESTED','APPROVED','COMPLETED') AND start_at < $2 AND end_at > $3
       AND ($4::uuid IS NULL OR id <> $4)
       UNION ALL SELECT q.id,q.branch_id,q.barber_id,q.started_at,GREATEST(now(),q.started_at + duration.minutes * interval '1 minute'),
         'IN_SERVICE',q.customer_id
       FROM salon_queue q JOIN branches br ON br.id=q.branch_id
       CROSS JOIN LATERAL (SELECT sum(duration_minutes) AS minutes FROM salon_queue_services WHERE entry_id=q.id) duration
       WHERE q.status='IN_SERVICE' AND q.appointment_id IS NULL AND q.barber_id=ANY($1::uuid[]) AND q.started_at < $2
         AND q.service_date=(now() AT TIME ZONE br.time_zone)::date`,
    [barberIds, window.closesAt, window.opensAt, ignoreId ?? null],
    )).rows;
  }

  private async checkCustomerTime(client: PoolClient, userId: string, start: Date, end: Date, ignoreId?: string) {
    const result = await client.query(
      `SELECT 1 FROM appointments WHERE customer_id = $1 AND start_at < $3 AND end_at > $2
       AND status IN ('PENDING','SUGGESTED','APPROVED','COMPLETED') AND ($4::uuid IS NULL OR id <> $4) LIMIT 1`,
      [userId, start, end, ignoreId ?? null],
    );
    if (result.rowCount) throw new ConflictException({ code: 'CUSTOMER_TIME_CONFLICT' });
  }

  private async lockBranch(client: PoolClient, branchId: string) {
    const result = await client.query('SELECT id FROM branches WHERE id = $1 FOR UPDATE', [branchId]);
    if (!result.rowCount) throw new NotFoundException({ code: 'SALON_UNAVAILABLE' });
  }

  private async lockAppointment(client: PoolClient, id: string, userId?: string) {
    const first = await client.query<{ branch_id: string }>(
      'SELECT branch_id FROM appointments WHERE id = $1 AND ($2::uuid IS NULL OR customer_id = $2)', [id, userId ?? null],
    );
    if (!first.rows[0]) throw new NotFoundException({ code: 'BOOKING_UNAVAILABLE' });
    await this.lockBranch(client, first.rows[0].branch_id);
    const result = await client.query<Appointment>(
      `SELECT ${appointmentFields} FROM appointments WHERE id = $1 AND ($2::uuid IS NULL OR customer_id = $2) FOR UPDATE`,
      [id, userId ?? null],
    );
    if (!result.rows[0]) throw new NotFoundException({ code: 'BOOKING_UNAVAILABLE' });
    return result.rows[0];
  }

  private async bookedServices(client: Connection, bookingId: string) {
    return (await client.query<{ service_id: string }>(
      'SELECT service_id FROM appointment_services WHERE appointment_id = $1', [bookingId],
    )).rows.map(({ service_id }) => service_id);
  }

  private checkChangeWindow(booking: Appointment, now: number) {
    const cutoff = booking.status === 'APPROVED' ? changeCutoffMinutes * minute : 0;
    if (!['PENDING', 'SUGGESTED', 'APPROVED'].includes(booking.status) || +booking.startAt <= now || +booking.startAt < now + cutoff) {
      throw new ConflictException({ code: 'BOOKING_CHANGE_CLOSED' });
    }
  }

  private async canReview(client: Connection, userId: string, branchId: string, booking?: Appointment) {
    const barberAllowed = !booking || (booking.barberId === userId &&
      (booking.requestTarget === 'BARBER' || assignedWorkStatuses.includes(booking.status)));
    const result = await client.query(
      `SELECT 1 FROM role_assignments r JOIN branches br ON br.id = $2 WHERE r.user_id = $1 AND (
         (r.role = 'OWNER' AND r.business_id = br.business_id)
         OR (r.branch_id = br.id AND (r.role IN ('MANAGER','RECEPTIONIST') OR (r.role = 'BARBER' AND $3)))
       ) LIMIT 1`, [userId, branchId, barberAllowed],
    );
    return Boolean(result.rowCount);
  }

  private async setStatus(client: PoolClient, id: string, status: Status) {
    await client.query('UPDATE appointments SET status=$2,updated_at=now(),tight_gap=false,no_show_flagged=false WHERE id=$1', [id, status]);
    return { id, status };
  }

  private async transaction<T>(run: (client: PoolClient) => Promise<T>) {
    try {
      return await this.database.transaction(run);
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'constraint' in error && error.constraint === 'salon_queue_chair') {
        throw new ConflictException({ code: 'BARBER_CHAIR_BUSY' });
      }
      if (typeof error === 'object' && error !== null && 'code' in error && ['23P01', '40P01', '23505'].includes(String(error.code))) {
        throw new ConflictException({ code: 'SLOT_UNAVAILABLE' });
      }
      throw error;
    }
  }
}
