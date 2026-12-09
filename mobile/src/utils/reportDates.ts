import type { TranslationKey } from '../i18n/en';
import type { DateFilterKey, SalonBooking } from '../store/mockAppStore';
import { getLocalTodayIso } from './bookingSlots';

const MONTH_SHORT_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function shiftIsoDate(iso: string, days: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function formatIsoDateReadable(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const year = parts[0]!;
  const monthIdx = parseInt(parts[1]!, 10) - 1;
  const day = parseInt(parts[2]!, 10);
  return `${MONTH_SHORT_NAMES[monthIdx] ?? ''} ${day}, ${year}`;
}

export function formatIsoDateShort(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const monthIdx = parseInt(parts[1]!, 10) - 1;
  const day = parseInt(parts[2]!, 10);
  return `${MONTH_SHORT_NAMES[monthIdx] ?? ''} ${day}`;
}

export function getBookingIsoDate(booking: SalonBooking): string {
  if (booking.isoDate) return booking.isoDate;
  if (booking.dateKey === 'TODAY') return getLocalTodayIso();
  if (booking.dateKey === 'YESTERDAY') return '2026-11-22';
  if (booking.dateKey === 'WEEK') return '2026-11-19';
  return '2026-11-12';
}

export function getDateFilterMeta(
  dateKey: DateFilterKey,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
) {
  const todayIso = getLocalTodayIso();
  if (dateKey === 'TODAY') {
    const titleLabel = t('ui.owner.date.today');
    const rangeLabel = formatIsoDateReadable(todayIso);
    return { titleLabel, rangeLabel, combinedLabel: `${titleLabel} (${rangeLabel})`, startIso: todayIso, endIso: todayIso, isRange: false };
  }
  if (dateKey === 'YESTERDAY') {
    const iso = shiftIsoDate(todayIso, -1);
    const titleLabel = t('ui.owner.date.yesterday');
    const rangeLabel = formatIsoDateReadable(iso);
    return { titleLabel, rangeLabel, combinedLabel: `${titleLabel} (${rangeLabel})`, startIso: iso, endIso: iso, isRange: false };
  }
  if (dateKey === 'WEEK' || dateKey === 'MONTH') {
    const days = dateKey === 'WEEK' ? 6 : 29;
    const startIso = shiftIsoDate(todayIso, -days);
    const titleLabel = t(dateKey === 'WEEK' ? 'ui.owner.date.week' : 'ui.owner.date.month');
    const rangeLabel = `${formatIsoDateShort(startIso)} – ${formatIsoDateReadable(todayIso)}`;
    return { titleLabel, rangeLabel, combinedLabel: `${titleLabel} (${rangeLabel})`, startIso, endIso: todayIso, isRange: true };
  }
  if (dateKey.startsWith('RANGE:')) {
    const raw = dateKey.replace('RANGE:', '').split(':');
    const first = raw[0] ?? todayIso;
    const second = raw[1] ?? first;
    const startIso = first <= second ? first : second;
    const endIso = first <= second ? second : first;
    const rangeLabel = `${formatIsoDateReadable(startIso)} – ${formatIsoDateReadable(endIso)}`;
    return { titleLabel: rangeLabel, rangeLabel, combinedLabel: rangeLabel, startIso, endIso, isRange: startIso !== endIso };
  }
  const readable = formatIsoDateReadable(dateKey);
  return { titleLabel: readable, rangeLabel: readable, combinedLabel: readable, startIso: dateKey, endIso: dateKey, isRange: false };
}

export function bookingMatchesDateFilter(
  booking: SalonBooking,
  dateKey: DateFilterKey,
  t: (key: TranslationKey, params?: Record<string, string | number>) => string,
) {
  const { startIso, endIso } = getDateFilterMeta(dateKey, t);
  const bookingIso = getBookingIsoDate(booking);
  return bookingIso >= startIso && bookingIso <= endIso;
}
