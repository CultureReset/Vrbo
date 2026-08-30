/**
 * Calendar dates for stays.
 *
 * A booking is not an instant in time — it is a pair of civil dates in the
 * property's own timezone. Storing them as `YYYY-MM-DD` strings avoids the
 * entire class of "the reservation moved a day when the server changed
 * timezone" bugs. All stay maths in this platform goes through here.
 *
 * Convention: check-in is inclusive, check-out is exclusive.
 * A stay 2026-06-01 -> 2026-06-04 occupies nights 06-01, 06-02, 06-03 (3 nights).
 */

export type CalendarDate = string; // 'YYYY-MM-DD'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

export function isCalendarDate(value: unknown): value is CalendarDate {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(t)) return false;
  // Reject overflow like 2026-02-31, which Date.parse would roll forward.
  return toCalendarDate(new Date(t)) === value;
}

export function assertCalendarDate(value: unknown, label = 'date'): CalendarDate {
  if (!isCalendarDate(value)) {
    throw new TypeError(`${label} must be a valid YYYY-MM-DD calendar date, got ${String(value)}`);
  }
  return value;
}

/** Convert a Date to a UTC-based calendar date string. */
export function toCalendarDate(d: Date): CalendarDate {
  return d.toISOString().slice(0, 10);
}

/** Parse a calendar date into a UTC midnight Date, for arithmetic only. */
export function toUTCDate(d: CalendarDate): Date {
  return new Date(`${assertCalendarDate(d)}T00:00:00Z`);
}

export function today(): CalendarDate {
  return toCalendarDate(new Date());
}

export function addDays(d: CalendarDate, days: number): CalendarDate {
  return toCalendarDate(new Date(toUTCDate(d).getTime() + days * MS_PER_DAY));
}

/** Number of nights between check-in (inclusive) and check-out (exclusive). */
export function nightsBetween(from: CalendarDate, to: CalendarDate): number {
  return Math.round((toUTCDate(to).getTime() - toUTCDate(from).getTime()) / MS_PER_DAY);
}

export function compareDates(a: CalendarDate, b: CalendarDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function isBefore(a: CalendarDate, b: CalendarDate): boolean {
  return a < b;
}

export function isAfter(a: CalendarDate, b: CalendarDate): boolean {
  return a > b;
}

export function minDate(a: CalendarDate, b: CalendarDate): CalendarDate {
  return a <= b ? a : b;
}

export function maxDate(a: CalendarDate, b: CalendarDate): CalendarDate {
  return a >= b ? a : b;
}

/**
 * Every night occupied by a stay: check-in inclusive, check-out exclusive.
 * This is the canonical expansion used by availability and pricing.
 */
export function eachNight(from: CalendarDate, to: CalendarDate): CalendarDate[] {
  const n = nightsBetween(from, to);
  if (n < 0) throw new RangeError(`check-out ${to} precedes check-in ${from}`);
  const out: CalendarDate[] = [];
  for (let i = 0; i < n; i++) out.push(addDays(from, i));
  return out;
}

/** Every calendar day in a range, check-out inclusive. Used to render grids. */
export function eachDayInclusive(from: CalendarDate, to: CalendarDate): CalendarDate[] {
  const out: CalendarDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** 0 = Sunday ... 6 = Saturday. */
export function dayOfWeek(d: CalendarDate): number {
  return toUTCDate(d).getUTCDay();
}

export function isWeekendNight(d: CalendarDate): boolean {
  const dow = dayOfWeek(d);
  return dow === 5 || dow === 6; // Friday & Saturday nights
}

/** 1-indexed month, matching seasonal rate rules. */
export function monthOf(d: CalendarDate): number {
  return toUTCDate(d).getUTCMonth() + 1;
}

export function yearOf(d: CalendarDate): number {
  return toUTCDate(d).getUTCFullYear();
}

/** 'YYYY-MM' bucket, used for payout statements and reporting. */
export function monthKey(d: CalendarDate): string {
  return d.slice(0, 7);
}

export function startOfMonth(d: CalendarDate): CalendarDate {
  return `${d.slice(0, 7)}-01`;
}

export function endOfMonth(d: CalendarDate): CalendarDate {
  const dt = toUTCDate(d);
  return toCalendarDate(new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)));
}

export function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** Two half-open ranges overlap if each starts before the other ends. */
export function rangesOverlap(
  aFrom: CalendarDate,
  aTo: CalendarDate,
  bFrom: CalendarDate,
  bTo: CalendarDate,
): boolean {
  return aFrom < bTo && bFrom < aTo;
}

/** Whole days from today until `d`. Negative when in the past. */
export function daysUntil(d: CalendarDate, from: CalendarDate = today()): number {
  return nightsBetween(from, d);
}

export function formatRange(from: CalendarDate, to: CalendarDate, locale = 'en-US'): string {
  const f = toUTCDate(from);
  const t = toUTCDate(to);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', timeZone: 'UTC' });
  const monthDay = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return sameMonth ? `${monthDay.format(f)} – ${day.format(t)}` : `${monthDay.format(f)} – ${monthDay.format(t)}`;
}

export function formatLong(d: CalendarDate, locale = 'en-US'): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(toUTCDate(d));
}

/** Current instant as an ISO timestamp — for audit rows, not for stay dates. */
export function nowISO(): string {
  return new Date().toISOString();
}
