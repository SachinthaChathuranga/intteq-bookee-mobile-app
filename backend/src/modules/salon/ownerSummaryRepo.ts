import type { Queryable } from '../../db/pool.js';
import { pool } from '../../db/pool.js';

/** Owner income dashboard (SPEC §4.1 Earnings, §10 Owner home). Periods are in Asia/Colombo time. */

export interface IncomePeriod {
  income: number;
  tips: number;
  count: number;
}

export interface OwnerBarberToday {
  barber_id: string;
  name: string | null;
  avatar_url: string | null;
  is_active: boolean;
  shift_status: 'ACTIVE' | 'PAUSED' | null;
  income: number;
  count: number;
  commission: number;
}

export interface OwnerSummary {
  today: IncomePeriod;
  yesterday: IncomePeriod;
  week: IncomePeriod;
  month: IncomePeriod;
  active_services_count: number;
  barbers: OwnerBarberToday[];
}

const DAY_START = `(date_trunc('day', now() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo')`;
const YESTERDAY_START = `((date_trunc('day', now() AT TIME ZONE 'Asia/Colombo') - interval '1 day') AT TIME ZONE 'Asia/Colombo')`;
const WEEK_START = `(date_trunc('week', now() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo')`;
const MONTH_START = `(date_trunc('month', now() AT TIME ZONE 'Asia/Colombo') AT TIME ZONE 'Asia/Colombo')`;

function period(row: Record<string, unknown>, prefix: string): IncomePeriod {
  return {
    income: Number(row[`${prefix}_income`] ?? 0),
    tips: Number(row[`${prefix}_tips`] ?? 0),
    count: Number(row[`${prefix}_count`] ?? 0),
  };
}

export async function getOwnerSummary(branchId: string, db: Queryable = pool): Promise<OwnerSummary> {
  const periodCols = (name: string, cond: string) => `
    COALESCE(SUM(t.amount) FILTER (WHERE ${cond}), 0) AS ${name}_income,
    COALESCE(SUM(t.tip) FILTER (WHERE ${cond}), 0) AS ${name}_tips,
    COUNT(*) FILTER (WHERE ${cond}) AS ${name}_count`;

  const totals = await db.query(
    `SELECT
       ${periodCols('today', `t.completed_at >= ${DAY_START}`)},
       ${periodCols('yesterday', `t.completed_at >= ${YESTERDAY_START} AND t.completed_at < ${DAY_START}`)},
       ${periodCols('week', `t.completed_at >= ${WEEK_START}`)},
       ${periodCols('month', `t.completed_at >= ${MONTH_START}`)}
     FROM salon_transactions t
     WHERE t.branch_id = $1
       AND t.completed_at >= LEAST(${YESTERDAY_START}, ${WEEK_START}, ${MONTH_START})`,
    [branchId],
  );
  const row = (totals.rows[0] ?? {}) as Record<string, unknown>;

  const services = await db.query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM services WHERE branch_id = $1 AND is_active = true',
    [branchId],
  );

  const barbers = await db.query(
    `SELECT
       bb.barber_id, u.name, u.avatar_url, bb.is_active,
       s.status AS shift_status,
       COALESCE(tx.income, 0) AS income,
       COALESCE(tx.cnt, 0) AS count,
       COALESCE(tx.commission, 0) AS commission
     FROM barber_branches bb
     JOIN users u ON u.id = bb.barber_id
     LEFT JOIN LATERAL (
       SELECT status FROM salon_shifts
       WHERE barber_id = bb.barber_id AND branch_id = bb.branch_id AND status IN ('ACTIVE', 'PAUSED')
       ORDER BY start_at DESC LIMIT 1
     ) s ON true
     LEFT JOIN LATERAL (
       SELECT SUM(amount) AS income, COUNT(*) AS cnt, SUM(commission_amount) AS commission
       FROM salon_transactions
       WHERE branch_id = bb.branch_id AND barber_id = bb.barber_id AND completed_at >= ${DAY_START}
     ) tx ON true
     WHERE bb.branch_id = $1
     ORDER BY bb.is_active DESC, COALESCE(tx.income, 0) DESC, u.name ASC`,
    [branchId],
  );

  return {
    today: period(row, 'today'),
    yesterday: period(row, 'yesterday'),
    week: period(row, 'week'),
    month: period(row, 'month'),
    active_services_count: services.rows[0]?.count ?? 0,
    barbers: barbers.rows.map((b) => ({
      barber_id: b.barber_id,
      name: b.name,
      avatar_url: b.avatar_url,
      is_active: b.is_active,
      shift_status: b.shift_status,
      income: Number(b.income),
      count: Number(b.count),
      commission: Number(b.commission),
    })),
  };
}
