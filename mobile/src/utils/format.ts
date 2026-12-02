/** Formats a numeric amount into LKR currency representation according to SPEC §2.4 (Rs. 500). */
export function formatCurrency(amount: number): string {
  return `Rs. ${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

/** Formats duration minutes into human-readable format like '30 min', '1h', or '1h 30m'. */
export function formatDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMins = minutes % 60;
  if (remainingMins === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${remainingMins}m`;
}

export function normalizeDigits(value: string): string {
  const digits = value.replace(/\D/g, '');
  return digits.startsWith('94') && digits.length === 11 ? '0' + digits.slice(2) : digits;
}

