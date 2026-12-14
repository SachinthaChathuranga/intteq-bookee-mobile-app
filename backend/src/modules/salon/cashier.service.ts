import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient, QueryResult, QueryResultRow } from 'pg';
import { Database } from '../../database/database.js';
import { AutomaticShifts } from './automatic-shifts.service.js';
import { requireBranch } from './branch-access.js';
import type { BranchAccess, BranchRole } from './branch-access.js';
import { requireOpenDrawer } from './cash-access.js';
import type { AddExpenseInput, CashCloseInput, ClosingInput, OpeningInput, RangeInput } from './finance.inputs.js';
import { SalonRealtime } from './realtime.service.js';

const financeRoles = ['OWNER','MANAGER'] as const;
const expenseRoles = ['OWNER','MANAGER','RECEPTIONIST','BARBER'] as const;
export const shiftDate = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0,10);

interface Query {
  query<T extends QueryResultRow>(sql: string, values?: unknown[]): Promise<QueryResult<T>>;
}

export interface FinancialActor {
  id: string;
  name: string;
  role: BranchRole;
}

export async function financialActor(client: Query, actorId: string, branch: BranchAccess) {
  const actor = (await client.query<FinancialActor>(`SELECT u.id,u.name,r.role FROM users u JOIN role_assignments r ON r.user_id=u.id
    WHERE u.id=$1 AND r.business_id=$2 AND ((r.role='OWNER' AND u.id=$3) OR r.branch_id=$4)
      AND r.role IN ('OWNER','MANAGER','RECEPTIONIST','BARBER')
    ORDER BY array_position(ARRAY['OWNER','MANAGER','RECEPTIONIST','BARBER'],r.role) LIMIT 1`,
  [actorId,branch.businessId,branch.ownerId,branch.id])).rows[0];
  if (!actor) throw new ForbiddenException();
  return actor;
}

export function validateRange(range: RangeInput) {
  if (Date.parse(range.to) - Date.parse(range.from) > 366 * 86_400_000 || range.to < range.from) {
    throw new BadRequestException({ code:'INVALID_REPORT_RANGE' });
  }
}

@Injectable()
export class CashierService {
  constructor(
    private readonly database: Database,
    private readonly realtime: SalonRealtime,
    private readonly automaticShifts: AutomaticShifts,
  ) {}

  async summary(actorId: string, branchId: string, date: string) {
    const branch = await requireBranch(this.database, actorId, branchId, financeRoles);
    const actor = await financialActor(this.database, actorId, branch);
    this.checkDate(actor, branch, date, false);
    return this.cash(this.database, branchId, date);
  }

  async period(actorId: string, branchId: string, range: RangeInput) {
    validateRange(range);
    const branch = await requireBranch(this.database,actorId,branchId,financeRoles);
    const actor = await financialActor(this.database,actorId,branch);
    this.checkDate(actor,branch,range.from,false);
    this.checkDate(actor,branch,range.to,false);
    if (actor.role === 'MANAGER' && range.from !== range.to) throw new ForbiddenException({ code:'INVALID_CASHIER_DATE' });

    const nextDay = shiftDate(range.to,1);
    const [start, end, closing, income, expenses, payments, active] = await Promise.all([
      this.cash(this.database,branchId,range.from),
      this.cash(this.database,branchId,range.to),
      this.database.query<{ adjustment:number; next_opening:number|null }>(
        `SELECT (
            COALESCE((SELECT sum(c.counted_lkr-c.expected_lkr) FROM salon_cash_closes c
              WHERE c.branch_id=$1 AND c.service_date BETWEEN $2 AND $3 AND c.reopened_at IS NULL),0)
            + COALESCE((SELECT sum(d.closing_adjustment_lkr) FROM salon_cash_days d
              WHERE d.branch_id=$1 AND d.service_date BETWEEN $2 AND $3 AND NOT EXISTS (
                SELECT 1 FROM salon_cash_closes c WHERE c.branch_id=d.branch_id AND c.service_date=d.service_date AND c.reopened_at IS NULL
              )),0)
          )::float AS adjustment,
          (SELECT opening_lkr::float FROM salon_cash_days WHERE branch_id=$1 AND service_date=$4) AS next_opening`,
      [branchId,range.from,range.to,nextDay]),
      this.database.query<{ total:number; completed:number }>(`SELECT COALESCE(sum(amount_lkr),0)::float AS total,count(*)::int AS completed
        FROM salon_visit_payments WHERE branch_id=$1 AND service_date BETWEEN $2 AND $3`,[branchId,range.from,range.to]),
      this.expenseEntries(branchId,range),
      this.database.query<{ staffId:string; staffName:string; paidById:string; payerName:string; amountLkr:number }>(
        `SELECT p.staff_id AS "staffId",s.name AS "staffName",p.actor_id AS "paidById",
          (array_agg(p.actor_name ORDER BY p.created_at DESC,p.id DESC))[1] AS "payerName",sum(p.cash_lkr)::float AS "amountLkr"
          FROM salon_payouts p JOIN salon_staff s ON s.id=p.staff_id
          WHERE p.branch_id=$1 AND p.paid_on BETWEEN $2 AND $3 AND p.voided_at IS NULL AND p.cash_lkr>0
          GROUP BY p.staff_id,s.name,p.actor_id ORDER BY s.name,p.staff_id,p.actor_id`,[branchId,range.from,range.to]),
      this.hasPendingVisits(this.database,branch,range.to),
    ]);
    const periodExpenses = expenses.filter((expense) => !expense.voidedBy);
    const expenseTotalLkr = periodExpenses.reduce((sum,expense) => sum + Math.round(expense.amountLkr*100),0)/100;
    const paidTotalLkr = payments.rows.reduce((sum,payment) => sum + Math.round(payment.amountLkr*100),0)/100;
    const cashAdjustmentLkr = closing.rows[0].adjustment;
    const nextDayCashLkr = end.close?.carryLkr ?? Math.max(0,closing.rows[0].next_opening ?? end.cashInDrawerLkr);
    const { total:incomeLkr,completed:completedCount } = income.rows[0];
    return { branchId,date:range.to, ...end, openingLkr:start.openingLkr, incomeLkr, completedCount, periodExpenses,
      expenseTotalLkr,paidTotalLkr,paymentsByStaff:actor.role === 'OWNER' ? payments.rows : [],cashAdjustmentLkr,nextDay,nextDayCashLkr,
      ownerTakeHomeLkr:Math.round((incomeLkr-expenseTotalLkr-paidTotalLkr+start.openingLkr+cashAdjustmentLkr-nextDayCashLkr)*100)/100,
      hasPendingVisits:active,canVerify:!end.close && (actor.role === 'OWNER' || range.to === branch.today) };
  }

  async expenses(actorId: string, branchId: string, date: string) {
    const branch = await requireBranch(this.database, actorId, branchId, expenseRoles);
    const actor = await financialActor(this.database, actorId, branch);
    this.checkDate(actor, branch, date, false);
    const rows = await this.expenseEntries(branchId,{ from:date,to:date });
    const totalLkr = rows.reduce((sum,row) => sum + (row.voidedBy ? 0 : Math.round(row.amountLkr * 100)),0) / 100;
    const cash = financeRoles.some((role) => role === actor.role) ? await this.cash(this.database,branchId,date) : null;
    const closed = cash ? Boolean(cash.close) : Boolean((await this.database.query(
      'SELECT 1 FROM salon_cash_closes WHERE branch_id=$1 AND service_date=$2 AND reopened_at IS NULL',[branchId,date],
    )).rowCount);
    return { entries:rows,totalLkr,cash,closed,canAdd:!closed && date>=shiftDate(branch.today,cash ? -1 : 0),
      canVoid:!closed && actor.role === 'OWNER' };
  }

  private async expenseEntries(branchId:string,range:RangeInput) {
    return (await this.database.query<{ amountLkr:number; voidedBy:FinancialActor|null }>(
      `SELECT e.id,e.service_date::text AS date,e.category,e.amount_lkr::float AS "amountLkr",e.note,
      json_build_object('id',e.actor_id,'name',e.actor_name,'role',e.actor_role,'at',e.created_at) AS "createdBy",
      CASE WHEN e.voided_at IS NOT NULL THEN json_build_object('id',v.id,'name',v.name,'at',e.voided_at) END AS "voidedBy"
      FROM salon_expenses e LEFT JOIN users v ON v.id=e.voided_by WHERE e.branch_id=$1 AND e.service_date BETWEEN $2 AND $3
      ORDER BY e.service_date DESC,e.created_at,e.id`,[branchId,range.from,range.to])).rows;
  }

  async addExpense(actorId: string, branchId: string, input: AddExpenseInput) {
    return this.change(actorId, branchId, expenseRoles, async (client, branch, actor) => {
      this.checkDate(actor, branch, input.date, false, true);
      await requireOpenDrawer(client, branchId, input.date);
      return (await client.query(`INSERT INTO salon_expenses (branch_id,service_date,category,amount_lkr,note,actor_id,actor_name,actor_role)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [branchId,input.date,input.category,input.amountLkr,input.note?.trim() ?? '',actor.id,actor.name,actor.role])).rows[0];
    });
  }

  async voidExpense(actorId: string, branchId: string, expenseId: string) {
    return this.change(actorId, branchId, ['OWNER'], async (client) => {
      const expense = (await client.query<{ date: string }>(
        'SELECT service_date::text AS date FROM salon_expenses WHERE id=$1 AND branch_id=$2 AND voided_at IS NULL FOR UPDATE', [expenseId,branchId],
      )).rows[0];
      if (!expense) throw new NotFoundException({ code:'EXPENSE_UNAVAILABLE' });
      await requireOpenDrawer(client, branchId, expense.date);
      await client.query('UPDATE salon_expenses SET voided_at=now(),voided_by=$2 WHERE id=$1', [expenseId,actorId]);
    });
  }

  async opening(actorId: string, branchId: string, input: OpeningInput) {
    return this.change(actorId, branchId, financeRoles, async (client, branch, actor) => {
      this.checkDate(actor, branch, input.date, true);
      await requireOpenDrawer(client, branchId, input.date);
      await client.query(`INSERT INTO salon_cash_days (branch_id,service_date,opening_lkr) VALUES ($1,$2,$3)
        ON CONFLICT (branch_id,service_date) DO UPDATE SET opening_lkr=EXCLUDED.opening_lkr,generated_from=NULL`,
      [branchId,input.date,input.openingLkr]);
      return this.cash(client,branchId,input.date);
    });
  }

  async adjust(actorId: string, branchId: string, input: ClosingInput) {
    return this.change(actorId, branchId, financeRoles, async (client, branch, actor) => {
      this.checkDate(actor, branch, input.date, true);
      await requireOpenDrawer(client, branchId, input.date);
      await client.query(`INSERT INTO salon_cash_days (branch_id,service_date,closing_adjustment_lkr) VALUES ($1,$2,$3)
        ON CONFLICT (branch_id,service_date) DO UPDATE SET closing_adjustment_lkr=EXCLUDED.closing_adjustment_lkr`,
      [branchId,input.date,input.closingAdjustmentLkr]);
      return this.cash(client,branchId,input.date);
    });
  }

  async close(actorId: string, branchId: string, input: CashCloseInput) {
    if (input.carryLkr > input.countedLkr) throw new BadRequestException({ code:'CARRY_EXCEEDS_CASH' });
    let shiftsChanged = false;
    const result = await this.change(actorId, branchId, financeRoles, async (client, branch, actor) => {
      this.checkDate(actor, branch, input.date, true);
      await requireOpenDrawer(client, branchId, input.date);
      if (await this.hasPendingVisits(client,branch,input.date)) throw new ConflictException({ code:'CASHIER_PENDING_BOOKINGS' });
      const drawer = await this.cash(client,branchId,input.date);
      await client.query(`INSERT INTO salon_cash_closes (branch_id,service_date,counted_lkr,carry_lkr,expected_lkr,closed_by)
        VALUES ($1,$2,$3,$4,$5,$6)`, [branchId,input.date,input.countedLkr,input.carryLkr,drawer.expectedLkr,actor.id]);
      await client.query(`INSERT INTO salon_cash_days (branch_id,service_date,opening_lkr,generated_from)
        SELECT $1,$2,$3,$4 WHERE NOT EXISTS (
          SELECT 1 FROM salon_cash_closes WHERE branch_id=$1 AND service_date=$2 AND reopened_at IS NULL
        ) ON CONFLICT (branch_id,service_date) DO UPDATE SET opening_lkr=EXCLUDED.opening_lkr,generated_from=EXCLUDED.generated_from
        WHERE salon_cash_days.opening_lkr IS NULL OR salon_cash_days.generated_from=$4`, [branchId,shiftDate(input.date,1),input.carryLkr,input.date]);
      shiftsChanged = await this.automaticShifts.synchronizeLocked(client, branchId);
      return this.cash(client,branchId,input.date);
    });
    if (shiftsChanged) this.realtime.publish({ type:'shift.changed', branchId });
    return result;
  }

  async reopen(actorId: string, branchId: string, date: string) {
    let shiftsChanged = false;
    const result = await this.change(actorId, branchId, ['OWNER'], async (client) => {
      const result = await client.query(`UPDATE salon_cash_closes SET reopened_at=now(),reopened_by=$3
        WHERE branch_id=$1 AND service_date=$2 AND reopened_at IS NULL`, [branchId,date,actorId]);
      if (!result.rowCount) throw new ConflictException({ code:'CASHIER_NOT_CLOSED' });
      await client.query(`UPDATE salon_cash_days SET opening_lkr=NULL,generated_from=NULL
        WHERE branch_id=$1 AND service_date=$2 AND generated_from=$3
          AND NOT EXISTS (SELECT 1 FROM salon_cash_closes WHERE branch_id=$1 AND service_date=$2 AND reopened_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM salon_visit_payments WHERE branch_id=$1 AND service_date=$2)
          AND NOT EXISTS (SELECT 1 FROM salon_expenses WHERE branch_id=$1 AND service_date=$2 AND voided_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM salon_payouts WHERE branch_id=$1 AND paid_on=$2 AND voided_at IS NULL)`,
      [branchId,shiftDate(date,1),date]);
      shiftsChanged = await this.automaticShifts.synchronizeLocked(client, branchId);
      return this.cash(client,branchId,date);
    });
    if (shiftsChanged) this.realtime.publish({ type:'shift.changed', branchId });
    return result;
  }

  async clearExpired(actorId: string, branchId: string, date: string) {
    const result = await this.change(actorId, branchId, ['OWNER'], async (client, branch) => {
      if (date >= branch.today) throw new BadRequestException({ code:'INVALID_CASHIER_DATE' });
      await requireOpenDrawer(client, branchId,date);
      const expired = await client.query(`UPDATE appointments SET status='CANCELLED',no_show_flagged=false,updated_at=now()
        WHERE branch_id=$1 AND (start_at AT TIME ZONE $3)::date=$2 AND status IN ('PENDING','SUGGESTED','APPROVED')`,
      [branchId,date,branch.timeZone]);
      const queue = await client.query(`UPDATE salon_queue SET status='NO_SHOW',closed_at=now(),no_show_flagged=false
        WHERE branch_id=$1 AND service_date=$2 AND status IN ('WAITING','CALLED','IN_SERVICE')`, [branchId,date]);
      return { cancelledAppointments:expired.rowCount, closedQueueEntries:queue.rowCount };
    });
    if (result.cancelledAppointments) this.realtime.publish({ type:'appointments.changed', branchId });
    if (result.closedQueueEntries) this.realtime.publish({ type:'queue.changed', branchId });
    return result;
  }

  async reports(actorId: string, range: RangeInput, branchId?: string) {
    validateRange(range);
    const role = await this.database.query(`SELECT 1 FROM role_assignments r JOIN businesses b ON b.id=r.business_id
      WHERE r.user_id=$1 AND b.owner_id=$1 AND r.role='OWNER' AND ($2::uuid IS NULL OR EXISTS (
        SELECT 1 FROM branches br WHERE br.id=$2 AND br.business_id=b.id
      )) LIMIT 1`,[actorId,branchId ?? null]);
    if (!role.rowCount) throw new ForbiddenException();
    const values = [actorId,range.from,range.to,branchId ?? null];
    const reportScope = `b.owner_id=$1 AND ($4::uuid IS NULL OR br.id=$4) AND EXISTS (
      SELECT 1 FROM role_assignments r WHERE r.business_id=b.id AND r.user_id=$1 AND r.role='OWNER'
    )`;
    const [daily, staff, services, transactions, attendance] = await Promise.all([
      this.database.query(`SELECT br.id AS "branchId",br.name,(br.archived_at IS NOT NULL) AS archived,d.date::date::text AS date,
        COALESCE(p.income,0)::float AS income,COALESCE(p.cash,0)::float AS cash,COALESCE(p.tips,0)::float AS tips,
        COALESCE(p.bookings,0)::int AS bookings,activity.count AS "bookingCount",COALESCE(e.expenses,0)::float AS expenses,
        COALESCE(w.advances,0)::float AS advances,COALESCE(w.salary,0)::float AS salary
        FROM branches br JOIN businesses b ON b.id=br.business_id
        CROSS JOIN generate_series($2::date,$3::date,'1 day') d(date)
        LEFT JOIN LATERAL (SELECT sum(amount_lkr) income,sum(amount_lkr) FILTER (WHERE method='CASH') cash,
          sum(tip_lkr) tips,count(*) bookings FROM salon_visit_payments WHERE branch_id=br.id AND service_date=d.date::date) p ON true
        CROSS JOIN LATERAL (SELECT count(*)::int AS count FROM (
          SELECT 1 FROM appointments a WHERE a.branch_id=br.id AND a.status NOT IN ('CANCELLED','REJECTED')
            AND a.start_at >= (d.date::date::timestamp AT TIME ZONE br.time_zone)
            AND a.start_at < ((d.date::date+1)::timestamp AT TIME ZONE br.time_zone)
          UNION ALL SELECT 1 FROM salon_queue q WHERE q.branch_id=br.id AND q.service_date=d.date::date
            AND q.appointment_id IS NULL AND q.status<>'LEFT'
        ) visits) activity
        LEFT JOIN LATERAL (SELECT sum(amount_lkr) expenses FROM salon_expenses
          WHERE branch_id=br.id AND service_date=d.date::date AND voided_at IS NULL) e ON true
        LEFT JOIN LATERAL (SELECT sum(cash_lkr) FILTER (WHERE kind='ADVANCE') advances,sum(cash_lkr) FILTER (WHERE kind<>'ADVANCE') salary
          FROM salon_payouts WHERE branch_id=br.id AND paid_on=d.date::date AND voided_at IS NULL) w ON true
        WHERE ${reportScope} ORDER BY d.date,br.name,br.id`, values),
      this.database.query(`SELECT s.id AS "staffId",p.barber_id AS "barberId",COALESCE(s.name,u.name) AS name,
        count(*)::int AS bookings,sum(p.amount_lkr)::float AS income
        FROM salon_visit_payments p JOIN users u ON u.id=p.barber_id JOIN branches br ON br.id=p.branch_id
        JOIN businesses b ON b.id=br.business_id LEFT JOIN salon_staff s ON s.id=p.staff_id
        WHERE ${reportScope} AND p.service_date BETWEEN $2 AND $3 GROUP BY s.id,u.id,p.barber_id ORDER BY income DESC,name`,values),
      this.database.query(`SELECT item.name,count(*)::int AS bookings,sum(item.price)::float AS "menuRevenue"
        FROM salon_visit_payments p JOIN branches br ON br.id=p.branch_id JOIN businesses b ON b.id=br.business_id
        JOIN LATERAL (
          SELECT name,price_lkr AS price FROM salon_queue_services WHERE entry_id=p.queue_entry_id
          UNION ALL SELECT service_name,price_lkr FROM appointment_services WHERE appointment_id=p.appointment_id AND p.queue_entry_id IS NULL
        ) item ON true WHERE ${reportScope} AND p.service_date BETWEEN $2 AND $3
        GROUP BY item.name ORDER BY bookings DESC,item.name`,values),
      this.database.query(`SELECT p.id,p.branch_id AS "branchId",br.name AS "branchName",br.time_zone AS "timeZone",
        p.service_date::text AS date,p.method,p.amount_lkr::float AS "amountLkr",p.original_lkr::float AS "originalLkr",
        p.tip_lkr::float AS "tipLkr",p.completed_at AS "completedAt",p.adjustment_reason AS "adjustmentReason",
        p.staff_id AS "staffId",p.barber_id AS "barberId",COALESCE(s.name,u.name) AS "barberName",(s.archived_at IS NOT NULL) AS "staffArchived",
        COALESCE(c.name,q.customer_name) AS "customerName",actor.name AS "completedBy",actor.id AS "completedById",
        p.appointment_id AS "appointmentId",p.queue_entry_id AS "queueEntryId",COALESCE(q.source,'APPOINTMENT') AS source,
        a.start_at AS "scheduledStartAt",q.started_at AS "startedAt",
        floor(extract(epoch FROM (q.closed_at-q.started_at)))::int AS "workSeconds",items.services
        FROM salon_visit_payments p JOIN branches br ON br.id=p.branch_id JOIN businesses b ON b.id=br.business_id
        JOIN users u ON u.id=p.barber_id JOIN users actor ON actor.id=p.completed_by LEFT JOIN users c ON c.id=p.customer_id
        LEFT JOIN salon_staff s ON s.id=p.staff_id LEFT JOIN appointments a ON a.id=p.appointment_id
        LEFT JOIN salon_queue q ON q.id=p.queue_entry_id
        CROSS JOIN LATERAL (SELECT COALESCE(json_agg(item ORDER BY item.name,item.id),'[]') AS services FROM (
          SELECT service_id AS id,name,price_lkr AS "priceLkr",duration_minutes AS "durationMinutes"
          FROM salon_queue_services WHERE entry_id=p.queue_entry_id
          UNION ALL SELECT service_id,service_name,price_lkr,duration_minutes
          FROM appointment_services WHERE appointment_id=p.appointment_id AND p.queue_entry_id IS NULL
        ) item) items
        WHERE ${reportScope} AND p.service_date BETWEEN $2 AND $3
        ORDER BY p.completed_at DESC,p.id LIMIT 2000`,values),
      branchId ? this.database.query(`SELECT DISTINCT s.id AS "staffId",s.name,s.user_id AS "userId",s.role,
        (s.archived_at IS NOT NULL) AS archived
        FROM salon_workdays w JOIN salon_staff s ON s.id=w.staff_id JOIN branches br ON br.id=w.branch_id
        JOIN businesses b ON b.id=br.business_id
        WHERE ${reportScope} AND w.service_date BETWEEN $2 AND $3 AND (s.role='BARBER' OR EXISTS (
          SELECT 1 FROM salon_shifts sh WHERE sh.barber_id=s.user_id AND sh.branch_id=w.branch_id AND sh.service_date=w.service_date
          UNION ALL SELECT 1 FROM salon_queue q WHERE q.barber_id=s.user_id AND q.branch_id=w.branch_id
            AND q.service_date=w.service_date AND q.started_at IS NOT NULL
        ))`,values) : undefined,
    ]);
    return { daily:daily.rows,staff:staff.rows,services:services.rows,transactions:transactions.rows,attendance:attendance?.rows ?? [] };
  }

  private async hasPendingVisits(client:Query,branch:BranchAccess,date:string) {
    const result = await client.query(`SELECT 1 FROM appointments WHERE branch_id=$1
      AND (start_at AT TIME ZONE $3)::date=$2 AND status IN ('PENDING','SUGGESTED','APPROVED')
      UNION ALL SELECT 1 FROM salon_queue WHERE branch_id=$1 AND service_date=$2 AND status IN ('WAITING','CALLED','IN_SERVICE') LIMIT 1`,
    [branch.id,date,branch.timeZone]);
    return Boolean(result.rowCount);
  }

  private async cash(client: Query, branchId: string, date: string) {
    const openingLkr = await this.effectiveOpening(client,branchId,date);
    return (await client.query<{
      expectedLkr:number; openingLkr:number; cashInDrawerLkr:number; close:{ carryLkr:number }|null;
    }>(`SELECT COALESCE(c.expected_lkr-COALESCE(p.income,0)+COALESCE(e.total,0)+COALESCE(w.total,0),$3::numeric)::float AS "openingLkr",
      COALESCE(p.income,0)::float AS "cashIncomeLkr",COALESCE(e.total,0)::float AS "expensesLkr",COALESCE(w.total,0)::float AS "payoutsLkr",
      COALESCE(c.counted_lkr-c.expected_lkr,d.closing_adjustment_lkr,0)::float AS "closingAdjustmentLkr",
      COALESCE(c.expected_lkr,$3::numeric+COALESCE(p.income,0)-COALESCE(e.total,0)-COALESCE(w.total,0))::float AS "expectedLkr",
      COALESCE(c.counted_lkr,$3::numeric+COALESCE(p.income,0)-COALESCE(e.total,0)-COALESCE(w.total,0)
        +COALESCE(d.closing_adjustment_lkr,0))::float AS "cashInDrawerLkr",
      CASE WHEN c.id IS NOT NULL THEN json_build_object('id',c.id,'countedLkr',c.counted_lkr,'carryLkr',c.carry_lkr,
        'expectedLkr',c.expected_lkr,'closedAt',c.closed_at,'closedBy',u.name) END AS close
      FROM (SELECT 1) request
      LEFT JOIN salon_cash_days d ON d.branch_id=$1 AND d.service_date=$2
      LEFT JOIN salon_cash_closes c ON c.branch_id=$1 AND c.service_date=$2 AND c.reopened_at IS NULL LEFT JOIN users u ON u.id=c.closed_by
      LEFT JOIN LATERAL (SELECT sum(amount_lkr+tip_lkr) income FROM salon_visit_payments WHERE branch_id=$1 AND service_date=$2 AND method='CASH') p ON true
      LEFT JOIN LATERAL (SELECT sum(amount_lkr) total FROM salon_expenses WHERE branch_id=$1 AND service_date=$2 AND voided_at IS NULL) e ON true
      LEFT JOIN LATERAL (SELECT sum(cash_lkr) total FROM salon_payouts WHERE branch_id=$1 AND paid_on=$2 AND voided_at IS NULL) w ON true`,
    [branchId,date,openingLkr])).rows[0];
  }

  private async effectiveOpening(client:Query,branchId:string,date:string) {
    // The last explicit opening resets the carry. A negative closing carries zero to the next day.
    const result = await client.query<{ amount:number }>(`WITH anchor AS (
        SELECT service_date,opening_lkr FROM salon_cash_days WHERE branch_id=$1 AND service_date<=$2 AND opening_lkr IS NOT NULL
        ORDER BY service_date DESC LIMIT 1
      ), changes AS (
        SELECT service_date,opening_lkr AS amount FROM anchor
        UNION ALL SELECT service_date,closing_adjustment_lkr FROM salon_cash_days WHERE branch_id=$1 AND service_date<$2
        UNION ALL SELECT service_date,amount_lkr+tip_lkr FROM salon_visit_payments WHERE branch_id=$1 AND service_date<$2 AND method='CASH'
        UNION ALL SELECT service_date,-amount_lkr FROM salon_expenses WHERE branch_id=$1 AND service_date<$2 AND voided_at IS NULL
        UNION ALL SELECT paid_on,-cash_lkr FROM salon_payouts WHERE branch_id=$1 AND paid_on<$2 AND voided_at IS NULL
      ), daily AS (
        SELECT service_date,sum(amount) AS amount FROM changes
        WHERE service_date>=COALESCE((SELECT service_date FROM anchor),'-infinity'::date) GROUP BY service_date
      ), balances AS (
        SELECT sum(amount) OVER (ORDER BY service_date DESC ROWS UNBOUNDED PRECEDING) AS amount FROM daily
      ) SELECT GREATEST(0,max(amount))::float AS amount FROM balances`,[branchId,date]);
    return result.rows[0].amount;
  }

  private checkDate(actor: FinancialActor, branch: BranchAccess, date: string, updateDrawer: boolean, expenseWrite = false) {
    if (date > branch.today) throw new BadRequestException({ code:'INVALID_CASHIER_DATE' });
    if (actor.role === 'OWNER' && !expenseWrite) return;
    const canUseYesterday = actor.role === 'OWNER' || (actor.role === 'MANAGER' && !updateDrawer);
    const earliest = canUseYesterday ? shiftDate(branch.today,-1) : branch.today;
    if (date < earliest) throw new ForbiddenException({ code:expenseWrite ? 'EXPENSE_DATE_READ_ONLY' : 'CASHIER_DATE_UNAVAILABLE' });
  }

  private async change<T>(actorId: string, branchId: string, roles: readonly BranchRole[],
    run: (client: PoolClient, branch: BranchAccess, actor: FinancialActor) => Promise<T>) {
    const result = await this.database.transaction(async (client) => {
      const branch = await requireBranch(client,actorId,branchId,roles,true);
      return run(client,branch,await financialActor(client,actorId,branch));
    });
    this.realtime.publish({ type:'cashier.changed',branchId });
    return result;
  }
}
