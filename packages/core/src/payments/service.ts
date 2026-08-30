/**
 * Payments.
 *
 * There is no real payment processor here — `capturePayment` is the seam where
 * one would go. What this module does own is the part a processor never does:
 * the schedule, the idempotency key, the ordering of captures and refunds, and
 * keeping `booking.paidToDate` in step with the payment rows.
 *
 * Every capture carries an `externalRef` unique across the system, so a
 * retried request finds the existing row instead of charging twice.
 */

import type { Booking, Payment, PaymentMethod, PaymentScheduleEntry } from '@vrbo/shared/types';
import { nowISO, today, type CalendarDate } from '@vrbo/shared/dates';
import { notFound, unprocessable } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import { bookings as bookingRepo, payments as paymentRepo } from '@vrbo/db/repositories';
import { getPaymentProvider } from './provider.ts';

/** Deterministic idempotency key: same booking + kind never charges twice. */
function externalRefFor(bookingId: string, kind: PaymentScheduleEntry['kind'], index: number): string {
  return `pay_${bookingId}_${kind}_${index}`;
}

/**
 * Materialises the booking's frozen payment schedule into payment rows, then
 * captures anything already due (the deposit, or the full amount).
 */
export function schedulePayments(booking: Booking, db: Db = defaultDb()): Payment[] {
  const schedule = booking.quote.schedule.length
    ? booking.quote.schedule
    : [{ kind: 'full' as const, dueDate: today(), amount: booking.total, label: 'Paid at booking' }];

  return db.tx(() => {
    const existing = paymentRepo.listPayments(booking.id, db);
    if (existing.length > 0) return existing; // already scheduled

    const created: Payment[] = schedule.map((entry, i) =>
      paymentRepo.createPayment(
        {
          bookingId: booking.id,
          kind: entry.kind,
          status: 'scheduled',
          amount: entry.amount,
          currency: booking.currency,
          method: 'card',
          last4: '4242',
          dueDate: entry.dueDate,
          capturedAt: null,
          failedAt: null,
          failureReason: null,
          externalRef: externalRefFor(booking.id, entry.kind, i),
        },
        db,
      ),
    );

    // With the simulator, anything already due is captured inline so the
    // booking reads as paid the moment it is made. With a live processor that
    // would mean a network call inside a database transaction, so the rows are
    // left scheduled and `chargeDuePayments` picks them up instead.
    if (!getPaymentProvider().live) {
      for (const payment of created) {
        if (payment.dueDate <= today()) capturePayment(payment.id, db);
      }
    }

    return paymentRepo.listPayments(booking.id, db);
  });
}

export type CaptureResult = { payment: Payment; booking: Booking };

/**
 * The ledger half of a capture: records that money HAS moved and rolls the
 * booking's paid total forward.
 *
 * Deliberately synchronous and deliberately free of any network call, so it
 * can run inside the same transaction as a booking. `chargePayment` is the
 * async half that actually talks to the processor and then calls this.
 */
export function capturePayment(paymentId: string, db: Db = defaultDb()): CaptureResult {
  return db.tx(() => {
    const payment = paymentRepo.findPayment(paymentId, db);
    if (!payment) throw notFound('Payment');

    // Idempotent: capturing an already-captured payment is a no-op, not an error.
    if (payment.status === 'captured') {
      return { payment, booking: bookingRepo.findBookingById(payment.bookingId, db)! };
    }
    if (payment.status !== 'scheduled' && payment.status !== 'authorized') {
      throw unprocessable(`A ${payment.status} payment cannot be captured.`);
    }

    const updated = paymentRepo.updatePayment(
      paymentId,
      { status: 'captured', capturedAt: nowISO() },
      db,
    )!;

    const booking = bookingRepo.findBookingById(payment.bookingId, db)!;
    const paidToDate = paymentRepo.sumCapturedForBooking(booking.id, db);
    const withTotals = bookingRepo.updateBooking(booking.id, { paidToDate }, db)!;

    return { payment: updated, booking: withTotals };
  });
}

export function failPayment(paymentId: string, reason: string, db: Db = defaultDb()): Payment {
  return paymentRepo.updatePayment(
    paymentId,
    { status: 'failed', failedAt: nowISO(), failureReason: reason },
    db,
  )!;
}

/**
 * Refunds up to `amount` across the booking's captured payments, newest first.
 * Splitting across payments matters when a deposit and a balance were taken
 * separately — the processor refunds against specific charges, not a booking.
 */
export function refundPayments(
  booking: Booking,
  amount: number,
  reason: string,
  db: Db = defaultDb(),
): number {
  if (amount <= 0) return 0;

  return db.tx(() => {
    const captured = paymentRepo
      .listPayments(booking.id, db)
      .filter((p) => p.status === 'captured' || p.status === 'partially_refunded')
      .sort((a, b) => (b.capturedAt ?? '').localeCompare(a.capturedAt ?? ''));

    // Never refund more than was actually taken.
    const alreadyRefunded = paymentRepo.sumRefundedForBooking(booking.id, db);
    const takenNet = paymentRepo.sumCapturedForBooking(booking.id, db) - alreadyRefunded;
    let remaining = Math.min(amount, Math.max(0, takenNet));
    let refunded = 0;

    for (const payment of captured) {
      if (remaining <= 0) break;
      const refundedOnThis = db.get<{ n: number | null }>(
        "SELECT SUM(amount) AS n FROM refunds WHERE payment_id = ? AND status = 'completed'",
        [payment.id],
      )?.n ?? 0;
      const refundable = payment.amount - refundedOnThis;
      if (refundable <= 0) continue;

      const slice = Math.min(refundable, remaining);
      // The simulator settles instantly; a live processor confirms by webhook,
      // so the refund starts pending and `submitPendingRefunds` sends it.
      const settlesNow = !getPaymentProvider().live;
      paymentRepo.createRefund(
        {
          paymentId: payment.id,
          bookingId: booking.id,
          amount: slice,
          currency: booking.currency,
          reason,
          status: settlesNow ? 'completed' : 'pending',
          processedAt: settlesNow ? nowISO() : null,
        },
        db,
      );
      paymentRepo.updatePayment(
        payment.id,
        { status: slice >= refundable ? 'refunded' : 'partially_refunded' },
        db,
      );

      remaining -= slice;
      refunded += slice;
    }

    // Scheduled instalments that will never be taken are voided, not left to fire.
    for (const payment of paymentRepo.listPayments(booking.id, db)) {
      if (payment.status === 'scheduled') {
        paymentRepo.updatePayment(payment.id, { status: 'voided' }, db);
      }
    }

    if (refunded > 0) {
      bookingRepo.updateBooking(
        booking.id,
        { refundedToDate: alreadyRefunded + refunded },
        db,
      );
    }

    return refunded;
  });
}

/** Charges every instalment that has come due. Run daily by the scheduler. */
export function captureDuePayments(
  onDate: CalendarDate = today(),
  db: Db = defaultDb(),
): { captured: number; failed: number; total: number } {
  const due = paymentRepo.findDuePayments(onDate, db);
  let captured = 0;
  let failed = 0;
  let total = 0;

  for (const payment of due) {
    // Skip instalments on reservations that no longer exist or were cancelled.
    const booking = bookingRepo.findBookingById(payment.bookingId, db);
    if (!booking || ['cancelled', 'declined', 'expired'].includes(booking.status)) {
      paymentRepo.updatePayment(payment.id, { status: 'voided' }, db);
      continue;
    }
    try {
      capturePayment(payment.id, db);
      captured++;
      total += payment.amount;
    } catch (err) {
      failPayment(payment.id, err instanceof Error ? err.message : 'Capture failed', db);
      failed++;
    }
  }

  return { captured, failed, total };
}

/** Adds an out-of-band charge, e.g. damage billed after checkout. */
export function chargeExtra(
  bookingId: string,
  amount: number,
  label: string,
  method: PaymentMethod = 'card',
  db: Db = defaultDb(),
): Payment {
  const booking = bookingRepo.findBookingById(bookingId, db);
  if (!booking) throw notFound('Reservation');
  if (amount <= 0) throw unprocessable('Charge amount must be positive.');

  return db.tx(() => {
    const payment = paymentRepo.createPayment(
      {
        bookingId,
        kind: 'full',
        status: 'scheduled',
        amount,
        currency: booking.currency,
        method,
        last4: null,
        dueDate: today(),
        capturedAt: null,
        failedAt: null,
        failureReason: null,
        externalRef: `pay_${bookingId}_extra_${Date.now()}_${label.slice(0, 12)}`,
      },
      db,
    );
    return capturePayment(payment.id, db).payment;
  });
}

/** Payment state for the booking detail screens. */
export type PaymentSummary = {
  payments: Payment[];
  paid: number;
  refunded: number;
  scheduled: number;
  balance: number;
};

export function paymentSummary(bookingId: string, db: Db = defaultDb()): PaymentSummary {
  const booking = bookingRepo.findBookingById(bookingId, db);
  const payments = paymentRepo.listPayments(bookingId, db);
  const paid = paymentRepo.sumCapturedForBooking(bookingId, db);
  const refunded = paymentRepo.sumRefundedForBooking(bookingId, db);
  const scheduled = payments
    .filter((p) => p.status === 'scheduled')
    .reduce((s, p) => s + p.amount, 0);
  return {
    payments,
    paid,
    refunded,
    scheduled,
    balance: Math.max(0, (booking?.total ?? 0) - (paid - refunded)),
  };
}
