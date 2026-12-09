import type { AppRole, BarberPayoutRecord, DailyExpense, SalonBooking } from '../../store/mockAppStore';
import { getBookingIsoDate, isIsoDate, shiftIsoDate } from '../../utils/reportDates';
import { roundMoney } from './payroll';

export function canRecordExpenseOn(role: AppRole, date: string, today: string) {
  return (role === 'owner' || role === 'manager' || role === 'barber' || role === 'receptionist') && (date === today ||
    ((role === 'owner' || role === 'manager') && date === shiftIsoDate(today, -1)));
}

export function canViewExpenseOn(role: AppRole, date: string, today: string) {
  return isIsoDate(date) && (role === 'owner' ? date <= today : canRecordExpenseOn(role, date, today));
}

export function summarizePettyCash(
  branchId: string,
  date: string,
  bookings: SalonBooking[],
  expenses: DailyExpense[],
  openings: Record<string, number>,
  closingAdjustments: Record<string, number>,
  payouts: BarberPayoutRecord[],
) {
  type Activity = { cashIncome: number; expenseTotal: number; paidTotal: number };
  const activity = new Map<string, Activity>();
  const dayActivity = (day: string) => {
    const entry = activity.get(day) ?? { cashIncome: 0, expenseTotal: 0, paidTotal: 0 };
    activity.set(day, entry);
    return entry;
  };

  for (const booking of bookings) {
    if (booking.branchId !== branchId || booking.status !== 'COMPLETED' || booking.paymentMethod !== 'CASH') continue;
    const bookingDate = getBookingIsoDate(booking);
    if (bookingDate <= date) dayActivity(bookingDate).cashIncome += booking.amount;
  }
  for (const expense of expenses) {
    if (!expense.voidedBy && expense.branchId === branchId && expense.date <= date) dayActivity(expense.date).expenseTotal += expense.amount;
  }
  for (const payout of payouts) {
    const paidOn = payout.paidOn ?? payout.date;
    if (!payout.voidedBy && payout.branchId === branchId && paidOn <= date) dayActivity(paidOn).paidTotal += payout.amount;
  }

  const prefix = `${branchId}:`;
  for (const key of [...Object.keys(openings), ...Object.keys(closingAdjustments)]) {
    if (key.startsWith(prefix) && key.slice(prefix.length) <= date) dayActivity(key.slice(prefix.length));
  }

  // Carry the closing balance across days with no activity, until an opening amount is entered.
  const current = dayActivity(date);
  let opening = 0;
  let closing = 0;
  for (const day of [...activity.keys()].sort()) {
    const key = `${prefix}${day}`;
    const { cashIncome, expenseTotal, paidTotal } = activity.get(day)!;
    opening = Math.max(0, openings[key] ?? closing);
    closing = roundMoney(opening + cashIncome - expenseTotal - paidTotal + (closingAdjustments[key] ?? 0));
  }

  return {
    opening,
    closing,
    cashIncome: roundMoney(current.cashIncome),
    expenseTotal: roundMoney(current.expenseTotal),
    paidTotal: roundMoney(current.paidTotal),
    adjustment: closingAdjustments[`${prefix}${date}`] ?? 0,
  };
}

export function parseCashAmount(value: string) {
  const normalized = value.trim().replace(',', '.');
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isSafeInteger(Math.round(amount * 100)) ? amount : null;
}
