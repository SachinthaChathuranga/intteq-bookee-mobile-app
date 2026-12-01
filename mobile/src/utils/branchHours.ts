import type { SalonBranch } from '../store/mockAppStore';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function minutes(value: string, meridiem: string): number {
  const [hourText, minuteText] = value.split(':');
  const hour = Number(hourText) % 12;
  return (hour + (meridiem.toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(minuteText);
}

/** Returns null when free-form hours cannot be parsed; callers retain the saved status. */
export function isWithinBranchHours(openHours: string, now = new Date()): boolean | null {
  const days = openHours.match(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s*[–-]\s*(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/i);
  const times = openHours.match(/(\d{1,2}:\d{2})\s*(AM|PM)\s*[–-]\s*(\d{1,2}:\d{2})\s*(AM|PM)/i);
  if (!days || !times) return null;
  const startDay = DAYS.indexOf(days[1]!.toLowerCase());
  const endDay = DAYS.indexOf(days[2]!.toLowerCase());
  const today = now.getDay();
  const scheduledDay = startDay <= endDay
    ? today >= startDay && today <= endDay
    : today >= startDay || today <= endDay;
  const current = now.getHours() * 60 + now.getMinutes();
  const start = minutes(times[1]!, times[2]!);
  const end = minutes(times[3]!, times[4]!);
  return scheduledDay && current >= start && current < end;
}

export function branchOpenNow(branch: SalonBranch, now = new Date()): boolean {
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (branch.manualStatusDate === date && branch.manualStatus !== undefined) return branch.manualStatus;
  return isWithinBranchHours(branch.openHours, now) ?? branch.isOpenToday;
}
