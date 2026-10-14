// Newsroom time helpers for America/Los_Angeles, backed by the runtime's IANA
// time zone database (Intl). Source timestamps are never modified; these
// helpers only compute day boundaries and display strings.

export const NEWSROOM_TZ = "America/Los_Angeles";

/** A Pacific calendar day as "YYYY-MM-DD". */
export type Ymd = string;

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: NEWSROOM_TZ,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const abbrFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: NEWSROOM_TZ,
  timeZoneName: "short",
});

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClock(instant: Date): WallClock {
  const out: Record<string, number> = {};
  for (const p of partsFormatter.formatToParts(instant)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour,
    minute: out.minute,
    second: out.second,
  };
}

/** Pacific UTC offset in minutes at [instant] (-420 for PDT, -480 for PST). */
export function offsetMinutes(instant: Date): number {
  const w = wallClock(instant);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  const truncated = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((asUtc - truncated) / 60000);
}

const two = (v: number) => String(v).padStart(2, "0");

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidYmd(value: string | null | undefined): value is Ymd {
  if (!value) return false;
  const m = YMD_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

function parseYmd(ymd: Ymd): [number, number, number] {
  const m = YMD_RE.exec(ymd);
  if (!m) throw new RangeError(`Invalid Pacific day: ${ymd}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** The Pacific calendar day containing [instant]. */
export function pacificYmd(instant: Date): Ymd {
  const w = wallClock(instant);
  return `${w.year}-${two(w.month)}-${two(w.day)}`;
}

/** [ymd] shifted by [days] calendar days. */
export function addDays(ymd: Ymd, days: number): Ymd {
  const [y, m, d] = parseYmd(ymd);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${two(t.getUTCMonth() + 1)}-${two(t.getUTCDate())}`;
}

/**
 * The UTC instant of 00:00 Pacific on [ymd]. Pacific DST transitions happen
 * at 02:00 local, so midnight always exists exactly once.
 */
export function pacificMidnight(ymd: Ymd): Date {
  const [y, m, d] = parseYmd(ymd);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMinutes(new Date(guess)) * 60000;
  // Re-evaluate the offset at the candidate instant in case the guess sat on
  // the other side of a transition.
  t = guess - offsetMinutes(new Date(t)) * 60000;
  return new Date(t);
}

/** Half-open [start, end) UTC bounds of the Pacific day [ymd]. */
export function pacificDayBounds(ymd: Ymd): { start: Date; end: Date } {
  return { start: pacificMidnight(ymd), end: pacificMidnight(addDays(ymd, 1)) };
}

/** "PDT" or "PST" at [instant]. */
export function tzAbbreviation(instant: Date): string {
  const part = abbrFormatter.formatToParts(instant).find((p) => p.type === "timeZoneName");
  return part?.value ?? "PT";
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "14:05:09" in Pacific time. */
export function formatTime(instant: Date): string {
  const w = wallClock(instant);
  return `${two(w.hour)}:${two(w.minute)}:${two(w.second)}`;
}

function clock12(w: WallClock, seconds: boolean): string {
  const h = w.hour % 12 === 0 ? 12 : w.hour % 12;
  return `${h}:${two(w.minute)}${seconds ? `:${two(w.second)}` : ""} ${w.hour < 12 ? "AM" : "PM"}`;
}

/** "2:03 PM" in Pacific time. */
export function formatClock(instant: Date): string {
  return clock12(wallClock(instant), false);
}

/** "2:03:09 PM" in Pacific time. */
export function formatClockSeconds(instant: Date): string {
  return clock12(wallClock(instant), true);
}

/** "Oct 7, 2:03 PM" in Pacific time. */
export function formatDateClock(instant: Date): string {
  const w = wallClock(instant);
  return `${MONTHS[w.month - 1]} ${w.day}, ${clock12(w, false)}`;
}

/** "1h 22m ago", "4m ago", "just now", or "in 5m" for a future instant. */
export function formatAgo(instant: Date, now: Date): string {
  const diff = now.getTime() - instant.getTime();
  const mins = Math.floor(Math.abs(diff) / 60000);
  if (mins < 1) return "just now";
  const days = Math.floor(mins / 1440);
  const hours = Math.floor((mins % 1440) / 60);
  const rest = mins % 60;
  const span = days > 0 ? `${days}d ${hours}h` : hours > 0 ? `${hours}h ${rest}m` : `${rest}m`;
  return diff >= 0 ? `${span} ago` : `in ${span}`;
}

/** "Oct 7, 14:05" in Pacific time. */
export function formatDateTime(instant: Date): string {
  const w = wallClock(instant);
  return `${MONTHS[w.month - 1]} ${w.day}, ${two(w.hour)}:${two(w.minute)}`;
}

/** "Oct 7, 2026, 14:05:09 PDT" in Pacific time. */
export function formatFull(instant: Date): string {
  const w = wallClock(instant);
  return `${MONTHS[w.month - 1]} ${w.day}, ${w.year}, ${two(w.hour)}:${two(w.minute)}:${two(w.second)} ${tzAbbreviation(instant)}`;
}

/** "Thu, Oct 8, 2026" for a Pacific day. */
export function dayLabel(ymd: Ymd): string {
  const [y, m, d] = parseYmd(ymd);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[weekday]}, ${MONTHS[m - 1]} ${d}, ${y}`;
}

/** Zone abbreviation in effect for most of [ymd] (evaluated at local noon). */
export function dayTzAbbreviation(ymd: Ymd): string {
  return tzAbbreviation(new Date(pacificMidnight(ymd).getTime() + 12 * 3600 * 1000));
}
