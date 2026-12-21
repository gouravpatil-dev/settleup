const monthFormatter = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit" });
const longMonthFormatter = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" });

function parseMonth(month: string): Date | null {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, 1) : null;
}

/** "2026-09" -> "Sep 26" (axis label). Leaves anything unparseable as-is. */
export function formatMonthShort(month: string): string {
  const d = parseMonth(month);
  return d ? monthFormatter.format(d) : month;
}

/** "2026-09" -> "September 2026" (tooltips, tables). */
export function formatMonthLong(month: string): string {
  const d = parseMonth(month);
  return d ? longMonthFormatter.format(d) : month;
}

/**
 * Share of a total as a whole-number percentage for labels. A non-zero
 * part that would round to 0% shows as "<1%" so it never looks empty.
 */
export function formatPercent(part: number, total: number): string {
  if (total <= 0 || part <= 0) return "0%";
  const pct = (part / total) * 100;
  if (pct < 1) return "<1%";
  return `${Math.round(pct)}%`;
}

/**
 * Bar length as a percentage of the largest value. Any non-zero value
 * gets at least a sliver (2%) so it stays visible and hoverable.
 */
export function barWidth(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.max(2, (value / max) * 100);
}
