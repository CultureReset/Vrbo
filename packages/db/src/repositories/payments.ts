/** Payments, refunds and host payouts. */

import type { CalendarDate, Payment, Payout, PayoutLine, Refund } from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId, newReference } from '@vrbo/shared/ids';
import { buildInsert, buildUpdate, db as defaultDb, decode, decodeAll, type Db } from '../client.ts';
import { paymentCodec, payoutCodec, payoutLineCodec, refundCodec } from '../codecs.ts';

// --- Payments --------------------------------------------------------------

export function listPayments(bookingId: string, db: Db = defaultDb()): Payment[] {
  return decodeAll<Payment>(
    db.all('SELECT * FROM payments WHERE booking_id = ? ORDER BY due_date', [bookingId]),
    paymentCodec,
  );
}

export function findPayment(id: string, db: Db = defaultDb()): Payment | undefined {
  return decode<Payment>(db.get('SELECT * FROM payments WHERE id = ?', [id]), paymentCodec);
}

/** Lookup by OUR idempotency key — how a webhook finds the payment it means. */
export function findPaymentByExternalRef(ref: string, db: Db = defaultDb()): Payment | undefined {
  return decode<Payment>(db.get('SELECT * FROM payments WHERE external_ref = ?', [ref]), paymentCodec);
}

/** Lookup by the PROCESSOR's charge id, for events that omit our metadata. */
export function findPaymentByProviderRef(ref: string, db: Db = defaultDb()): Payment | undefined {
  return decode<Payment>(db.get('SELECT * FROM payments WHERE provider_ref = ?', [ref]), paymentCodec);
}

/**
 * The processor columns are optional at creation: a payment row exists before
 * anyone is charged, and the database supplies the defaults.
 */
export type NewPayment = Omit<
  Payment,
  'id' | 'createdAt' | 'updatedAt' | 'provider' | 'providerRef' | 'instrumentToken' | 'brand' | 'clientSecret'
> &
  Partial<Pick<Payment, 'provider' | 'providerRef' | 'instrumentToken' | 'brand' | 'clientSecret'>>;

export function createPayment(input: NewPayment, db: Db = defaultDb()): Payment {
  const ts = nowISO();
  const row = { id: newId('payment'), ...input, createdAt: ts, updatedAt: ts };
  const { sql, params } = buildInsert('payments', row, paymentCodec);
  db.run(sql, params);
  return row as Payment;
}

export function updatePayment(id: string, patch: Partial<Payment>, db: Db = defaultDb()): Payment | undefined {
  const built = buildUpdate('payments', id, { ...patch, updatedAt: nowISO() }, paymentCodec);
  if (built) db.run(built.sql, built.params);
  return findPayment(id, db);
}

/** Scheduled instalments that have come due — the balance-capture job. */
export function findDuePayments(onDate: CalendarDate, db: Db = defaultDb()): Payment[] {
  return decodeAll<Payment>(
    db.all("SELECT * FROM payments WHERE status = 'scheduled' AND due_date <= ? ORDER BY due_date", [onDate]),
    paymentCodec,
  );
}

export function sumCapturedForBooking(bookingId: string, db: Db = defaultDb()): number {
  return (
    db.get<{ n: number | null }>(
      "SELECT SUM(amount) AS n FROM payments WHERE booking_id = ? AND status IN ('captured','partially_refunded')",
      [bookingId],
    )?.n ?? 0
  );
}

// --- Refunds ---------------------------------------------------------------

export function listRefunds(bookingId: string, db: Db = defaultDb()): Refund[] {
  return decodeAll<Refund>(
    db.all('SELECT * FROM refunds WHERE booking_id = ? ORDER BY created_at', [bookingId]),
    refundCodec,
  );
}

export function createRefund(
  input: Omit<Refund, 'id' | 'createdAt' | 'updatedAt' | 'provider' | 'providerRef'> &
    Partial<Pick<Refund, 'provider' | 'providerRef'>>,
  db: Db = defaultDb(),
): Refund {
  const ts = nowISO();
  const row = { id: newId('refund'), ...input, createdAt: ts, updatedAt: ts };
  const { sql, params } = buildInsert('refunds', row, refundCodec);
  db.run(sql, params);
  return row as Refund;
}

export function sumRefundedForBooking(bookingId: string, db: Db = defaultDb()): number {
  return (
    db.get<{ n: number | null }>(
      "SELECT SUM(amount) AS n FROM refunds WHERE booking_id = ? AND status = 'completed'",
      [bookingId],
    )?.n ?? 0
  );
}

// --- Payouts ---------------------------------------------------------------

export function listPayouts(
  accountId: string,
  opts: { status?: Payout['status']; limit?: number; offset?: number } = {},
  db: Db = defaultDb(),
): Payout[] {
  const where = ['account_id = ?'];
  const params: (string | number)[] = [accountId];
  if (opts.status) {
    where.push('status = ?');
    params.push(opts.status);
  }
  params.push(opts.limit ?? 50, opts.offset ?? 0);
  return decodeAll<Payout>(
    db.all(
      `SELECT * FROM payouts WHERE ${where.join(' AND ')} ORDER BY scheduled_for DESC LIMIT ? OFFSET ?`,
      params,
    ),
    payoutCodec,
  );
}

export function findPayout(id: string, db: Db = defaultDb()): Payout | undefined {
  return decode<Payout>(db.get('SELECT * FROM payouts WHERE id = ?', [id]), payoutCodec);
}

export function createPayout(
  input: Omit<Payout, 'id' | 'reference' | 'createdAt' | 'updatedAt'>,
  lines: Omit<PayoutLine, 'id' | 'payoutId'>[],
  db: Db = defaultDb(),
): Payout {
  const ts = nowISO();
  const id = newId('payout');
  return db.tx(() => {
    const row = { id, reference: newReference('PO', 6), ...input, createdAt: ts, updatedAt: ts };
    const ins = buildInsert('payouts', row, payoutCodec);
    db.run(ins.sql, ins.params);
    for (const line of lines) {
      const l = buildInsert('payout_lines', { id: newId('payoutLine'), payoutId: id, ...line }, payoutLineCodec);
      db.run(l.sql, l.params);
    }
    return findPayout(id, db)!;
  });
}

export function updatePayout(id: string, patch: Partial<Payout>, db: Db = defaultDb()): Payout | undefined {
  const built = buildUpdate('payouts', id, { ...patch, updatedAt: nowISO() }, payoutCodec);
  if (built) db.run(built.sql, built.params);
  return findPayout(id, db);
}

export function listPayoutLines(payoutId: string, db: Db = defaultDb()): PayoutLine[] {
  return decodeAll<PayoutLine>(
    db.all('SELECT * FROM payout_lines WHERE payout_id = ? ORDER BY rowid', [payoutId]),
    payoutLineCodec,
  );
}

/** Bookings already paid out — so a payout run never pays the same stay twice. */
export function bookingIdsAlreadyPaidOut(accountId: string, db: Db = defaultDb()): Set<string> {
  const rows = db.all<{ booking_id: string }>(
    `SELECT DISTINCT pl.booking_id
       FROM payout_lines pl
       JOIN payouts p ON p.id = pl.payout_id
      WHERE p.account_id = ? AND pl.booking_id IS NOT NULL AND p.status != 'failed'`,
    [accountId],
  );
  return new Set(rows.map((r) => r.booking_id));
}

export type EarningsSnapshot = {
  paid: number;
  scheduled: number;
  onHold: number;
};

export function earningsSnapshot(accountId: string, db: Db = defaultDb()): EarningsSnapshot {
  const rows = db.all<{ status: string; total: number | null }>(
    'SELECT status, SUM(net_amount) AS total FROM payouts WHERE account_id = ? GROUP BY status',
    [accountId],
  );
  const by = new Map(rows.map((r) => [r.status, r.total ?? 0]));
  return {
    paid: by.get('paid') ?? 0,
    scheduled: (by.get('scheduled') ?? 0) + (by.get('processing') ?? 0),
    onHold: by.get('on_hold') ?? 0,
  };
}
