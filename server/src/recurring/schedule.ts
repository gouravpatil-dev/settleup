import type { RecurringFrequency } from "../types/domain.js";

/**
 * Pure date maths for recurring expenses. Dates are plain
 * "YYYY-MM-DD" strings (the same format as expense dates), handled in
 * UTC so the server's own time zone can never shift a day.
 */

function parse(date: string): { y: number; m: number; d: number } {
  const [y, m, d] = date.split("-").map(Number);
  return { y, m, d };
}

function format(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function addMonthsClamped(start: string, months: number): string {
  const { y, m, d } = parse(start);
  const monthIndex = m - 1 + months;
  const year = y + Math.floor(monthIndex / 12);
  const month = (((monthIndex % 12) + 12) % 12) + 1;
  return format(year, month, Math.min(d, daysInMonth(year, month)));
}

function addDays(start: string, days: number): string {
  const { y, m, d } = parse(start);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return format(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/**
 * The date of occurrence `n` (0 = the start date). Always computed
 * from the start date rather than from the previous occurrence, so a
 * monthly expense on the 31st lands on Feb 28/29 and then goes back to
 * the 31st in March, and a yearly one on Feb 29 comes back every leap
 * year instead of drifting to the 28th for good.
 */
export function occurrenceDate(
  startDate: string,
  frequency: RecurringFrequency,
  interval: number,
  n: number
): string {
  switch (frequency) {
    case "weekly":
      return addDays(startDate, 7 * interval * n);
    case "monthly":
      return addMonthsClamped(startDate, interval * n);
    case "yearly":
      return addMonthsClamped(startDate, 12 * interval * n);
  }
}

/** The next occurrence after `generated` have been created, or null if the schedule has ended. */
export function nextOccurrence(
  schedule: { startDate: string; frequency: RecurringFrequency; interval: number; endDate: string | null },
  generated: number
): string | null {
  const date = occurrenceDate(schedule.startDate, schedule.frequency, schedule.interval, generated);
  if (schedule.endDate && date > schedule.endDate) return null;
  return date;
}

/** Today's calendar date in the given IANA time zone, as YYYY-MM-DD. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function shiftDays(date: string, days: number): string {
  return addDays(date, days);
}
