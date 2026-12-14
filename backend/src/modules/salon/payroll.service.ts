import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { Database } from '../../database/database.js';
import { requireBranch } from './branch-access.js';
import type { BranchAccess } from './branch-access.js';
import { requireOpenDrawer } from './cash-access.js';
import { financialActor, validateRange } from './cashier.service.js';
import type { FinancialActor } from './cashier.service.js';
import type { AdvanceInput, RangeInput, SettlementInput } from './finance.inputs.js';
import { SalonRealtime } from './realtime.service.js';
import { requireDailyWorkBranch, requireManagerWorkBranch } from './work-branch.js';

type Rule = 'PERCENT' | 'FIXED' | 'DAILY' | 'PER_SERVICE_PERCENT';
type Tier = { min:number; max:number|null; rate:number };
type Amounts = { incomeLkr:number; baseLkr:number; bonusLkr:number; bonusRate:number; completed:number };
interface Query {
  query<T extends QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<T>>;
}
interface Member {
  id: string;
  owner_id: string;
  user_id: string;
  name: string;
  commission_type: Rule;
  commission_value: number;
  bonus_enabled: boolean;
}
interface Advance {
  id: string;
  date: string;
  branchId: string;
  outstanding: number;
  deductions: { date:string; branchId:string; amountLkr:number }[];
}
interface DayActivity {
  date: string;
  branchId: string;
  branchName: string;
  bookingCount: number;
  pending: number;
}
interface Workday extends Amounts, DayActivity {
  paidLkr: number;
  advanceAppliedLkr: number;
  advanceGivenLkr: number;
  outstandingAdvancesLkr: number;
  dueLkr: number;
  balanceLkr: number;
  workSeconds: number | null;
  workDurationIncomplete: boolean;
  rule: { type:Rule; value:number };
  paidOff: boolean;
}
const cents = (value:number) => Math.round(value * 100);
const money = (value:number) => cents(value) / 100;

function allocateAdvances(advances:Advance[],day:Workday) {
  let due = cents(day.dueLkr);
  const allocations: { advanceId:string; date:string; amountLkr:number }[] = [];
  for (const advance of advances) {
    if (!due || advance.date > day.date) break;
    const applied = Math.min(cents(advance.outstanding),due);
    if (!applied) continue;
    allocations.push({ advanceId:advance.id,date:advance.date,amountLkr:applied/100 });
    advance.outstanding = (cents(advance.outstanding)-applied)/100;
    due -= applied;
  }
  return { cashDueLkr:due/100,allocations };
}

export async function captureWorkday(client: PoolClient, staffId: string, branchId: string, date: string, actorId: string) {
  await client.query(`INSERT INTO salon_workdays (staff_id,branch_id,service_date,recorded_by,commission_type,commission_value,bonus_enabled,bonus_tiers)
    SELECT s.id,$2,$3,$4,s.commission_type,s.commission_value,s.bonus_enabled,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('min',t.minimum,'max',t.maximum,'rate',t.rate) ORDER BY t.minimum)
        FROM owner_bonus_tiers t WHERE t.owner_id=s.owner_id),'[]'::jsonb)
    FROM salon_staff s WHERE s.id=$1 ON CONFLICT DO NOTHING`, [staffId,branchId,date,actorId]);
}

export async function captureBarberWorkday(client: PoolClient, branch: BranchAccess, barberId: string, actorId: string) {
  const staff = (await client.query<{ id: string }>(`SELECT id FROM salon_staff
    WHERE user_id=$1 AND owner_id=$2 AND archived_at IS NULL`, [barberId, branch.ownerId])).rows[0];
  if (staff) await captureWorkday(client,staff.id,branch.id,branch.today,actorId);
}

@Injectable()
export class PayrollService {
  constructor(private readonly database: Database, private readonly realtime: SalonRealtime) {}

  async history(actorId:string, staffId:string, range:RangeInput, branchId?:string) {
    validateRange(range);
    const member = await this.member(this.database,staffId);
    const delegated = actorId !== member.owner_id && actorId !== member.user_id;
    if (delegated) {
      if (!branchId) throw new ForbiddenException();
      const branch = await requireBranch(this.database,actorId,branchId,['MANAGER']);
      if (branch.ownerId !== member.owner_id) throw new ForbiddenException();
    }
    const advances = await this.advances(this.database,staffId,delegated ? branchId : undefined);
    const advanceStart = advances.find((advance) => advance.outstanding > 0)?.date;
    const from = advanceStart && advanceStart < range.from ? advanceStart : range.from;
    const dates = await this.activity(this.database,member,{ from,to:range.to },delegated ? branchId : undefined);
    const remaining = advances.map((advance) => ({ ...advance }));
    const days = [];
    for (const entry of dates) {
      const day = await this.day(this.database,member,entry.branchId,entry.date,entry);
      const { cashDueLkr,allocations } = allocateAdvances(remaining,day);
      if (entry.date < range.from || (branchId && entry.branchId !== branchId)) continue;
      const projectedEarlier = allocations.reduce((sum,item) => sum + (item.date < day.date ? item.amountLkr : 0),0);
      const appliedEarlier = advances.filter((advance) => advance.date < day.date).flatMap((advance) => advance.deductions)
        .reduce((sum,item) => sum + (item.date === day.date && item.branchId === day.branchId ? item.amountLkr : 0),0);
      const earlierAdvanceLkr = money(projectedEarlier+appliedEarlier);
      days.push({ ...day,cashDueLkr,earlierAdvanceLkr,proposedAdvanceAllocations:allocations,
        carriedAdvanceLkr:money(remaining.reduce((sum,advance) => sum + (advance.date <= day.date ? advance.outstanding : 0),0)),
        alreadyPaidLkr:money(day.paidLkr-day.advanceAppliedLkr+day.advanceGivenLkr+earlierAdvanceLkr),
        canSettle:day.dueLkr > 0 && day.pending === 0 });
    }
    const payments = await this.database.query(`SELECT p.id,p.kind,p.service_date::text AS date,p.paid_on::text AS "paidOn",
      p.branch_id AS "branchId",br.name AS "branchName",p.cash_lkr::float AS "amountLkr",p.snapshot,p.voided_at AS "voidedAt",
      json_build_object('id',p.actor_id,'name',p.actor_name,'role',p.actor_role,'at',p.created_at) AS "paidBy",
      CASE WHEN p.voided_at IS NOT NULL THEN json_build_object('id',v.id,'name',v.name,'at',p.voided_at) END AS "voidedBy",
      COALESCE((SELECT json_agg(json_build_object('advanceId',a.advance_id,'amountLkr',a.amount_lkr))
        FROM salon_advance_allocations a WHERE a.settlement_id=p.id),'[]') AS "advanceAllocations"
      FROM salon_payouts p JOIN branches br ON br.id=p.branch_id LEFT JOIN users v ON v.id=p.voided_by
      WHERE p.staff_id=$1 AND (p.service_date BETWEEN $2 AND $3 OR p.paid_on BETWEEN $2 AND $3)
        AND ($4::uuid IS NULL OR p.branch_id=$4) ORDER BY p.paid_on DESC,p.created_at DESC,p.id`,
    [staffId,range.from,range.to,branchId ?? null]);
    const advanceHistory = advances.filter((advance) => !branchId || branchId === advance.branchId)
      .map((advance) => delegated
        ? { ...advance,deductions:advance.deductions.filter((deduction) => deduction.branchId === branchId) }
        : advance);
    return { staffId, name:member.name, days, payments:payments.rows, advances:advanceHistory,
      outstandingAdvancesLkr:money(advanceHistory.reduce((sum,row) => sum + row.outstanding,0)) };
  }

  async attend(actorId:string,branchId:string,staffId:string) {
    return this.change(branchId,async (client) => {
      const branch = await requireBranch(client,actorId,branchId,['OWNER','MANAGER','BARBER','RECEPTIONIST'],true);
      await requireManagerWorkBranch(client,actorId,branch);
      const member = await this.member(client,staffId,true);
      if (member.user_id !== actorId) await requireBranch(client,actorId,branchId,['OWNER','MANAGER']);
      else await requireDailyWorkBranch(client,[actorId],branchId,branch.today);
      await this.checkAssignment(client,member,branch);
      await requireManagerWorkBranch(client,member.user_id,branch);
      await requireDailyWorkBranch(client,[member.user_id],branchId,branch.today);
      await requireOpenDrawer(client,branchId,branch.today);
      await captureWorkday(client,staffId,branchId,branch.today,actorId);
      return this.day(client,member,branchId,branch.today);
    });
  }

  async advance(actorId:string,branchId:string,staffId:string,input:AdvanceInput) {
    return this.change(branchId,async (client) => {
      const branch = await requireBranch(client,actorId,branchId,['OWNER','MANAGER'],true);
      const member = await this.member(client,staffId,true);
      await this.checkAssignment(client,member,branch);
      const duplicate = await this.previous(client,actorId,staffId,branchId,input.requestId);
      if (duplicate.length) {
        if (duplicate.length !== 1 || duplicate[0].voidedAt !== null || duplicate[0].kind !== 'ADVANCE' || duplicate[0].cashLkr !== input.amountLkr) {
          throw new ConflictException({ code:'PAYOUT_RETRY_CONFLICT' });
        }
        return { id: duplicate[0].id, date: duplicate[0].date, kind: duplicate[0].kind, cashLkr: duplicate[0].cashLkr };
      }
      await requireOpenDrawer(client,branchId,branch.today);
      const actor = await financialActor(client,actorId,branch);
      return this.addPayment(client,member,branch,actor,branch.today,'ADVANCE',input.amountLkr,input.requestId);
    });
  }

  async previewSettlement(actorId:string,branchId:string,staffId:string,dates:string[]) {
    return this.database.transaction(async (client) => {
      const { branch,member } = await this.settlementScope(client,actorId,branchId,staffId,dates);
      await requireOpenDrawer(client,branchId,branch.today);
      const actor = await financialActor(client,actorId,branch);
      const plan = await this.planSettlement(client,member,branch,actor,dates);
      return { days:plan.map(({ day,cash,allocations }) => ({
        date:day.date,cashLkr:cash/100,advanceLkr:money(allocations.reduce((sum,row) => sum + row.amountLkr,0)),
      })) };
    });
  }

  async settle(actorId:string,branchId:string,staffId:string,input:SettlementInput) {
    if (input.partialLkr !== undefined && input.dates.length !== 1) throw new BadRequestException({ code:'INVALID_PARTIAL_PAYOUT' });
    return this.change(branchId,async (client) => {
      const { branch,member } = await this.settlementScope(client,actorId,branchId,staffId,input.dates);
      const duplicate = await this.previous(client,actorId,staffId,branchId,input.requestId);
      if (duplicate.length) {
        if (duplicate.some((row) => row.voidedAt !== null || row.kind === 'ADVANCE' || !input.dates.includes(row.date))) {
          throw new ConflictException({ code:'PAYOUT_RETRY_CONFLICT' });
        }
        return {
          payments: duplicate.map(({ id, date, kind, cashLkr }) => ({ id, date, kind, cashLkr })),
          cashLkr: money(duplicate.reduce((sum,row) => sum + row.cashLkr,0)),
        };
      }
      await requireOpenDrawer(client,branchId,branch.today);
      const actor = await financialActor(client,actorId,branch);
      const plan = await this.planSettlement(client,member,branch,actor,input.dates,input.partialLkr);
      const totalCash = plan.reduce((sum,{ cash }) => sum + cash,0);
      if (input.expectedCashLkr !== undefined && cents(input.expectedCashLkr) !== totalCash) {
        throw new ConflictException({ code:'PAYOUT_AMOUNT_CHANGED' });
      }
      const payments = [];
      for (const { day,cash,due,allocations } of plan) {
        const payment = await this.addPayment(client,member,branch,actor,day.date,cash < due ? 'PARTIAL' : 'DAILY',cash/100,input.requestId,{
          incomeLkr:day.incomeLkr,baseLkr:day.baseLkr,bonusLkr:day.bonusLkr,bonusRate:day.bonusRate,completed:day.completed,
        });
        for (const allocation of allocations) {
          await client.query('INSERT INTO salon_advance_allocations (settlement_id,advance_id,amount_lkr) VALUES ($1,$2,$3)',
            [payment.id,allocation.advanceId,allocation.amountLkr]);
        }
        payments.push({ ...payment,advanceAllocations:allocations.map(({ advanceId,amountLkr }) => ({ id:advanceId,amount:amountLkr })) });
      }
      return { payments,cashLkr:totalCash/100 };
    });
  }

  private async settlementScope(client:PoolClient,actorId:string,branchId:string,staffId:string,dates:string[]) {
    const branch = await requireBranch(client,actorId,branchId,['OWNER','MANAGER'],true);
    const member = await this.member(client,staffId,true);
    if (member.owner_id !== branch.ownerId) throw new NotFoundException({ code:'STAFF_UNAVAILABLE' });
    if (dates.some((date) => date > branch.today)) throw new BadRequestException({ code:'INVALID_PAYROLL_DATE' });
    return { branch,member };
  }

  private async planSettlement(client:PoolClient,member:Member,branch:BranchAccess,actor:FinancialActor,dates:string[],
    partialLkr?:number) {
    const advances = await this.advances(client,member.id,actor.role === 'MANAGER' ? branch.id : undefined);
    const plan = [];
    for (const date of [...dates].sort()) {
      const day = await this.day(client,member,branch.id,date);
      if (!day.dueLkr) continue;
      if (day.pending) throw new ConflictException({ code:'PAYROLL_PENDING_BOOKINGS' });
      const { cashDueLkr,allocations } = allocateAdvances(advances,day);
      const due = cents(cashDueLkr);
      const cash = partialLkr === undefined ? due : cents(partialLkr);
      if (cash > due) throw new ConflictException({ code:'PAYOUT_AMOUNT_CHANGED' });
      if (cash || allocations.length) plan.push({ day,cash,due,allocations });
    }
    return plan;
  }

  async void(actorId:string,branchId:string,paymentId:string) {
    return this.change(branchId,async (client) => {
      await requireBranch(client,actorId,branchId,['OWNER'],true);
      const payment = (await client.query<{ paid_on:string; kind:string; staff_id:string }>(
        'SELECT staff_id,kind,paid_on::text FROM salon_payouts WHERE id=$1 AND branch_id=$2 AND voided_at IS NULL', [paymentId,branchId],
      )).rows[0];
      if (!payment) throw new NotFoundException({ code:'PAYOUT_UNAVAILABLE' });
      await this.member(client,payment.staff_id,true);
      await requireOpenDrawer(client,branchId,payment.paid_on);
      if (payment.kind === 'ADVANCE') {
        const allocated = await client.query(`SELECT 1 FROM salon_advance_allocations a JOIN salon_payouts p ON p.id=a.settlement_id
          WHERE a.advance_id=$1 AND p.voided_at IS NULL LIMIT 1`,[paymentId]);
        if (allocated.rowCount) throw new ConflictException({ code:'ADVANCE_ALREADY_ALLOCATED' });
      }
      await client.query('UPDATE salon_payouts SET voided_at=now(),voided_by=$2 WHERE id=$1',[paymentId,actorId]);
    });
  }

  private async activity(client:Query,member:Member,range:RangeInput,branchId?:string) {
    return (await client.query<DayActivity>(`WITH scoped_branches AS (
        SELECT br.id,br.time_zone FROM branches br JOIN businesses b ON b.id=br.business_id
        WHERE b.owner_id=$5 AND ($4::uuid IS NULL OR br.id=$4)
      ), visits AS (
        SELECT a.branch_id,(a.start_at AT TIME ZONE br.time_zone)::date AS service_date,
          a.status IN ('PENDING','SUGGESTED','APPROVED') AS pending
        FROM scoped_branches br JOIN appointments a ON a.branch_id=br.id
        LEFT JOIN salon_visit_payments p ON p.appointment_id=a.id
        WHERE (a.barber_id=$6 OR p.staff_id=$1) AND a.status NOT IN ('CANCELLED','REJECTED')
          AND a.start_at >= ($2::date::timestamp AT TIME ZONE br.time_zone)
          AND a.start_at < (($3::date+1)::timestamp AT TIME ZONE br.time_zone)
        UNION ALL
        SELECT q.branch_id,q.service_date,q.status IN ('WAITING','CALLED','IN_SERVICE')
        FROM scoped_branches br JOIN salon_queue q ON q.branch_id=br.id
        LEFT JOIN salon_visit_payments p ON p.queue_entry_id=q.id
        WHERE q.appointment_id IS NULL AND (q.barber_id=$6 OR p.staff_id=$1) AND q.status<>'LEFT'
          AND q.service_date BETWEEN $2 AND $3
      ), activity AS (
        SELECT branch_id,service_date,count(*)::int AS bookings,count(*) FILTER (WHERE pending)::int AS pending
        FROM visits GROUP BY branch_id,service_date
      ), days AS (
        SELECT service_date,branch_id FROM activity
        UNION SELECT service_date,branch_id FROM salon_visit_payments WHERE staff_id=$1
        UNION SELECT service_date,branch_id FROM salon_workdays WHERE staff_id=$1
        UNION SELECT service_date,branch_id FROM salon_payouts WHERE staff_id=$1
        UNION SELECT (now() AT TIME ZONE br.time_zone)::date,br.id FROM scoped_branches br
          JOIN salon_staff_branches sb ON sb.branch_id=br.id JOIN salon_staff m ON m.id=sb.staff_id
          JOIN branches active_branch ON active_branch.id=br.id AND active_branch.archived_at IS NULL
          WHERE m.id=$1 AND m.archived_at IS NULL AND (NOT m.has_smartphone OR m.accepted_at IS NOT NULL)
      )
      SELECT d.service_date::text AS date,d.branch_id AS "branchId",br.name AS "branchName",
        COALESCE(a.bookings,0) AS "bookingCount",COALESCE(a.pending,0) AS pending
      FROM days d JOIN branches br ON br.id=d.branch_id
      LEFT JOIN activity a USING (service_date,branch_id)
      WHERE d.service_date BETWEEN $2 AND $3 AND ($4::uuid IS NULL OR d.branch_id=$4)
      ORDER BY d.service_date,d.branch_id`,
    [member.id,range.from,range.to,branchId ?? null,member.owner_id,member.user_id])).rows;
  }

  private async day(client:Query,member:Member,branchId:string,date:string,activity?:DayActivity):Promise<Workday> {
    const workday = (await client.query<{ commission_type:Rule; commission_value:number; bonus_enabled:boolean; bonus_tiers:Tier[];
      rate_updated_at:string|null; compensation_updated_at:string|null }>(
      `SELECT commission_type,commission_value::float,bonus_enabled,bonus_tiers,rate_updated_at::text,
        GREATEST(rate_updated_at,bonus_updated_at)::text AS compensation_updated_at
       FROM salon_workdays WHERE staff_id=$1 AND branch_id=$2 AND service_date=$3`,[member.id,branchId,date])).rows[0];
    const amended = workday?.rate_updated_at ? workday : undefined;
    const totals = (await client.query<{
      income:number; all_income:number; completed:number; calculated:number; seconds:number|null; measured:number;
    }>(
      `SELECT COALESCE(sum(p.amount_lkr),0)::float AS income,
         (SELECT COALESCE(sum(amount_lkr),0)::float FROM salon_visit_payments WHERE staff_id=$1 AND service_date=$3) AS all_income,
         count(*)::int AS completed,
         COALESCE(sum(CASE COALESCE($4,p.commission_type) WHEN 'PERCENT' THEN p.amount_lkr*COALESCE($5,p.commission_value)/100
           WHEN 'PER_SERVICE_PERCENT' THEN round(p.amount_lkr*COALESCE($5,p.commission_value)/100,2)
           WHEN 'FIXED' THEN COALESCE($5,p.commission_value) ELSE 0 END),0)::float AS calculated,
         floor(sum(extract(epoch from (q.closed_at-q.started_at))) FILTER (WHERE q.closed_at>=q.started_at))::float AS seconds,
         count(*) FILTER (WHERE q.closed_at>=q.started_at)::int AS measured
       FROM salon_visit_payments p LEFT JOIN salon_queue q ON q.id=p.queue_entry_id
       WHERE p.staff_id=$1 AND p.branch_id=$2 AND p.service_date=$3`,
    [member.id,branchId,date,amended?.commission_type ?? null,amended?.commission_value ?? null])).rows[0];
    const paid = (await client.query<{ paid:number; allocated:number; advance:number; outstanding:number; snapshot:Amounts|null }>(
      `SELECT COALESCE(sum(p.cash_lkr) FILTER (WHERE p.kind<>'ADVANCE'),0)::float AS paid,
        COALESCE(sum((SELECT sum(amount_lkr) FROM salon_advance_allocations WHERE settlement_id=p.id)),0)::float AS allocated,
        COALESCE(sum(p.cash_lkr) FILTER (WHERE p.kind='ADVANCE'),0)::float AS advance,
        COALESCE(sum(p.cash_lkr-COALESCE((SELECT sum(a.amount_lkr) FROM salon_advance_allocations a JOIN salon_payouts s ON s.id=a.settlement_id
          WHERE a.advance_id=p.id AND s.voided_at IS NULL),0)) FILTER (WHERE p.kind='ADVANCE'),0)::float AS outstanding,
        (array_agg(p.snapshot ORDER BY p.created_at DESC,p.id)
          FILTER (WHERE p.snapshot IS NOT NULL AND ($4::timestamptz IS NULL OR p.created_at >= $4)))[1] AS snapshot
       FROM salon_payouts p WHERE p.staff_id=$1 AND p.branch_id=$2 AND p.service_date=$3 AND p.voided_at IS NULL`,
    [member.id,branchId,date,workday?.compensation_updated_at ?? null])).rows[0];
    let base = totals.calculated;
    if (workday?.commission_type === 'DAILY') {
      const first = (await client.query<{ branch_id:string }>(
        `SELECT w.branch_id FROM salon_workdays w WHERE w.staff_id=$1 AND w.service_date=$2 AND w.commission_type='DAILY'
         ORDER BY w.recorded_at,w.branch_id LIMIT 1`,[member.id,date])).rows[0];
      if (first?.branch_id === branchId) base = workday.commission_value;
    }
    const tier = workday?.bonus_enabled ? [...workday.bonus_tiers].reverse().find(({ min,max }) =>
      totals.all_income >= min && (max === null || totals.all_income <= max)) : undefined;
    const bonusRate = tier?.rate ?? 0;
    const computed = { incomeLkr:totals.income,baseLkr:money(base),bonusLkr:money(totals.income*bonusRate/100),bonusRate,completed:totals.completed };
    const pay = paid.snapshot && paid.snapshot.incomeLkr === totals.income && paid.snapshot.completed === totals.completed ? paid.snapshot : computed;
    const paidLkr = money(paid.paid+paid.allocated);
    const dueLkr = Math.max(0,money(pay.baseLkr+pay.bonusLkr-paidLkr));
    const counts = activity ?? (await this.activity(client,member,{ from:date,to:date },branchId))[0];
    const branchName = counts?.branchName ?? (await client.query<{ name:string }>('SELECT name FROM branches WHERE id=$1',[branchId])).rows[0].name;
    return { ...pay,date,branchId,branchName,bookingCount:counts?.bookingCount ?? 0,pending:counts?.pending ?? 0,
      rule:{ type:workday?.commission_type ?? member.commission_type,value:workday?.commission_value ?? member.commission_value },
      paidLkr,dueLkr,advanceGivenLkr:paid.advance,advanceAppliedLkr:paid.allocated,
      outstandingAdvancesLkr:paid.outstanding,balanceLkr:money(dueLkr-paid.outstanding),workSeconds:totals.completed ? totals.seconds : 0,
      workDurationIncomplete:totals.measured < totals.completed,
      paidOff:(paidLkr > 0 || Boolean(paid.snapshot) || pay.baseLkr+pay.bonusLkr > 0) && dueLkr === 0 };
  }

  private async member(client:Query,staffId:string,lock=false) {
    const member = (await client.query<Member>(`SELECT id,owner_id,user_id,name,commission_type,commission_value::float,bonus_enabled
      FROM salon_staff WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,[staffId])).rows[0];
    if (!member) throw new NotFoundException({ code:'STAFF_UNAVAILABLE' });
    return member;
  }

  private async checkAssignment(client:PoolClient,member:Member,branch:BranchAccess) {
    const result = await client.query(`SELECT 1 FROM salon_staff s JOIN salon_staff_branches sb ON sb.staff_id=s.id
      WHERE s.id=$1 AND sb.branch_id=$2 AND s.archived_at IS NULL AND (NOT s.has_smartphone OR s.accepted_at IS NOT NULL)`,
    [member.id,branch.id]);
    if (branch.ownerId !== member.owner_id || !result.rowCount) throw new NotFoundException({ code:'STAFF_UNAVAILABLE' });
  }

  private async advances(client:Query,staffId:string,branchId?:string) {
    return (await client.query<Advance>(`SELECT p.id,p.service_date::text AS date,p.branch_id AS "branchId",
      p.cash_lkr::float AS "amountLkr",br.name AS "branchName",
      json_build_object('id',p.actor_id,'name',p.actor_name,'role',p.actor_role,'at',p.created_at) AS "paidBy",
      CASE WHEN p.voided_at IS NOT NULL THEN json_build_object('id',v.id,'name',v.name,'at',p.voided_at) END AS "voidedBy",
      (CASE WHEN p.voided_at IS NULL THEN p.cash_lkr-COALESCE(d.total,0) ELSE 0 END)::float AS outstanding,
      COALESCE(d.deductions,'[]') AS deductions
      FROM salon_payouts p JOIN branches br ON br.id=p.branch_id LEFT JOIN users v ON v.id=p.voided_by
      LEFT JOIN LATERAL (SELECT sum(a.amount_lkr) AS total,json_agg(json_build_object('date',s.service_date,'branchId',s.branch_id,
        'amountLkr',a.amount_lkr) ORDER BY s.service_date,s.created_at,s.id) AS deductions
        FROM salon_advance_allocations a JOIN salon_payouts s ON s.id=a.settlement_id
        WHERE a.advance_id=p.id AND s.voided_at IS NULL) d ON true
      WHERE p.staff_id=$1 AND p.kind='ADVANCE'
        AND ($2::uuid IS NULL OR p.branch_id=$2) ORDER BY p.service_date,p.created_at,p.id`,[staffId,branchId ?? null])).rows;
  }

  private async previous(client:PoolClient,actorId:string,staffId:string,branchId:string,requestId:string) {
    return (await client.query<{ id:string; date:string; kind:string; cashLkr:number; voidedAt:string|null }>(
      `SELECT id,service_date::text AS date,kind,cash_lkr::float AS "cashLkr",voided_at::text AS "voidedAt" FROM salon_payouts
       WHERE actor_id=$1 AND staff_id=$2 AND branch_id=$3 AND request_id=$4 ORDER BY service_date,id`,
    [actorId,staffId,branchId,requestId])).rows;
  }

  private async addPayment(client:PoolClient,member:Member,branch:BranchAccess,actor:FinancialActor,date:string,
    kind:'ADVANCE'|'PARTIAL'|'DAILY',cashLkr:number,requestId:string,snapshot?:Amounts) {
    return (await client.query<{ id:string; cashLkr:number }>(`INSERT INTO salon_payouts
      (staff_id,branch_id,service_date,paid_on,kind,cash_lkr,actor_id,actor_name,actor_role,request_id,snapshot)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,cash_lkr::float AS "cashLkr"`,
    [member.id,branch.id,date,branch.today,kind,cashLkr,actor.id,actor.name,actor.role,requestId,snapshot ?? null])).rows[0];
  }

  private async change<T>(branchId:string,run:(client:PoolClient)=>Promise<T>) {
    const result = await this.database.transaction(run);
    this.realtime.publish({ type:'cashier.changed',branchId });
    return result;
  }
}
