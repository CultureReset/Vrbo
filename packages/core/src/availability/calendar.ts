/**
 * Calendar assembly.
 *
 * Merges four sources into the one-row-per-night shape both calendars render:
 * the availability table, the resolved nightly rate, the reservation occupying
 * the night, and the effective minimum stay. Doing this server-side keeps the
 * grid a dumb renderer and guarantees the price a host sees in the calendar is
 * the price the quote engine would charge.
 */

import type { CalendarDate, CalendarNight, Property } from '@vrbo/shared/types';
import { addDays, eachDayInclusive, isWeekendNight, nightsBetween } from '@vrbo/shared/dates';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import { bookings as bookingRepo, properties as propertyRepo, rates as rateRepo } from '@vrbo/db/repositories';

export type CalendarOptions = {
  /** Include guest names on reservation nights. Host-side only. */
  includeGuestNames?: boolean;
};

export function buildCalendar(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  opts: CalendarOptions = {},
  db: Db = defaultDb(),
): CalendarNight[] {
  const property = propertyRepo.findPropertyById(propertyId, db);
  if (!property) return [];

  // Open any nights the seed never created, so scrolling ahead always works.
  rateRepo.ensureAvailabilityRange(propertyId, from, addDays(to, 1), db);

  const availability = rateRepo.availabilityMap(propertyId, from, to, db);
  const rules = rateRepo
    .listRateRulesInRange(propertyId, from, to, db)
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);
  const stayRule = rateRepo.findStayRule(propertyId, db);
  const reservations = bookingRepo.bookingsOverlapping(propertyId, from, addDays(to, 1), db);

  // Index reservations by night once rather than scanning per day.
  const byNight = new Map<CalendarDate, (typeof reservations)[number]>();
  for (const b of reservations) {
    for (const night of eachDayInclusive(b.checkIn, addDays(b.checkOut, -1))) {
      byNight.set(night, b);
    }
  }

  const guestNames = opts.includeGuestNames ? loadGuestNames(reservations.map((b) => b.id), db) : new Map();

  return eachDayInclusive(from, to).map((date) => {
    const day = availability.get(date);
    const booking = byNight.get(date);

    // --- Rate: same layering the quote engine uses ------------------------
    let rate = property.baseNightlyRate;
    let rateSource: CalendarNight['rateSource'] = 'base';
    let rateRuleName: string | null = null;

    for (const rule of rules) {
      if (date < rule.startDate || date > rule.endDate) continue;
      rate = isWeekendNight(date) && rule.weekendRate != null ? rule.weekendRate : rule.nightlyRate;
      rateSource = 'rate_rule';
      rateRuleName = rule.name;
    }
    if (day?.rateOverride != null) {
      rate = day.rateOverride;
      rateSource = 'date_override';
      rateRuleName = null;
    }

    // --- Minimum stay -----------------------------------------------------
    const ruleMin = rules
      .filter((r) => r.minNights != null && date >= r.startDate && date <= r.endDate)
      .reduce((max, r) => Math.max(max, r.minNights!), 0);
    const minNights = Math.max(
      day?.minNightsOverride ?? 0,
      ruleMin,
      stayRule?.minNights ?? 1,
    );

    return {
      date,
      status: day?.status ?? 'available',
      rate,
      rateSource,
      rateRuleName,
      minNights,
      bookingId: booking?.id ?? day?.bookingId ?? null,
      bookingReference: booking?.reference ?? null,
      guestName: booking ? (guestNames.get(booking.id) ?? null) : null,
      note: day?.note ?? null,
      isCheckIn: booking ? booking.checkIn === date : false,
      // The departure night is the last occupied night, not the check-out date.
      isCheckOut: booking ? addDays(booking.checkOut, -1) === date : false,
    };
  });
}

function loadGuestNames(bookingIds: string[], db: Db): Map<string, string> {
  const out = new Map<string, string>();
  for (const id of bookingIds) {
    const guest = bookingRepo.primaryGuest(id, db);
    if (guest) out.set(id, `${guest.firstName} ${guest.lastName}`.trim());
  }
  return out;
}

/**
 * Month-level rollup for the dashboard: occupancy, nights sold and the revenue
 * booked against each month.
 */
export type MonthSummary = {
  month: string;
  nights: number;
  booked: number;
  blocked: number;
  available: number;
  occupancyPct: number;
  revenue: number;
};

export function monthlySummary(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): MonthSummary[] {
  const nights = buildCalendar(propertyId, from, to, {}, db);
  const byMonth = new Map<string, MonthSummary>();

  for (const n of nights) {
    const month = n.date.slice(0, 7);
    let m = byMonth.get(month);
    if (!m) {
      m = { month, nights: 0, booked: 0, blocked: 0, available: 0, occupancyPct: 0, revenue: 0 };
      byMonth.set(month, m);
    }
    m.nights++;
    if (n.status === 'booked') {
      m.booked++;
      m.revenue += n.rate;
    } else if (n.status === 'blocked' || n.status === 'hold') {
      m.blocked++;
    } else {
      m.available++;
    }
  }

  for (const m of byMonth.values()) {
    // Blocked nights are excluded from the denominator: a host who blocks a
    // week for themselves has not failed to sell it.
    const sellable = m.nights - m.blocked;
    m.occupancyPct = sellable > 0 ? Math.round((m.booked / sellable) * 1000) / 10 : 0;
  }

  return [...byMonth.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Portfolio-wide grid: one row per property, for multi-property accounts. */
export function accountCalendar(
  accountId: string,
  from: CalendarDate,
  to: CalendarDate,
  opts: { propertyIds?: string[] } = {},
  db: Db = defaultDb(),
): { property: Property; nights: CalendarNight[] }[] {
  const props = propertyRepo.listPropertiesByAccount(accountId, { propertyIds: opts.propertyIds }, db);
  return props
    .filter((p) => p.status !== 'archived')
    .map((property) => ({
      property,
      nights: buildCalendar(property.id, from, to, { includeGuestNames: true }, db),
    }));
}

/** Next free arrival date at or after `from` that satisfies the minimum stay. */
export function nextAvailableDate(
  propertyId: string,
  from: CalendarDate,
  scanDays = 180,
  db: Db = defaultDb(),
): CalendarDate | null {
  const to = addDays(from, scanDays);
  const nights = buildCalendar(propertyId, from, to, {}, db);
  for (let i = 0; i < nights.length; i++) {
    const need = nights[i].minNights;
    if (i + need > nights.length) break;
    const window = nights.slice(i, i + need);
    if (window.every((n) => n.status === 'available')) return nights[i].date;
  }
  return null;
}

/** Total nights a stay would occupy — thin wrapper kept for call-site clarity. */
export function stayLength(checkIn: CalendarDate, checkOut: CalendarDate): number {
  return nightsBetween(checkIn, checkOut);
}
