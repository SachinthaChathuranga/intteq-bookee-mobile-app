import type { TranslationKey } from '../i18n/en';
import type { SalonBranch } from '../store/mockAppStore';
import { getLocalTodayIso, parseTimeSlotToMinutes } from './bookingSlots';

export interface BranchHoursDay {
  dayOfWeek: number;
  openMinute: number;
  closeMinute: number;
  isClosed: boolean;
}

export interface BranchHoursWindow {
  start: number;
  end: number;
}

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export const branchWeekdays = [1, 2, 3, 4, 5, 6, 0] as const;
const shortDayNames = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const dayMinutes = 24 * 60;
const fallbackBookingHours: BranchHoursWindow[] = [{ start: 9 * 60, end: 21 * 60 }];

function parseLegacySchedule(openHours: string): BranchHoursDay[] | null {
  const days = openHours.match(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s*[–—-]\s*(Sun|Mon|Tue|Wed|Thu|Fri|Sat)/i);
  const hours = openHours.match(/\b(1[0-2]|0?[1-9]):([0-5]\d)\s*(AM|PM)\s*[–—-]\s*(1[0-2]|0?[1-9]):([0-5]\d)\s*(AM|PM)\b/i);
  if (!days || !hours) return null;
  const startDay = shortDayNames.indexOf(days[1]!.toLowerCase());
  const endDay = shortDayNames.indexOf(days[2]!.toLowerCase());
  const openMinute = parseTimeSlotToMinutes(`${hours[1]}:${hours[2]} ${hours[3]}`);
  const closeMinute = parseTimeSlotToMinutes(`${hours[4]}:${hours[5]} ${hours[6]}`);
  if (openMinute === closeMinute) return null;
  return branchWeekdays.map((dayOfWeek) => ({
    dayOfWeek, openMinute, closeMinute,
    isClosed: startDay <= endDay
      ? dayOfWeek < startDay || dayOfWeek > endDay
      : dayOfWeek < startDay && dayOfWeek > endDay,
  }));
}

function getSchedule(branch: Pick<SalonBranch, 'workingHours' | 'openHours'>) {
  return branch.workingHours ?? parseLegacySchedule(branch.openHours);
}

export function getEditableBranchHours(branch: Pick<SalonBranch, 'workingHours' | 'openHours'>): BranchHoursDay[] {
  const schedule = getSchedule(branch);
  return branchWeekdays.map((dayOfWeek) => ({
    ...(schedule?.find((item) => item.dayOfWeek === dayOfWeek) ??
      { dayOfWeek, openMinute: 9 * 60, closeMinute: 20 * 60, isClosed: false }),
  }));
}

export function isValidBranchHours(schedule: BranchHoursDay[]) {
  return schedule.length === 7 && new Set(schedule.map((day) => day.dayOfWeek)).size === 7 &&
    schedule.every(({ dayOfWeek, openMinute, closeMinute, isClosed }) =>
      Number.isInteger(dayOfWeek) && dayOfWeek >= 0 && dayOfWeek < 7 &&
      typeof isClosed === 'boolean' &&
      [openMinute, closeMinute].every((time) => Number.isInteger(time) && time >= 0 && time < dayMinutes) &&
      (isClosed || openMinute !== closeMinute));
}

function dayWindows(schedule: BranchHoursDay[], dayOfWeek: number): BranchHoursWindow[] {
  const previous = schedule.find((day) => day.dayOfWeek === (dayOfWeek + 6) % 7);
  const current = schedule.find((day) => day.dayOfWeek === dayOfWeek);
  const overnightEnd = previous && !previous.isClosed && previous.closeMinute < previous.openMinute
    ? previous.closeMinute : 0;
  if (!current || current.isClosed) return overnightEnd > 0 ? [{ start: 0, end: overnightEnd }] : [];

  const { openMinute, closeMinute } = current;
  const end = closeMinute < openMinute ? closeMinute + dayMinutes : closeMinute;
  if (overnightEnd >= openMinute) return [{ start: 0, end: Math.max(end, overnightEnd) }];
  return overnightEnd > 0 ? [{ start: 0, end: overnightEnd }, { start: openMinute, end }] : [{ start: openMinute, end }];
}

function isOpenDuring(windows: BranchHoursWindow[], now: Date) {
  const current = now.getHours() * 60 + now.getMinutes();
  return windows.some(({ start, end }) => current >= start && current < end);
}

/** Older branch records fall back to their saved status if their hours cannot be read. */
export function isWithinBranchHours(openHours: string, now = new Date()): boolean | null {
  const schedule = parseLegacySchedule(openHours);
  return schedule ? isOpenDuring(dayWindows(schedule, now.getDay()), now) : null;
}

function branchClock(now: Date, timeZone?: string) {
  if (!timeZone) return { date: getLocalTodayIso(now), day: now.getDay(), minute: now.getHours() * 60 + now.getMinutes() };
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: `${fields.year}-${fields.month}-${fields.day}`, day: shortDayNames.indexOf(fields.weekday!.toLowerCase()),
    minute: Number(fields.hour) * 60 + Number(fields.minute) };
}

export function branchOpenNow(branch: SalonBranch, now = new Date()): boolean {
  if (branch.archived) return false;
  const { date, day, minute } = branchClock(now, branch.timeZone);
  if (branch.manualStatusDate === date && branch.manualStatus !== undefined) return branch.manualStatus;
  const schedule = getSchedule(branch);
  return schedule ? dayWindows(schedule, day).some(({ start, end }) => minute >= start && minute < end) : branch.isOpenToday;
}

export function getBranchBookingWindows(branch: SalonBranch, now = new Date()): BranchHoursWindow[] {
  const { date, day } = branchClock(now, branch.timeZone);
  const override = branch.manualStatusDate === date ? branch.manualStatus : undefined;
  if (branch.archived || branch.onlineBookingsPaused || branch.cashierClosed || override === false) return [];
  const schedule = getSchedule(branch);
  if (!schedule) return fallbackBookingHours;
  const windows = dayWindows(schedule, day);
  return windows.length || override !== true || branch.timeZone ? windows : fallbackBookingHours;
}

export function canRequestOnlineBooking(branch: SalonBranch, now = new Date()): boolean {
  const { minute: current } = branchClock(now, branch.timeZone);
  return getBranchBookingWindows(branch, now).some(({ end }) => current < end);
}

export function formatBranchClockTime(minutes: number, t: Translate) {
  const hour = Math.floor(minutes / 60);
  const minute = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 || 12}:${minute} ${t(hour >= 12 ? 'branch.hours.pm' : 'branch.hours.am')}`;
}

export function formatBranchHours(branch: Pick<SalonBranch, 'workingHours' | 'openHours'>, t: Translate) {
  const schedule = getSchedule(branch);
  if (!schedule) return branch.openHours;
  const groups: { first: number; last: number; hours: BranchHoursDay }[] = [];
  for (const day of branchWeekdays) {
    const hours = schedule.find((item) => item.dayOfWeek === day);
    if (!hours) continue;
    const last = groups[groups.length - 1];
    if (last && last.hours.isClosed === hours.isClosed &&
      (hours.isClosed || (last.hours.openMinute === hours.openMinute && last.hours.closeMinute === hours.closeMinute))) {
      last.last = day;
    } else {
      groups.push({ first: day, last: day, hours });
    }
  }
  return groups.map(({ first, last, hours }) => {
    const days = first === last ? t(`day.short.${first}` as TranslationKey)
      : `${t(`day.short.${first}` as TranslationKey)} – ${t(`day.short.${last}` as TranslationKey)}`;
    if (hours.isClosed) return `${days} · ${t('branch.closed')}`;
    const times = `${formatBranchClockTime(hours.openMinute, t)} – ${formatBranchClockTime(hours.closeMinute, t)}`;
    return `${days} · ${times}${hours.closeMinute < hours.openMinute ? ` (${t('branch.hours.nextDay')})` : ''}`;
  }).join('\n');
}
