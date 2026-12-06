// Time-zone helpers (facility-local hours, TCPA quiet hours, tour slots). Intl only; no dependencies.
import type { BusinessHours, DayKey } from "./types.ts";

export const DAY_KEYS: DayKey[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number; // 0-23
  minute: number;
  weekday: DayKey;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

export function zonedParts(d: Date, tz: string): ZonedParts {
  const p: Record<string, string> = {};
  for (const x of partsFormatter(tz).formatToParts(d)) p[x.type] = x.value;
  return {
    year: +p.year,
    month: +p.month,
    day: +p.day,
    hour: +p.hour % 24,
    minute: +p.minute,
    weekday: p.weekday.toLowerCase().slice(0, 3) as DayKey,
  };
}

/** Minutes east of UTC for `tz` at instant `d`. */
export function offsetMinutes(d: Date, tz: string): number {
  const z = zonedParts(d, tz);
  const asUtc = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute);
  return Math.round((asUtc - Math.floor(d.getTime() / 60000) * 60000) / 60000);
}

/** Wall-clock time in `tz` -> UTC instant (two passes handle DST transitions). */
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let t = guess - offsetMinutes(new Date(guess), tz) * 60000;
  t = guess - offsetMinutes(new Date(t), tz) * 60000;
  return new Date(t);
}

export function hhmm(s: string | undefined | null): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((s ?? "").trim());
  return m ? +m[1] * 60 + +m[2] : null;
}

/** Is local time within [start, end)? Windows may wrap midnight ("19:00"–"07:00"). */
export function inLocalWindow(d: Date, tz: string, start?: string, end?: string): boolean {
  const s = hhmm(start);
  const e = hhmm(end);
  if (s === null || e === null) return false;
  const z = zonedParts(d, tz);
  const now = z.hour * 60 + z.minute;
  return s <= e ? now >= s && now < e : now >= s || now < e;
}

export function isOpen(d: Date, tz: string, hours?: BusinessHours): boolean {
  if (!hours) return false;
  const z = zonedParts(d, tz);
  const today = hours[z.weekday];
  return !!today && inLocalWindow(d, tz, today[0], today[1]);
}

/**
 * TCPA: no non-urgent texts before 8:00 or after 21:00 in the recipient's time zone. Several states
 * (e.g. Florida, Oklahoma, Maryland) end at 20:00, so the outbound engine passes end = "20:00".
 */
export function isQuietHours(d: Date, tz: string, end = "21:00"): boolean {
  return !inLocalWindow(d, tz, "08:00", end);
}

export function localDateISO(d: Date, tz: string): string {
  const z = zonedParts(d, tz);
  return `${z.year}-${String(z.month).padStart(2, "0")}-${String(z.day).padStart(2, "0")}`;
}

export function parseISODate(s: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((s ?? "").trim());
  if (!m) return null;
  const [year, month, day] = [+m[1], +m[2], +m[3]];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? { year, month, day } : null;
}

export function weekdayOfISO(s: string): DayKey | null {
  const p = parseISODate(s);
  return p ? DAY_KEYS[new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay()] : null;
}

export function addDaysISO(s: string, n: number): string {
  const p = parseISODate(s)!;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + n));
  return d.toISOString().slice(0, 10);
}

/** "Tuesday, December 8 at 2:00 PM" / "martes, 8 de diciembre, 14:00". */
export function formatLocal(d: Date, tz: string, lang = "en"): string {
  const es = lang.startsWith("es");
  const date = new Intl.DateTimeFormat(es ? "es-US" : "en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric" })
    .format(d);
  const time = new Intl.DateTimeFormat(es ? "es-US" : "en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(d);
  return es ? `${date}, ${time}` : `${date} at ${time}`;
}

export function formatLocalDate(isoDate: string, lang = "en"): string {
  const p = parseISODate(isoDate);
  if (!p) return isoDate;
  return new Intl.DateTimeFormat(lang.startsWith("es") ? "es-US" : "en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(Date.UTC(p.year, p.month - 1, p.day)));
}
