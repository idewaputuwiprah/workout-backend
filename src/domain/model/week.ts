const MS_PER_DAY = 86_400_000;
const WINDOW_PAST_DAYS = 56;
const WINDOW_FUTURE_DAYS = 14;

/**
 * Returns true iff `s` is a valid calendar date in `YYYY-MM-DD` and a Monday (UTC).
 */
export function isIsoMonday(s: string): boolean {
  const d = new Date(`${s}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    !Number.isNaN(d.getTime()) &&
    d.toISOString().slice(0, 10) === s &&
    d.getUTCDay() === 1
  );
}

/**
 * Returns true iff `weekStart` (assumed valid ISO date) is within
 * `[todayUTC - 56d, todayUTC + 14d]`.
 */
export function isWithinProgressWindow(weekStart: string, now = new Date()): boolean {
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const weekStartMs = Date.parse(`${weekStart}T00:00:00Z`);
  const diffDays = (weekStartMs - todayUtcMs) / MS_PER_DAY;
  return diffDays >= -WINDOW_PAST_DAYS && diffDays <= WINDOW_FUTURE_DAYS;
}

/**
 * Returns the ISO Monday (`YYYY-MM-DD`, UTC) of the week containing `now`.
 */
export function mondayOfToday(now = new Date()): string {
  const utcDay = now.getUTCDay();
  const diffToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + diffToMonday));
  return d.toISOString().slice(0, 10);
}
