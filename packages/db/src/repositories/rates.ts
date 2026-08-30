/**
 * Rates, availability, stay rules, discounts, fees and taxes.
 *
 * This module owns the per-night truth. The booking engine and the PMS
 * calendar both read from here, which is why availability writes are all
 * range-based and transactional: two overlapping writes must never leave a
 * half-blocked stay behind.
 */

import type {
  AvailabilityDay,
  AvailabilityStatus,
  CalendarDate,
  FeeDefinition,
  LengthOfStayDiscount,
  Promotion,
  RateRule,
  StayRule,
  TaxDefinition,
} from '@vrbo/shared/types';
import { eachNight, nowISO } from '@vrbo/shared/dates';
import { newId } from '@vrbo/shared/ids';
import {
  buildInsert,
  buildUpdate,
  db as defaultDb,
  decode,
  decodeAll,
  placeholders,
  type Db,
} from '../client.ts';
import {
  availabilityCodec,
  feeCodec,
  losDiscountCodec,
  promotionCodec,
  rateRuleCodec,
  stayRuleCodec,
  taxCodec,
} from '../codecs.ts';

// --- Availability ----------------------------------------------------------

export function listAvailability(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): AvailabilityDay[] {
  return decodeAll<AvailabilityDay>(
    db.all(
      'SELECT * FROM availability_days WHERE property_id = ? AND date >= ? AND date <= ? ORDER BY date',
      [propertyId, from, to],
    ),
    availabilityCodec,
  );
}

/** Keyed by date — the shape the pricing and availability engines want. */
export function availabilityMap(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): Map<CalendarDate, AvailabilityDay> {
  const map = new Map<CalendarDate, AvailabilityDay>();
  for (const d of listAvailability(propertyId, from, to, db)) map.set(d.date, d);
  return map;
}

/**
 * Ensures a row exists for every night in the range. The seed only opens
 * 18 months; a host scrolling to month 20 must still see a usable calendar.
 */
export function ensureAvailabilityRange(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): void {
  const stmt = db.raw.prepare(
    `INSERT OR IGNORE INTO availability_days (property_id, date, status) VALUES (?, ?, 'available')`,
  );
  db.tx(() => {
    for (const date of eachNight(from, to)) stmt.run(propertyId, date);
    stmt.run(propertyId, to);
  });
}

export type AvailabilityPatch = {
  status?: AvailabilityStatus;
  rateOverride?: number | null;
  minNightsOverride?: number | null;
  bookingId?: string | null;
  note?: string | null;
};

/**
 * Bulk-update a date range. Used by the calendar's drag-select, by the
 * booking engine to hold nights, and by iCal import to block them.
 * `to` is exclusive, matching the nights-occupied convention everywhere else.
 */
export function setAvailabilityRange(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  patch: AvailabilityPatch,
  db: Db = defaultDb(),
): number {
  const nights = eachNight(from, to);
  if (nights.length === 0) return 0;

  return db.tx(() => {
    ensureAvailabilityRange(propertyId, from, to, db);
    const sets: string[] = [];
    const values: (string | number | null)[] = [];
    if (patch.status !== undefined) {
      sets.push('status = ?');
      values.push(patch.status);
    }
    if (patch.rateOverride !== undefined) {
      sets.push('rate_override = ?');
      values.push(patch.rateOverride);
    }
    if (patch.minNightsOverride !== undefined) {
      sets.push('min_nights_override = ?');
      values.push(patch.minNightsOverride);
    }
    if (patch.bookingId !== undefined) {
      sets.push('booking_id = ?');
      values.push(patch.bookingId);
    }
    if (patch.note !== undefined) {
      sets.push('note = ?');
      values.push(patch.note);
    }
    if (sets.length === 0) return 0;

    const sql = `UPDATE availability_days SET ${sets.join(', ')}
                  WHERE property_id = ? AND date IN (${placeholders(nights.length)})`;
    return db.run(sql, [...values, propertyId, ...nights]).changes;
  });
}

/**
 * Are all nights in the range free?
 * `ignoreBookingId` lets a reservation be moved without colliding with itself.
 */
export function isRangeAvailable(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  opts: { ignoreBookingId?: string } = {},
  db: Db = defaultDb(),
): boolean {
  const nights = eachNight(from, to);
  if (nights.length === 0) return false;
  ensureAvailabilityRange(propertyId, from, to, db);
  const rows = db.all<{ date: string; status: string; booking_id: string | null }>(
    `SELECT date, status, booking_id FROM availability_days
      WHERE property_id = ? AND date IN (${placeholders(nights.length)})`,
    [propertyId, ...nights],
  );
  if (rows.length !== nights.length) return false;
  return rows.every(
    (r) =>
      r.status === 'available' ||
      (opts.ignoreBookingId !== undefined && r.booking_id === opts.ignoreBookingId),
  );
}

/** Which nights in the range are taken, for error messages that name dates. */
export function blockedNightsIn(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): CalendarDate[] {
  const nights = eachNight(from, to);
  if (nights.length === 0) return [];
  return db
    .all<{ date: string }>(
      `SELECT date FROM availability_days
        WHERE property_id = ? AND status != 'available' AND date IN (${placeholders(nights.length)})
        ORDER BY date`,
      [propertyId, ...nights],
    )
    .map((r) => r.date);
}

// --- Rate rules ------------------------------------------------------------

export function listRateRules(propertyId: string, db: Db = defaultDb()): RateRule[] {
  return decodeAll<RateRule>(
    db.all('SELECT * FROM rate_rules WHERE property_id = ? ORDER BY priority, start_date', [propertyId]),
    rateRuleCodec,
  );
}

/** Only the rules that can touch the window — keeps quoting cheap. */
export function listRateRulesInRange(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): RateRule[] {
  return decodeAll<RateRule>(
    db.all(
      `SELECT * FROM rate_rules
        WHERE property_id = ? AND enabled = 1 AND start_date <= ? AND end_date >= ?
        ORDER BY priority ASC, start_date ASC`,
      [propertyId, to, from],
    ),
    rateRuleCodec,
  );
}

export function createRateRule(
  input: Omit<RateRule, 'id' | 'createdAt' | 'updatedAt'>,
  db: Db = defaultDb(),
): RateRule {
  const ts = nowISO();
  const row = { id: newId('rateRule'), ...input, createdAt: ts, updatedAt: ts };
  const { sql, params } = buildInsert('rate_rules', row, rateRuleCodec);
  db.run(sql, params);
  return row as RateRule;
}

export function updateRateRule(id: string, patch: Partial<RateRule>, db: Db = defaultDb()): void {
  const built = buildUpdate('rate_rules', id, { ...patch, updatedAt: nowISO() }, rateRuleCodec);
  if (built) db.run(built.sql, built.params);
}

export function deleteRateRule(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM rate_rules WHERE id = ?', [id]);
}

// --- Stay rules ------------------------------------------------------------

export function findStayRule(propertyId: string, db: Db = defaultDb()): StayRule | undefined {
  const row = decode<StayRule>(
    db.get('SELECT * FROM stay_rules WHERE property_id = ?', [propertyId]),
    stayRuleCodec,
  );
  if (!row) return undefined;
  // CSV columns decode to string[]; the domain type wants weekday numbers.
  return {
    ...row,
    checkInDays: (row.checkInDays as unknown as string[]).map(Number).filter((n) => !Number.isNaN(n)),
    checkOutDays: (row.checkOutDays as unknown as string[]).map(Number).filter((n) => !Number.isNaN(n)),
  };
}

export function upsertStayRule(
  propertyId: string,
  patch: Partial<StayRule>,
  db: Db = defaultDb(),
): StayRule | undefined {
  const existing = findStayRule(propertyId, db);
  if (!existing) {
    const row = {
      propertyId,
      minNights: patch.minNights ?? 1,
      maxNights: patch.maxNights ?? 365,
      advanceNoticeDays: patch.advanceNoticeDays ?? 0,
      bookingWindowDays: patch.bookingWindowDays ?? 540,
      checkInDays: patch.checkInDays ?? [],
      checkOutDays: patch.checkOutDays ?? [],
      turnoverDays: patch.turnoverDays ?? 0,
    };
    const { sql, params } = buildInsert('stay_rules', row, stayRuleCodec);
    db.run(sql, params);
    return findStayRule(propertyId, db);
  }
  const built = buildUpdate('stay_rules', propertyId, patch, stayRuleCodec, 'property_id');
  if (built) db.run(built.sql, built.params);
  return findStayRule(propertyId, db);
}

// --- Length-of-stay discounts ---------------------------------------------

export function listLosDiscounts(propertyId: string, db: Db = defaultDb()): LengthOfStayDiscount[] {
  return decodeAll<LengthOfStayDiscount>(
    db.all('SELECT * FROM los_discounts WHERE property_id = ? ORDER BY min_nights', [propertyId]),
    losDiscountCodec,
  );
}

export function setLosDiscounts(
  propertyId: string,
  discounts: { minNights: number; discountPct: number; enabled?: boolean }[],
  db: Db = defaultDb(),
): void {
  db.tx(() => {
    db.run('DELETE FROM los_discounts WHERE property_id = ?', [propertyId]);
    for (const d of discounts) {
      const { sql, params } = buildInsert(
        'los_discounts',
        { id: newId('losDiscount'), propertyId, minNights: d.minNights, discountPct: d.discountPct, enabled: d.enabled ?? true },
        losDiscountCodec,
      );
      db.run(sql, params);
    }
  });
}

// --- Promotions ------------------------------------------------------------

export function listPromotions(propertyId: string, db: Db = defaultDb()): Promotion[] {
  return decodeAll<Promotion>(
    db.all('SELECT * FROM promotions WHERE property_id = ? ORDER BY created_at DESC', [propertyId]),
    promotionCodec,
  );
}

export function createPromotion(
  input: Omit<Promotion, 'id' | 'createdAt' | 'updatedAt'>,
  db: Db = defaultDb(),
): Promotion {
  const ts = nowISO();
  const row = { id: newId('promotion'), ...input, createdAt: ts, updatedAt: ts };
  const { sql, params } = buildInsert('promotions', row, promotionCodec);
  db.run(sql, params);
  return row as Promotion;
}

export function updatePromotion(id: string, patch: Partial<Promotion>, db: Db = defaultDb()): void {
  const built = buildUpdate('promotions', id, { ...patch, updatedAt: nowISO() }, promotionCodec);
  if (built) db.run(built.sql, built.params);
}

export function deletePromotion(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM promotions WHERE id = ?', [id]);
}

// --- Fees ------------------------------------------------------------------

export function listFees(propertyId: string, db: Db = defaultDb()): FeeDefinition[] {
  return decodeAll<FeeDefinition>(
    db.all('SELECT * FROM fee_definitions WHERE property_id = ? ORDER BY label', [propertyId]),
    feeCodec,
  );
}

export function upsertFee(
  propertyId: string,
  input: Omit<FeeDefinition, 'id' | 'propertyId'> & { id?: string },
  db: Db = defaultDb(),
): FeeDefinition {
  const row = { id: input.id ?? newId('fee'), propertyId, ...input };
  const { sql, params } = buildInsert('fee_definitions', row, feeCodec, { orReplace: true });
  db.run(sql, params);
  return row as FeeDefinition;
}

export function deleteFee(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM fee_definitions WHERE id = ?', [id]);
}

// --- Taxes -----------------------------------------------------------------

export function listTaxes(propertyId: string, db: Db = defaultDb()): TaxDefinition[] {
  return decodeAll<TaxDefinition>(
    db.all('SELECT * FROM tax_definitions WHERE property_id = ? ORDER BY label', [propertyId]),
    taxCodec,
  );
}

export function upsertTax(
  propertyId: string,
  input: Omit<TaxDefinition, 'id' | 'propertyId'> & { id?: string },
  db: Db = defaultDb(),
): TaxDefinition {
  const row = { id: input.id ?? newId('tax'), propertyId, ...input };
  const { sql, params } = buildInsert('tax_definitions', row, taxCodec, { orReplace: true });
  db.run(sql, params);
  return row as TaxDefinition;
}

export function deleteTax(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM tax_definitions WHERE id = ?', [id]);
}
