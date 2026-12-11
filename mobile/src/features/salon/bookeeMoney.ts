import { useQuery } from '@tanstack/react-query';
import { bookee } from '../../api/bookee';
import { useInteractiveMode, useInteractiveStore } from '../../store/interactiveStore';
import type { BarberPayoutRecord, DailyExpense, SalonBooking, StaffMember } from '../../store/mockAppStore';
import { shiftIsoDate } from '../../utils/reportDates';
import { appRoles, bookingModel, type BookingRecord } from './bookeeModels';
import { bookeeWorkspace, liveState } from './bookeeWorkspace';
import type { StaffPayBalance } from './payroll';
import type { FinanceTotals } from './branchReports';

function useFinance<T>(path: string, enabled: boolean) {
  const demo = useInteractiveMode((state) => state.demo);
  const userId = useInteractiveStore((state) => state.currentUser.id);
  return useQuery({ queryKey: ['bookee-finance', userId, path], enabled: !demo && Boolean(userId) && enabled,
    queryFn: () => bookee<T>(path) });
}

const finance = (id: string) => `/salon/branches/${id}/finance`;
interface Actor {
  id: string;
  name: string;
  role?: keyof typeof appRoles;
  at: string;
}
interface ExpenseRow {
  id: string;
  date: string;
  amountLkr: number;
  category: DailyExpense['category'];
  note: string;
  createdBy: Actor;
  voidedBy?: Actor;
}
const actor = (item: Actor) => ({ id: item.id, name: item.name, at: Date.parse(item.at) });
export function expenseModel(row: ExpenseRow, branchId: string): DailyExpense {
  return { id: row.id, branchId, date: row.date, amount: row.amountLkr, category: row.category, note: row.note,
    createdBy: { id: row.createdBy.id, name: row.createdBy.name, role: row.createdBy.role ? appRoles[row.createdBy.role] : 'owner' },
    voidedBy: row.voidedBy ? actor(row.voidedBy) : undefined };
}

interface Drawer {
  openingLkr: number;
  expectedLkr: number;
  cashInDrawerLkr: number;
  cashIncomeLkr: number;
  close: { countedLkr: number; carryLkr: number; expectedLkr: number; closedAt: string; closedBy: string } | null;
}
interface ExpenseReply {
  entries: ExpenseRow[];
  cash: Drawer | null;
  totalLkr: number;
  closed: boolean;
  canAdd: boolean;
  canVoid: boolean;
}
interface Summary extends Drawer {
  periodExpenses: ExpenseRow[];
  expenseTotalLkr: number;
  incomeLkr: number;
  completedCount: number;
  paidTotalLkr: number;
  paymentsByStaff: { staffId: string; staffName: string; paidById: string; payerName: string; amountLkr: number }[];
  cashAdjustmentLkr: number;
  nextDay: string;
  nextDayCashLkr: number;
  ownerTakeHomeLkr: number;
  hasPendingVisits: boolean;
  canVerify: boolean;
}

export const useBookeeExpenses = (id: string, date: string, enabled = true) =>
  useFinance<ExpenseReply>(`${finance(id)}/expenses?date=${date}`, Boolean(id) && enabled);

export const useBookeeSummary = (id: string, from: string, to: string, enabled = true) =>
  useFinance<Summary>(`${finance(id)}/summary?from=${from}&to=${to}`, Boolean(id && from && to) && enabled);

interface DailyReport {
  branchId: string;
  name: string;
  date: string;
  income: number;
  expenses: number;
  advances: number;
  salary: number;
  bookings: number;
  bookingCount: number;
}
interface Transaction extends BookingRecord {
  staffId: string | null;
  barberName: string;
  staffArchived: boolean;
  scheduledStartAt?: string;
  date: string;
  completedAt: string;
}
type Report = { daily: DailyReport[]; transactions: Transaction[];
  attendance?: { staffId: string; name: string; userId: string; role: StaffMember['role']; archived: boolean }[] };
export const useBookeeReports = (from: string, to: string, id?: string | null, enabled = true) =>
  useFinance<Report>(`/owner/reports?from=${from}&to=${to}${id ? '&branchId=' + id : ''}`, Boolean(from && to) && enabled);

const totals = () => ({ income: 0, payments: 0, expenses: 0, advances: 0 });
function add(target: FinanceTotals, row: DailyReport) {
  target.income += row.income;
  target.payments += row.salary;
  target.expenses += row.expenses;
  target.advances += row.advances;
}

export function monthlyFinance(report: Report) {
  const total = totals();
  const dates = new Map<string, FinanceTotals>();
  for (const row of report.daily) {
    if (!(row.income || row.salary || row.expenses || row.advances)) continue;
    const day = dates.get(row.date) ?? totals();
    add(day, row);
    add(total, row);
    dates.set(row.date, day);
  }
  return { totals: total, days: [...dates].sort(([a], [b]) => b.localeCompare(a)).map(([date, day]) => ({ date, ...day })) };
}

export function rememberFormerStaff(report: Report, ownerId: string) {
  const formerStaff: Record<string, StaffMember> = {};
  for (const entry of report.attendance ?? []) {
    if (!entry.archived) continue;
    formerStaff[entry.staffId] = {
      id: entry.staffId, ownerId, userId: entry.userId, name: entry.name,
      role: entry.role, phone: '', specialty: '', hasSmartphone: false, inviteStatus: 'NO_PHONE',
      assignedBranchId: null, isFavorite: false, commissionType: 'PERCENT', commissionValue: 0,
    };
  }
  for (const entry of report.transactions) {
    if (!entry.staffId || !entry.staffArchived) continue;
    formerStaff[entry.staffId] = {
      id: entry.staffId, ownerId, userId: entry.barberId ?? undefined, name: entry.barberName,
      role: 'BARBER', phone: '', specialty: '', hasSmartphone: false, inviteStatus: 'NO_PHONE',
      assignedBranchId: entry.branchId, isFavorite: false, commissionType: 'PERCENT', commissionValue: 0,
    };
  }
  if (Object.keys(formerStaff).length) bookeeWorkspace.setState((state) => ({ formerStaff: { ...state.formerStaff, ...formerStaff } }));
}

export function reportBookings(report: Report): SalonBooking[] {
  const state = liveState();
  return report.transactions.map((item) => ({
    ...bookingModel({ ...item, status: 'COMPLETED', startAt: item.scheduledStartAt ?? item.completedAt }, state.staff,
      state.branches.find((branch) => branch.id === item.branchId)),
    barberId: item.staffId ?? item.barberId ?? '', historicalBarberName: item.barberName, historicalBarberArchived: item.staffArchived,
  }));
}

interface WorkdayRow {
  date: string;
  branchId: string;
  branchName: string;
  bookingCount: number;
  pending: number;
  completed: number;
  workSeconds: number | null;
  workDurationIncomplete: boolean;
  incomeLkr: number;
  baseLkr: number;
  bonusLkr: number;
  bonusRate: number;
  paidLkr: number;
  advanceAppliedLkr: number;
  advanceGivenLkr: number;
  dueLkr: number;
  cashDueLkr: number;
  earlierAdvanceLkr: number;
  carriedAdvanceLkr: number;
  alreadyPaidLkr: number;
  paidOff: boolean;
  rule: { type: StaffMember['commissionType']; value: number };
  proposedAdvanceAllocations: { advanceId: string; amountLkr: number }[];
}
interface PayoutRow {
  id: string;
  date: string;
  paidOn?: string;
  branchId: string;
  branchName: string;
  kind: BarberPayoutRecord['type'];
  amountLkr: number;
  paidBy: Actor;
  voidedBy?: Actor;
  advanceAllocations?: { advanceId: string; amountLkr: number }[];
}
interface PayrollHistory {
  staffId: string;
  days: WorkdayRow[];
  payments: PayoutRow[];
  advances: (PayoutRow & { outstanding: number; deductions: { date: string; amountLkr: number }[] })[];
}

function payout(row: PayoutRow, staffId: string): BarberPayoutRecord {
  return { id: row.id, barberId: staffId, amount: row.amountLkr, date: row.date, paidOn: row.paidOn,
    branchId: row.branchId, type: row.kind ?? 'ADVANCE',
    paidBy: { id: row.paidBy.id, name: row.paidBy.name, role: row.paidBy.role === 'MANAGER' ? 'manager' : 'owner' },
    voidedBy: row.voidedBy ? actor(row.voidedBy) : undefined,
    advanceAllocations: row.advanceAllocations?.map(({ advanceId, amountLkr }) => ({ advanceId, amount: amountLkr })),
  };
}

export function useBookeePayroll(staffId: string | undefined, day: string, branchId?: string) {
  return useFinance<PayrollHistory>(
    `/salon/staff/${staffId}/work-history?from=${shiftIsoDate(day, -365)}&to=${day}${branchId ? '&branchId=' + branchId : ''}`,
    Boolean(staffId),
  );
}

export function payrollModel(history: PayrollHistory) {
  const payments = history.payments.map((item) => payout(item, history.staffId));
  const advances = history.advances.map((row) => ({ ...payout(row, history.staffId), remaining: row.outstanding,
    deductions: row.deductions.map(({ date, amountLkr }) => ({ date, amount: amountLkr })) }));
  const branchNames = new Map(history.days.map((row) => [row.branchId, row.branchName]));
  const days: StaffPayBalance[] = history.days.map((row) => {
    const paymentRecords = payments.filter((item) => item.date === row.date && item.branchId === row.branchId && item.type !== 'ADVANCE');
    return {
      date: row.date, income: row.incomeLkr, bookingCount: row.bookingCount, pending: row.pending, completed: row.completed,
      workDuration: { seconds: row.workSeconds, incomplete: row.workDurationIncomplete }, branchIds: [row.branchId],
      base: row.baseLkr, bonus: row.bonusLkr, bonusRate: row.bonusRate, paid: row.paidLkr, rule: row.rule,
      advanceGiven: row.advanceGivenLkr, advanceApplied: row.advanceAppliedLkr, paidOff: row.paidOff,
      paymentRecords, appliedAllocations: paymentRecords.filter((item) => !item.voidedBy).flatMap((item) => item.advanceAllocations ?? []),
      cashDue: row.cashDueLkr, advanceCredit: row.dueLkr - row.cashDueLkr, carriedAdvance: row.carriedAdvanceLkr,
      advanceAllocations: row.proposedAdvanceAllocations.map(({ advanceId, amountLkr }) => ({ advanceId, amount: amountLkr })),
      earlierAdvance: row.earlierAdvanceLkr, alreadyPaid: row.alreadyPaidLkr,
    };
  });
  return { advances, days, branchNames, payments };
}
