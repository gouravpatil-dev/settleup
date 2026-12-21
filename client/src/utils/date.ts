/**
 * Today's date as YYYY-MM-DD in the user's *local* time zone.
 *
 * `new Date().toISOString().slice(0, 10)` gives the UTC date, which is
 * yesterday for anyone east of UTC before their local 05:30 (IST) and
 * was also frozen at module load time, so a tab left open overnight
 * kept defaulting to the previous day. Call this at the moment you
 * need the value instead.
 */
export function todayLocalIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

const dateFormatter = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "2026-03-14" -> "14 Mar 2026". Leaves anything unparseable as-is. */
export function formatDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  return dateFormatter.format(new Date(Number(y), Number(m) - 1, Number(d)));
}
