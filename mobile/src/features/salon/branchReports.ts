import type { BarberPayoutRecord, DailyExpense, SalonBooking } from '../../store/mockAppStore';
import { getBookingIsoDate, shiftIsoDate } from '../../utils/reportDates';
import { roundMoney } from './payroll';
import { summarizePettyCash } from './pettyCash';

export interface BranchReportPeriod {
  branchId: string;
  startIso: string;
  endIso: string;
}

export function getBranchReportBookings(bookings: SalonBooking[], { branchId, startIso, endIso }: BranchReportPeriod) {
  return bookings.filter((booking) => {
    if (booking.branchId !== branchId || booking.status === 'CANCELLED' || booking.status === 'REJECTED') return false;
    const date = getBookingIsoDate(booking);
    return date >= startIso && date <= endIso;
  });
}

export interface FinanceTotals {
  income: number;
  payments: number;
  expenses: number;
  advances: number;
}

export function summarizeMonthlyFinances({
  branchIds, startIso, endIso, bookings, expenses, payouts,
}: {
  branchIds: string[];
  startIso: string;
  endIso: string;
  bookings: SalonBooking[];
  expenses: DailyExpense[];
  payouts: BarberPayoutRecord[];
}) {
  const included = new Set(branchIds);
  const zero = (): FinanceTotals => ({ income: 0, payments: 0, expenses: 0, advances: 0 });
  const byDay = new Map<string, FinanceTotals>();
  const totals = zero();
  const record = (branchId: string, date: string, field: keyof FinanceTotals, amount: number) => {
    if (!included.has(branchId) || date < startIso || date > endIso || amount === 0) return;
    const day = byDay.get(date) ?? zero();
    day[field] = roundMoney(day[field] + amount);
    totals[field] = roundMoney(totals[field] + amount);
    byDay.set(date, day);
  };
  for (const booking of bookings) {
    if (booking.status === 'COMPLETED') record(booking.branchId, getBookingIsoDate(booking), 'income', booking.amount);
  }
  for (const expense of expenses) {
    if (!expense.voidedBy) record(expense.branchId, expense.date, 'expenses', expense.amount);
  }
  for (const payout of payouts) {
    if (!payout.voidedBy) record(payout.branchId, payout.paidOn ?? payout.date, payout.type === 'ADVANCE' ? 'advances' : 'payments', payout.amount);
  }
  return {
    totals,
    days: Array.from(byDay, ([date, day]) => ({ date, ...day })).sort((first, second) => second.date.localeCompare(first.date)),
  };
}

export function summarizeBranchPeriod({
  branchId, startIso, endIso, bookings, expenses, payouts, openings, closingAdjustments, verifiedCarry,
}: BranchReportPeriod & {
  bookings: SalonBooking[];
  expenses: DailyExpense[];
  payouts: BarberPayoutRecord[];
  openings: Record<string, number>;
  closingAdjustments: Record<string, number>;
  verifiedCarry?: number;
}) {
  const period = { branchId, startIso, endIso };
  const periodBookings = getBranchReportBookings(bookings, period);
  const completed = periodBookings.filter((booking) => booking.status === 'COMPLETED');
  const income = roundMoney(completed.reduce((total, booking) => total + booking.amount, 0));
  const periodExpenses = expenses
    .filter((expense) => !expense.voidedBy && expense.branchId === branchId && expense.date >= startIso && expense.date <= endIso)
    .sort((first, second) => second.date.localeCompare(first.date));
  const expenseTotal = roundMoney(periodExpenses.reduce((total, expense) => total + expense.amount, 0));

  const payments = new Map<string, { key: string; staffId: string; staffName?: string; payerName?: string; amount: number }>();
  for (const payout of payouts) {
    const date = payout.paidOn ?? payout.date;
    if (payout.voidedBy || payout.branchId !== branchId || date < startIso || date > endIso || !payout.amount) continue;
    const key = `${payout.barberId}:${payout.paidBy?.id ?? ''}`;
    const existing = payments.get(key);
    payments.set(key, {
      key,
      staffId: payout.barberId,
      staffName: existing?.staffName ?? payout.staffName,
      payerName: payout.paidBy?.name,
      amount: roundMoney((existing?.amount ?? 0) + payout.amount),
    });
  }
  const paymentsByStaff = [...payments.values()];
  const paidTotal = roundMoney(paymentsByStaff.reduce((total, payment) => total + payment.amount, 0));
  const endCash = summarizePettyCash(branchId, endIso, bookings, expenses, openings, closingAdjustments, payouts);
  const openingCash = startIso === endIso ? endCash.opening
    : summarizePettyCash(branchId, startIso, bookings, expenses, openings, closingAdjustments, payouts).opening;
  const nextDay = shiftIsoDate(endIso, 1);
  const nextDayCash = Math.max(0, verifiedCarry ?? openings[`${branchId}:${nextDay}`] ?? endCash.closing);
  const prefix = `${branchId}:`;
  const cashAdjustment = roundMoney(Object.entries(closingAdjustments).reduce((total, [key, amount]) => {
    const date = key.slice(prefix.length);
    return key.startsWith(prefix) && date >= startIso && date <= endIso ? total + amount : total;
  }, 0));
  const ownerTakeHome = roundMoney(income - expenseTotal - paidTotal + openingCash + cashAdjustment - nextDayCash);
  return {
    income, cashIncome: endCash.cashIncome, expenseTotal, periodExpenses, paymentsByStaff, paidTotal, openingCash,
    cashierCash: endCash.closing, expectedCashierCash: roundMoney(endCash.closing - endCash.adjustment),
    cashAdjustment, nextDay, nextDayCash, ownerTakeHome,
    completedCount: completed.length,
  };
}
