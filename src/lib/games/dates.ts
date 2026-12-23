/**
 * Calendar helpers for play dates. Dates are plain "YYYY-MM-DD" strings (a league night, not an instant),
 * worked out in UTC so time zones and daylight saving never shift a day.
 */

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isDate(s: string): boolean {
  if (!DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(date: string, days: number): string {
  if (!isDate(date)) throw new Error(`Not a date: ${date}`);
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The Monday of a date's week: calendar weeks run Monday to Sunday. */
export const mondayOf = (date: string) => addDays(date, -((weekday(date) + 6) % 7));

/**
 * The next `count` play dates from `start`, every `everyDays` days (7 = weekly), skipping blackout dates.
 * A skipped night pushes the rest of the season back a week rather than doubling up.
 */
export function playDates(start: string, count: number, blackouts: string[] = [], everyDays = 7): string[] {
  if (!isDate(start)) throw new Error(`Not a date: ${start}`);
  if (!Number.isInteger(everyDays) || everyDays < 1) throw new Error("Days between nights must be 1 or more.");
  const skip = new Set(blackouts);
  const out: string[] = [];
  let d = start;
  // A season can't be all blackouts: give up after a generous number of tries
  for (let tries = 0; out.length < count && tries < count + skip.size + 1; tries++) {
    if (!skip.has(d)) out.push(d);
    d = addDays(d, everyDays);
  }
  return out;
}

/** "19:00" → "7:00 PM" */
export const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
