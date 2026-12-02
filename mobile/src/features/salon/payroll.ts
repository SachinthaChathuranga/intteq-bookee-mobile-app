import type { BarberPayoutRecord, SalonBooking, StaffMember } from '../../store/mockAppStore';
import { getBookingIsoDate } from '../../utils/reportDates';

export interface BonusTier {
  min: number;
  max: number | null;
  rate: number;
}

export const defaultBonusTiers: BonusTier[] = [
  { min: 1000, max: 3000, rate: 3 },
  { min: 3000, max: 4000, rate: 4 },
  { min: 4000, max: 5000, rate: 5 },
];

export const roundMoney = (amount: number) => Math.round(amount * 100) / 100;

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

export function summarizeStaffDay(
  member: StaffMember,
  date: string,
  bookings: SalonBooking[],
  payouts: BarberPayoutRecord[],
  tiers: BonusTier[],
  today: string,
) {
  const entries = bookings.filter((b) => b.barberId === member.id && getBookingIsoDate(b) === date);
  const completed = entries.filter((b) => b.status === 'COMPLETED');
  const records = payouts.filter((p) => p.barberId === member.id && p.date === date);
  const settlement = records.find((p) => p.settlement)?.settlement;
  const paid = roundMoney(records.reduce((sum, p) => sum + p.amount, 0));
  const income = completed.reduce((sum, b) => sum + b.amount, 0);
  const bookingCount = entries.filter((b) => !['CANCELLED', 'REJECTED'].includes(b.status)).length;
  const pending = entries.filter((b) => ['PENDING', 'SUGGESTED', 'APPROVED', 'IN_CHAIR'].includes(b.status)).length;
  const minutes = completed.reduce((sum, b) => sum + b.duration, 0);
  const branchIds = [...new Set([
    ...entries.filter((b) => !['CANCELLED', 'REJECTED'].includes(b.status)).map((b) => b.branchId),
    ...records.map((p) => p.branchId),
  ])];
  if (!branchIds.length && date === today && member.assignedBranchId) branchIds.push(member.assignedBranchId);

  const rule = settlement?.rule ?? { type: member.commissionType, value: member.commissionValue };
  let base = rule.value;
  if (rule.type === 'PERCENT') base = income * base / 100;
  if (rule.type === 'FIXED') base *= completed.length;
  if (rule.type === 'DAILY' && !completed.length &&
    !(member.role === 'RECEPTIONIST' && date === today && member.assignedBranchId)) base = 0;

  const tier = rule.type === 'DAILY' ? findBonusTier(tiers, income) : undefined;
  const serviceTotalChanged = settlement &&
    (income !== settlement.income || completed.length !== settlement.completed);
  if (settlement && (!serviceTotalChanged || rule.type === 'DAILY')) base = settlement.base;
  const bonusRate = settlement?.bonusRate ?? tier?.rate ?? 0;
  const bonus = settlement?.bonus ?? roundMoney(income * bonusRate / 100);
  base = roundMoney(base);
  const paidOff = (Boolean(settlement) || base > 0) && paid >= roundMoney(base + bonus);
  return {
    date, income, bookingCount, pending, minutes, branchIds, base, bonus, bonusRate, paid, rule,
    completed: completed.length, hasSettlement: Boolean(settlement), paidOff,
  };
}

export function amountDue(day: ReturnType<typeof summarizeStaffDay>, includeBonus: boolean) {
  return Math.max(0, roundMoney(day.base + (includeBonus || day.hasSettlement ? day.bonus : 0) - day.paid));
}
