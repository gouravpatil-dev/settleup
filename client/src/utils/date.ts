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

/**
 * A server timestamp such as "2026-12-21 19:11:02" (SQLite's
 * datetime('now'), which is UTC without a zone marker) as a local
 * date, e.g. "22 Dec 2026" in India after 18:30 UTC. Plain formatDate
 * would show the UTC day.
 */
export function formatTimestampDate(timestamp: string): string {
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(timestamp)
    ? `${timestamp.replace(" ", "T")}Z`
    : timestamp;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? formatDate(timestamp) : dateFormatter.format(date);
}

const timeFormatter = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" });

/** The local time of an ISO timestamp, e.g. "7:05 pm". */
export function formatTime(iso: string): string {
  return timeFormatter.format(new Date(iso));
}
