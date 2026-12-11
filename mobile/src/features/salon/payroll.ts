import type { BarberPayoutRecord, CommissionType, SalonBooking, StaffMember } from '../../store/mockAppStore';
import type { TranslationKey } from '../../i18n/en';
import { getBookingIsoDate } from '../../utils/reportDates';

export interface BonusTier {
  min: number;
  max: number | null;
  rate: number;
}

export interface StaffWorkday {
  staffId: string;
  branchId: string;
  date: string;
  attended: boolean;
  rule: { type: CommissionType; value: number };
  bonusEnabled: boolean | undefined;
  bonusRate: number | undefined;
  tiers: BonusTier[];
}

export function staffWorkdayKey(staffId: string, branchId: string, date: string) {
  return `${staffId}:${branchId}:${date}`;
}

export function payWorkdayKey(day: { date: string; branchIds: string[] }) {
  return `${day.date}:${day.branchIds[0] ?? ''}`;
}

export const roundMoney = (amount: number) => Math.round(amount * 100) / 100;

export function isPercentagePay(type: CommissionType) {
  return type === 'PERCENT' || type === 'PER_SERVICE_PERCENT';
}

type BonusTierIssue = 'invalid' | 'overlap' | null;

export function validateBonusTiers(tiers: readonly BonusTier[]): BonusTierIssue[] {
  const issues = tiers.map<BonusTierIssue>(({ min, max, rate }) =>
    Number.isFinite(min) && min >= 0 &&
    (max === null || (Number.isFinite(max) && max > min)) &&
    Number.isFinite(rate) && rate >= 0 && rate <= 100 ? null : 'invalid',
  );

  tiers.forEach((tier, index) => {
    if (issues[index] === 'invalid') return;
    for (let otherIndex = index + 1; otherIndex < tiers.length; otherIndex += 1) {
      if (issues[otherIndex] === 'invalid') continue;
      const other = tiers[otherIndex]!;
      // Ranges can meet at an endpoint. A missing maximum extends indefinitely.
      if (tier.min < (other.max ?? Infinity) && other.min < (tier.max ?? Infinity)) {
        issues[index] = 'overlap';
        issues[otherIndex] = 'overlap';
      }
    }
  });
  return issues;
}

export function findBonusTier(tiers: readonly BonusTier[], income: number): BonusTier | undefined {
  let match: BonusTier | undefined;
  for (const tier of tiers) {
    if (income < tier.min || (tier.max !== null && income > tier.max)) continue;
    // At a shared endpoint, apply the tier that starts there.
    if (!match || tier.min > match.min) match = tier;
  }
  return match;
}

export function summarizeWorkDuration(completed: readonly SalonBooking[]) {
  let elapsed = 0;
  let measured = 0;
  for (const { startedAt, completedAt } of completed) {
    if (startedAt === undefined || completedAt === undefined ||
      !Number.isFinite(startedAt) || !Number.isFinite(completedAt) || completedAt < startedAt) continue;
    elapsed += completedAt - startedAt;
    measured += 1;
  }
  return {
    seconds: measured > 0 || completed.length === 0 ? Math.floor(elapsed / 1000) : null,
    incomplete: measured < completed.length,
  };
}

export function formatWorkDuration(
  { seconds, incomplete }: ReturnType<typeof summarizeWorkDuration>,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
  { showRecordedLabel = true } = {},
) {
  if (seconds === null) return t('ui.payroll.workDurationUnavailable');
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const time = secs === 0 ? t('ui.booking.mins', { mins }) : t('ui.payroll.workDurationMinutesSeconds', { mins, secs });
  return incomplete && showRecordedLabel ? t('ui.payroll.workDurationRecorded', { time }) : time;
}

export function summarizeStaffDay(
  member: StaffMember,
  date: string,
  bookings: SalonBooking[],
  payouts: BarberPayoutRecord[],
  tiers: BonusTier[],
  today: string,
  options?: { branchId: string; recorded?: StaffWorkday; dailyBranch?: string; dayIncome: number },
) {
  const branchId = options?.branchId;
  const recorded = options?.recorded;
  const entries = bookings.filter((booking) => booking.barberId === member.id && getBookingIsoDate(booking) === date &&
    (!branchId || booking.branchId === branchId));
  const completed = entries.filter((booking) => booking.status === 'COMPLETED');
  const paymentHistory = payouts.filter((payout) => payout.barberId === member.id && payout.date === date &&
    (!branchId || payout.branchId === branchId));
  const records = paymentHistory.filter((payout) => !payout.voidedBy);
  const savedSettlement = records.find((payout) => payout.settlement)?.settlement;
  const rateChanged = savedSettlement && recorded &&
    (savedSettlement.rule.type !== recorded.rule.type || savedSettlement.rule.value !== recorded.rule.value);
  const settlement = rateChanged ? undefined : savedSettlement;
  const payments = records.filter((payout) => payout.type !== 'ADVANCE');
  const appliedAllocations = payments.flatMap((payout) => payout.advanceAllocations ?? []);
  const advanceApplied = roundMoney(appliedAllocations.reduce((sum, allocation) => sum + allocation.amount, 0));
  const advanceGiven = roundMoney(records.filter((p) => p.type === 'ADVANCE').reduce((sum, p) => sum + p.amount, 0));
  const paid = roundMoney(payments.reduce((sum, p) => sum + p.amount, advanceApplied));
  const income = completed.reduce((sum, b) => sum + b.amount, 0);
  const bookingCount = entries.filter((b) => !['CANCELLED', 'REJECTED'].includes(b.status)).length;
  const pending = entries.filter((b) => ['PENDING', 'SUGGESTED', 'APPROVED', 'IN_CHAIR'].includes(b.status)).length;
  const workDuration = summarizeWorkDuration(completed);
  const branchIds = [...new Set([
    ...entries.filter((b) => !['CANCELLED', 'REJECTED'].includes(b.status)).map((b) => b.branchId),
    ...records.map((p) => p.branchId),
  ])];
  if (branchId && !branchIds.length) branchIds.push(branchId);
  else if (!branchIds.length && date === today && member.assignedBranchId) branchIds.push(member.assignedBranchId);

  const rule = settlement?.rule ?? recorded?.rule ?? { type: member.commissionType, value: member.commissionValue };
  let base = rule.value;
  if (rule.type === 'PERCENT') base = income * base / 100;
  if (rule.type === 'PER_SERVICE_PERCENT') {
    base = completed.reduce((sum, booking) => sum + roundMoney(booking.amount * rule.value / 100), 0);
  }
  if (rule.type === 'FIXED') base *= completed.length;
  if (rule.type === 'DAILY') {
    const eligible = recorded?.attended || completed.length > 0 ||
      (member.role !== 'BARBER' && member.inviteStatus !== 'PENDING' && date === today && member.assignedBranchId &&
        (!branchId || member.assignedBranchId === branchId));
    if (!eligible || (branchId && options?.dailyBranch !== branchId)) base = 0;
  }

  const bonusEnabled = recorded ? recorded.bonusEnabled : member.bonusEnabled;
  const tier = bonusEnabled === true || (bonusEnabled === undefined && rule.type === 'DAILY')
    ? findBonusTier(recorded?.tiers ?? tiers, options?.dayIncome ?? income) : undefined;
  const serviceTotalChanged = settlement &&
    (income !== settlement.income || completed.length !== settlement.completed);
  if (settlement && (!serviceTotalChanged || rule.type === 'DAILY')) base = settlement.base;
  const legacyRate = bonusEnabled === undefined ? (recorded ? recorded.bonusRate : member.bonusRate) : undefined;
  const bonusSnapshot = recorded ? undefined : settlement;
  const bonusRate = bonusSnapshot?.bonusRate ?? legacyRate ?? tier?.rate ?? 0;
  base = roundMoney(base);
  const bonusBasis = legacyRate === undefined ? income : base;
  const bonus = bonusSnapshot?.bonus ?? roundMoney(bonusBasis * bonusRate / 100);
  const paidOff = (Boolean(settlement) || base + bonus > 0) && paid >= roundMoney(base + bonus);
  return {
    date, income, bookingCount, pending, workDuration, branchIds, base, bonus, bonusRate, paid, rule,
    completed: completed.length, advanceApplied, advanceGiven, appliedAllocations, paidOff, paymentRecords: paymentHistory.filter((record) => record.type !== 'ADVANCE'),
  };
}

export function amountDue(day: ReturnType<typeof summarizeStaffDay>) {
  return Math.max(0, roundMoney(day.base + day.bonus - day.paid));
}

export function summarizeStaffWorkdays(
  member: StaffMember, bookings: SalonBooking[], payouts: BarberPayoutRecord[], tiers: BonusTier[], today: string,
  workdays: Record<string, StaffWorkday> = {},
) {
  const dates = new Map<string, Set<string>>();
  const dailyBranchByDate = new Map<string, string>();
  const incomeByDate = new Map<string, number>();
  const add = (date: string, branchId: string) => {
    if (date > today) return;
    const branches = dates.get(date) ?? new Set<string>();
    branches.add(branchId);
    dates.set(date, branches);
  };

  for (const workday of Object.values(workdays)) {
    if (workday.staffId !== member.id) continue;
    add(workday.date, workday.branchId);
    if (workday.attended && !dailyBranchByDate.has(workday.date)) dailyBranchByDate.set(workday.date, workday.branchId);
  }
  const completed = bookings.filter((booking) => booking.barberId === member.id && booking.status === 'COMPLETED')
    .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0));
  for (const booking of completed) {
    const date = getBookingIsoDate(booking);
    add(date, booking.branchId);
    incomeByDate.set(date, roundMoney((incomeByDate.get(date) ?? 0) + booking.amount));
    if (!dailyBranchByDate.has(date)) dailyBranchByDate.set(date, booking.branchId);
  }
  for (const payout of payouts) {
    if (payout.barberId !== member.id) continue;
    add(payout.date, payout.branchId);
    if (!payout.voidedBy && payout.settlement?.rule.type === 'DAILY' && payout.settlement.base > 0) {
      dailyBranchByDate.set(payout.date, payout.branchId);
    }
  }
  if (member.assignedBranchId) {
    add(today, member.assignedBranchId);
    if (!dailyBranchByDate.has(today)) dailyBranchByDate.set(today, member.assignedBranchId);
  }

  return [...dates].sort(([first], [second]) => first.localeCompare(second)).flatMap(([date, branches]) =>
    [...branches].map((branchId) => summarizeStaffDay(member, date, bookings, payouts, tiers, today, {
      branchId, recorded: workdays[staffWorkdayKey(member.id, branchId, date)], dailyBranch: dailyBranchByDate.get(date), dayIncome: incomeByDate.get(date) ?? 0,
    })));
}

export function getStaffAdvances(staffId: string, payouts: BarberPayoutRecord[], throughDate: string) {
  const staffPayouts = payouts.filter((payout) => payout.barberId === staffId);
  const allocated = new Map<string, { date: string; amount: number }[]>();
  for (const payout of staffPayouts) {
    if (payout.voidedBy) continue;
    for (const { advanceId, amount } of payout.advanceAllocations ?? []) {
      const deductions = allocated.get(advanceId) ?? [];
      deductions.push({ date: payout.date, amount });
      allocated.set(advanceId, deductions);
    }
  }
  return staffPayouts.filter((payout) => payout.type === 'ADVANCE' && payout.date <= throughDate).reverse()
    .sort((first, second) => first.date.localeCompare(second.date))
    .map((payout) => {
      const deductions = (allocated.get(payout.id) ?? []).sort((first, second) => first.date.localeCompare(second.date));
      const remaining = payout.voidedBy ? 0 : Math.max(0, roundMoney(payout.amount - deductions.reduce((sum, deduction) => sum + deduction.amount, 0)));
      return { ...payout, deductions, remaining };
    });
}

export function getStaffPayBalances(
  days: ReturnType<typeof summarizeStaffDay>[],
  advances: ReturnType<typeof getStaffAdvances>,
) {
  const remaining = new Map(advances.map((advance) => [advance.id, advance.remaining]));
  const datesByAdvance = new Map(advances.map((advance) => [advance.id, advance.date]));
  let carriedAdvance = 0;
  return [...days].sort((first, second) => first.date.localeCompare(second.date)).map((day) => {
    const due = amountDue(day);
    let amount = due;
    const advanceAllocations: NonNullable<BarberPayoutRecord['advanceAllocations']> = [];
    for (const advance of advances) {
      if (advance.date > day.date || amount === 0) break;
      const contribution = Math.min(amount, remaining.get(advance.id) ?? 0);
      if (!contribution) continue;
      advanceAllocations.push({ advanceId: advance.id, amount: contribution });
      remaining.set(advance.id, roundMoney((remaining.get(advance.id) ?? 0) - contribution));
      amount = roundMoney(amount - contribution);
    }
    const advanceCredit = roundMoney(due - amount);
    carriedAdvance = Math.max(0, roundMoney(carriedAdvance + day.advanceGiven - day.advanceApplied - advanceCredit));
    const earlierAdvance = [...day.appliedAllocations, ...advanceAllocations].reduce((sum, allocation) =>
      (datesByAdvance.get(allocation.advanceId) ?? day.date) < day.date ? sum + allocation.amount : sum, 0);
    return {
      ...day,
      cashDue: amount,
      advanceCredit,
      advanceAllocations,
      carriedAdvance,
      earlierAdvance: roundMoney(earlierAdvance),
      alreadyPaid: roundMoney(day.paid - day.advanceApplied + day.advanceGiven + earlierAdvance),
    };
  });
}

export type StaffPayBalance = ReturnType<typeof getStaffPayBalances>[number];

export function canSettleStaffBalance(day: StaffPayBalance) {
  return amountDue(day) > 0 && day.pending === 0 && Boolean(day.branchIds[0]);
}

export function planStaffPayments(balances: StaffPayBalance[], selections: string[]) {
  const eligible = balances.filter(canSettleStaffBalance);
  const selected = new Set<StaffPayBalance>();
  for (const selection of selections) {
    const matches = eligible.filter((day) => payWorkdayKey(day) === selection || day.date === selection);
    if (!matches.length) return [];
    matches.forEach((day) => selected.add(day));
  }
  const lastSelected = Math.max(-1, ...[...selected].map((day) => eligible.indexOf(day)));
  return eligible.filter((day, index) => selected.has(day) ||
    (index < lastSelected && day.cashDue === 0 && day.advanceCredit > 0));
}
