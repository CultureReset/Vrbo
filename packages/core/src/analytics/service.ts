/**
 * Performance analytics for the partner dashboard.
 *
 * Occupancy deliberately excludes host-blocked nights from the denominator: a
 * week the owner kept for themselves is not a week they failed to sell, and
 * counting it as such makes the number useless for pricing decisions.
 */

import type { CalendarDate } from '@vrbo/shared/types';
import { addDays, monthKey, today } from '@vrbo/shared/dates';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  bookings as bookingRepo,
  properties as propertyRepo,
  rates as rateRepo,
} from '@vrbo/db/repositories';

export type PerformanceWindow = { from: CalendarDate; to: CalendarDate };

export type PropertyPerformance = {
  propertyId: string;
  title: string;
  reference: string;
  nightsAvailable: number;
  nightsBooked: number;
  nightsBlocked: number;
  occupancyPct: number;
  revenue: number;
  hostPayout: number;
  bookings: number;
  averageNightly: number;
  /** Revenue per available night — the metric that survives comparison. */
  revPAN: number;
  ratingAvg: number | null;
  ratingCount: number;
};

export function propertyPerformance(
  propertyId: string,
  window: PerformanceWindow,
  db: Db = defaultDb(),
): PropertyPerformance | null {
  const property = propertyRepo.findPropertyById(propertyId, db);
  if (!property) return null;

  const days = rateRepo.listAvailability(propertyId, window.from, window.to, db);
  const nightsBooked = days.filter((d) => d.status === 'booked').length;
  const nightsBlocked = days.filter((d) => d.status === 'blocked' || d.status === 'hold').length;
  const sellable = days.length - nightsBlocked;

  const totals = bookingRepo.bookingTotals(
    {
      propertyId,
      statuses: ['confirmed', 'checked_in', 'completed'],
      from: window.from,
      to: window.to,
    },
    db,
  );

  return {
    propertyId,
    title: property.title,
    reference: property.reference,
    nightsAvailable: sellable,
    nightsBooked,
    nightsBlocked,
    occupancyPct: sellable > 0 ? round1((nightsBooked / sellable) * 100) : 0,
    revenue: totals.grossRevenue,
    hostPayout: totals.netPayout,
    bookings: totals.count,
    averageNightly: totals.nights > 0 ? Math.round(totals.grossRevenue / totals.nights) : 0,
    revPAN: sellable > 0 ? Math.round(totals.grossRevenue / sellable) : 0,
    ratingAvg: property.ratingAvg,
    ratingCount: property.ratingCount,
  };
}

export type AccountDashboard = {
  window: PerformanceWindow;
  totals: {
    revenue: number;
    hostPayout: number;
    bookings: number;
    nightsBooked: number;
    occupancyPct: number;
    averageNightly: number;
  };
  byProperty: PropertyPerformance[];
  byMonth: { month: string; gross: number; net: number; bookings: number }[];
  /** Reservations arriving in the next seven days. */
  arrivingSoon: number;
  pendingRequests: number;
  unreadMessages: number;
};

export function accountDashboard(
  accountId: string,
  window: PerformanceWindow = defaultWindow(),
  opts: { propertyIds?: string[] } = {},
  db: Db = defaultDb(),
): AccountDashboard {
  const props = propertyRepo
    .listPropertiesByAccount(accountId, { propertyIds: opts.propertyIds }, db)
    .filter((p) => p.status !== 'archived');

  const byProperty = props
    .map((p) => propertyPerformance(p.id, window, db))
    .filter((p): p is PropertyPerformance => p !== null);

  const revenue = byProperty.reduce((s, p) => s + p.revenue, 0);
  const hostPayout = byProperty.reduce((s, p) => s + p.hostPayout, 0);
  const bookings = byProperty.reduce((s, p) => s + p.bookings, 0);
  const nightsBooked = byProperty.reduce((s, p) => s + p.nightsBooked, 0);
  const sellable = byProperty.reduce((s, p) => s + p.nightsAvailable, 0);

  const arrivingSoon = bookingRepo.countBookings(
    { accountId, statuses: ['confirmed'], from: today(), to: addDays(today(), 7) },
    db,
  );
  const pending = bookingRepo.countBookings({ accountId, statuses: ['pending'] }, db);
  const unread =
    db.get<{ n: number | null }>('SELECT SUM(host_unread) AS n FROM conversations WHERE account_id = ?', [
      accountId,
    ])?.n ?? 0;

  return {
    window,
    totals: {
      revenue,
      hostPayout,
      bookings,
      nightsBooked,
      occupancyPct: sellable > 0 ? round1((nightsBooked / sellable) * 100) : 0,
      averageNightly: nightsBooked > 0 ? Math.round(revenue / nightsBooked) : 0,
    },
    byProperty: byProperty.sort((a, b) => b.revenue - a.revenue),
    byMonth: bookingRepo.revenueByMonth(accountId, window.from, window.to, db),
    arrivingSoon,
    pendingRequests: pending,
    unreadMessages: unread,
  };
}

/**
 * Pace against the same window a year earlier — the comparison hosts actually
 * make when deciding whether to move prices.
 */
export type PaceComparison = {
  thisYear: { revenue: number; bookings: number; nights: number };
  lastYear: { revenue: number; bookings: number; nights: number };
  revenueChangePct: number | null;
};

export function pacing(
  accountId: string,
  window: PerformanceWindow = defaultWindow(),
  db: Db = defaultDb(),
): PaceComparison {
  const statuses = ['confirmed', 'checked_in', 'completed'] as const;
  const now = bookingRepo.bookingTotals(
    { accountId, statuses: [...statuses], from: window.from, to: window.to },
    db,
  );
  const prior = bookingRepo.bookingTotals(
    {
      accountId,
      statuses: [...statuses],
      from: shiftYear(window.from, -1),
      to: shiftYear(window.to, -1),
    },
    db,
  );

  return {
    thisYear: { revenue: now.grossRevenue, bookings: now.count, nights: now.nights },
    lastYear: { revenue: prior.grossRevenue, bookings: prior.count, nights: prior.nights },
    revenueChangePct:
      prior.grossRevenue > 0
        ? round1(((now.grossRevenue - prior.grossRevenue) / prior.grossRevenue) * 100)
        : null,
  };
}

/** Marketplace-wide numbers for the admin console. */
export type PlatformStats = {
  users: number;
  accounts: number;
  publishedListings: number;
  bookings: { total: number; pending: number; confirmed: number; cancelled: number };
  grossBookingValue: number;
  commissionEarned: number;
  averageNightly: number;
  topDestinations: { city: string; region: string; listings: number }[];
};

export function platformStats(db: Db = defaultDb()): PlatformStats {
  const count = (sql: string, params: (string | number)[] = []) =>
    db.get<{ n: number }>(sql, params)?.n ?? 0;

  const money = db.get<{ gross: number | null; commission: number | null; nights: number | null }>(
    `SELECT SUM(total) AS gross, SUM(commission) AS commission, SUM(nights) AS nights
       FROM bookings WHERE status IN ('confirmed','checked_in','completed')`,
  );

  return {
    users: count('SELECT COUNT(*) AS n FROM users'),
    accounts: count('SELECT COUNT(*) AS n FROM accounts'),
    publishedListings: count("SELECT COUNT(*) AS n FROM properties WHERE status = 'published'"),
    bookings: {
      total: count('SELECT COUNT(*) AS n FROM bookings'),
      pending: count("SELECT COUNT(*) AS n FROM bookings WHERE status = 'pending'"),
      confirmed: count("SELECT COUNT(*) AS n FROM bookings WHERE status IN ('confirmed','checked_in')"),
      cancelled: count("SELECT COUNT(*) AS n FROM bookings WHERE status = 'cancelled'"),
    },
    grossBookingValue: money?.gross ?? 0,
    commissionEarned: money?.commission ?? 0,
    averageNightly:
      money?.nights && money.nights > 0 ? Math.round((money.gross ?? 0) / money.nights) : 0,
    topDestinations: db.all(
      `SELECT city, region, COUNT(*) AS listings FROM properties
        WHERE status = 'published' GROUP BY city, region ORDER BY listings DESC LIMIT 8`,
    ),
  };
}

/** Default reporting window: the trailing twelve months. */
export function defaultWindow(): PerformanceWindow {
  const to = addDays(today(), 365);
  return { from: addDays(today(), -365), to };
}

export function currentMonthWindow(): PerformanceWindow {
  const key = monthKey(today());
  return { from: `${key}-01`, to: `${key}-31` };
}

function shiftYear(date: CalendarDate, years: number): CalendarDate {
  const [y, m, d] = date.split('-');
  return `${Number(y) + years}-${m}-${d}`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
