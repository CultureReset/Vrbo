/** Reservations and the guests named on them. */

import type { Booking, BookingGuest, BookingStatus, CalendarDate } from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId, newReference } from '@vrbo/shared/ids';
import {
  buildInsert,
  buildUpdate,
  db as defaultDb,
  decode,
  decodeAll,
  placeholders,
  type Db,
} from '../client.ts';
import { bookingCodec, bookingGuestCodec } from '../codecs.ts';

export function findBookingById(id: string, db: Db = defaultDb()): Booking | undefined {
  return decode<Booking>(db.get('SELECT * FROM bookings WHERE id = ?', [id]), bookingCodec);
}

export function findBookingByReference(reference: string, db: Db = defaultDb()): Booking | undefined {
  return decode<Booking>(
    db.get('SELECT * FROM bookings WHERE reference = ?', [reference.toUpperCase()]),
    bookingCodec,
  );
}

export type BookingQuery = {
  travelerId?: string;
  accountId?: string;
  propertyId?: string;
  propertyIds?: string[];
  statuses?: BookingStatus[];
  /** Stays overlapping this window. */
  from?: CalendarDate;
  to?: CalendarDate;
  search?: string;
  limit?: number;
  offset?: number;
  order?: 'check_in ASC' | 'check_in DESC' | 'created_at DESC';
};

function buildBookingWhere(q: BookingQuery): { clause: string; params: (string | number)[] } {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (q.travelerId) {
    where.push('traveler_id = ?');
    params.push(q.travelerId);
  }
  if (q.accountId) {
    where.push('account_id = ?');
    params.push(q.accountId);
  }
  if (q.propertyId) {
    where.push('property_id = ?');
    params.push(q.propertyId);
  }
  if (q.propertyIds && q.propertyIds.length > 0) {
    where.push(`property_id IN (${placeholders(q.propertyIds.length)})`);
    params.push(...q.propertyIds);
  }
  if (q.statuses && q.statuses.length > 0) {
    where.push(`status IN (${placeholders(q.statuses.length)})`);
    params.push(...q.statuses);
  }
  // Half-open overlap: a stay touches the window if it starts before the
  // window ends and ends after the window starts.
  if (q.from) {
    where.push('check_out > ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('check_in < ?');
    params.push(q.to);
  }
  if (q.search) {
    where.push('reference LIKE ?');
    params.push(`%${q.search.toUpperCase()}%`);
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export function listBookings(q: BookingQuery = {}, db: Db = defaultDb()): Booking[] {
  const { clause, params } = buildBookingWhere(q);
  const order = q.order ?? 'check_in ASC';
  return decodeAll<Booking>(
    db.all(`SELECT * FROM bookings ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`, [
      ...params,
      q.limit ?? 50,
      q.offset ?? 0,
    ]),
    bookingCodec,
  );
}

export function countBookings(q: BookingQuery = {}, db: Db = defaultDb()): number {
  const { clause, params } = buildBookingWhere(q);
  return db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM bookings ${clause}`, params)?.n ?? 0;
}

export type NewBooking = Omit<Booking, 'id' | 'reference' | 'createdAt' | 'updatedAt'>;

export function createBooking(input: NewBooking, db: Db = defaultDb()): Booking {
  const ts = nowISO();
  const row = { id: newId('booking'), reference: newReference('HA', 6), ...input, createdAt: ts, updatedAt: ts };
  const { sql, params } = buildInsert('bookings', row, bookingCodec);
  db.run(sql, params);
  return findBookingById(row.id, db)!;
}

export function updateBooking(id: string, patch: Partial<Booking>, db: Db = defaultDb()): Booking | undefined {
  const built = buildUpdate('bookings', id, { ...patch, updatedAt: nowISO() }, bookingCodec);
  if (built) db.run(built.sql, built.params);
  return findBookingById(id, db);
}

/** Reservations overlapping a window — the source for the calendar's pills. */
export function bookingsOverlapping(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): Booking[] {
  return decodeAll<Booking>(
    db.all(
      `SELECT * FROM bookings
        WHERE property_id = ?
          AND status IN ('pending','confirmed','checked_in','completed')
          AND check_in < ? AND check_out > ?
        ORDER BY check_in`,
      [propertyId, to, from],
    ),
    bookingCodec,
  );
}

/** Pending requests past their decision deadline, for the expiry job. */
export function findLapsedPendingBookings(db: Db = defaultDb()): Booking[] {
  return decodeAll<Booking>(
    db.all("SELECT * FROM bookings WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at < ?", [
      nowISO(),
    ]),
    bookingCodec,
  );
}

/** Confirmed stays whose check-in has passed — drives the check-in job. */
export function findBookingsToCheckIn(onDate: CalendarDate, db: Db = defaultDb()): Booking[] {
  return decodeAll<Booking>(
    db.all("SELECT * FROM bookings WHERE status = 'confirmed' AND check_in <= ?", [onDate]),
    bookingCodec,
  );
}

export function findBookingsToComplete(onDate: CalendarDate, db: Db = defaultDb()): Booking[] {
  return decodeAll<Booking>(
    db.all("SELECT * FROM bookings WHERE status IN ('confirmed','checked_in') AND check_out <= ?", [onDate]),
    bookingCodec,
  );
}

// --- Guests on the reservation --------------------------------------------

export function listBookingGuests(bookingId: string, db: Db = defaultDb()): BookingGuest[] {
  return decodeAll<BookingGuest>(
    db.all('SELECT * FROM booking_guests WHERE booking_id = ? ORDER BY is_primary DESC', [bookingId]),
    bookingGuestCodec,
  );
}

export function addBookingGuest(
  bookingId: string,
  input: Omit<BookingGuest, 'id' | 'bookingId'>,
  db: Db = defaultDb(),
): BookingGuest {
  const row = { id: newId('bookingGuest'), bookingId, ...input };
  const { sql, params } = buildInsert('booking_guests', row, bookingGuestCodec);
  db.run(sql, params);
  return row as BookingGuest;
}

export function primaryGuest(bookingId: string, db: Db = defaultDb()): BookingGuest | undefined {
  return decode<BookingGuest>(
    db.get('SELECT * FROM booking_guests WHERE booking_id = ? AND is_primary = 1', [bookingId]),
    bookingGuestCodec,
  );
}

// --- Aggregates used by dashboards ----------------------------------------

export type BookingTotals = {
  count: number;
  grossRevenue: number;
  netPayout: number;
  nights: number;
};

export function bookingTotals(q: BookingQuery = {}, db: Db = defaultDb()): BookingTotals {
  const { clause, params } = buildBookingWhere(q);
  const row = db.get<{ n: number; gross: number | null; net: number | null; nights: number | null }>(
    `SELECT COUNT(*) AS n,
            SUM(total)       AS gross,
            SUM(host_payout) AS net,
            SUM(nights)      AS nights
       FROM bookings ${clause}`,
    params,
  );
  return {
    count: row?.n ?? 0,
    grossRevenue: row?.gross ?? 0,
    netPayout: row?.net ?? 0,
    nights: row?.nights ?? 0,
  };
}

/** Revenue by month for the earnings chart. */
export function revenueByMonth(
  accountId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): { month: string; gross: number; net: number; bookings: number }[] {
  return db.all<{ month: string; gross: number; net: number; bookings: number }>(
    `SELECT substr(check_in, 1, 7) AS month,
            SUM(total)             AS gross,
            SUM(host_payout)       AS net,
            COUNT(*)               AS bookings
       FROM bookings
      WHERE account_id = ?
        AND status IN ('confirmed','checked_in','completed')
        AND check_in >= ? AND check_in <= ?
      GROUP BY month
      ORDER BY month`,
    [accountId, from, to],
  );
}
