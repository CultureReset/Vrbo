/**
 * The async half of payments: everything that talks to a processor.
 *
 * Kept apart from `service.ts` on purpose. That file holds the ledger — the
 * schedule, the ordering, the totals — and is synchronous so it can run inside
 * the same transaction as a booking. This file makes network calls, so it
 * never runs inside one.
 *
 * The sequence is always: call the processor, then write what happened. Never
 * the reverse, and never both inside one transaction — a rolled-back
 * transaction cannot un-charge a card.
 */

import type { Payment } from '@vrbo/shared/types';
import { nowISO, today, type CalendarDate } from '@vrbo/shared/dates';
import { notFound, unprocessable } from '@vrbo/shared/errors';
import { newId } from '@vrbo/shared/ids';
import { db as defaultDb, buildInsert, type Db } from '@vrbo/db/client';
import { bookings as bookingRepo, payments as paymentRepo, properties as propertyRepo } from '@vrbo/db/repositories';
import { capturePayment, failPayment } from './service.ts';
import { getPaymentProvider, type ProviderEvent } from './provider.ts';

export type ChargeOutcome = {
  payment: Payment;
  status: 'captured' | 'requires_action' | 'failed' | 'skipped';
  clientSecret?: string;
  message?: string;
};

/**
 * Charges one scheduled payment through the active provider.
 *
 * Idempotent on two levels: an already-captured payment returns immediately,
 * and the payment's `externalRef` is sent as the processor's idempotency key,
 * so even a retry that gets past the first check returns the original charge
 * rather than creating a second one.
 */
export async function chargePayment(paymentId: string, db: Db = defaultDb()): Promise<ChargeOutcome> {
  const payment = paymentRepo.findPayment(paymentId, db);
  if (!payment) throw notFound('Payment');

  if (payment.status === 'captured') {
    return { payment, status: 'skipped', message: 'Already captured.' };
  }
  if (payment.status !== 'scheduled' && payment.status !== 'authorized') {
    throw unprocessable(`A ${payment.status} payment cannot be charged.`);
  }

  const booking = bookingRepo.findBookingById(payment.bookingId, db);
  if (!booking) throw notFound('Reservation');

  const provider = getPaymentProvider();
  const property = propertyRepo.findPropertyById(booking.propertyId, db);

  const record = payment as Payment & { providerRef?: string | null; instrumentToken?: string | null };

  // An authorised payment is captured rather than charged again.
  const result =
    payment.status === 'authorized' && record.providerRef
      ? await provider.capture(record.providerRef, payment.amount)
      : await provider.charge({
          reference: payment.externalRef,
          amount: payment.amount,
          currency: payment.currency,
          instrument: record.instrumentToken
            ? { token: record.instrumentToken, brand: null, last4: payment.last4, expMonth: null, expYear: null }
            : null,
          descriptor: (property?.title ?? 'Stay').slice(0, 22),
          metadata: {
            bookingId: booking.id,
            bookingReference: booking.reference,
            paymentId: payment.id,
            kind: payment.kind,
          },
        });

  // --- Write what happened -------------------------------------------------
  if (result.status === 'succeeded') {
    paymentRepo.updatePayment(
      paymentId,
      {
        provider: provider.name,
        providerRef: result.providerRef,
        last4: result.last4 ?? payment.last4,
        brand: result.brand ?? null,
        clientSecret: null,
      } as Partial<Payment>,
      db,
    );
    const captured = capturePayment(paymentId, db);
    return { payment: captured.payment, status: 'captured' };
  }

  if (result.status === 'authorized') {
    const updated = paymentRepo.updatePayment(
      paymentId,
      { status: 'authorized', provider: provider.name, providerRef: result.providerRef } as Partial<Payment>,
      db,
    )!;
    return { payment: updated, status: 'skipped', message: 'Authorised, awaiting capture.' };
  }

  if (result.status === 'requires_action') {
    const updated = paymentRepo.updatePayment(
      paymentId,
      {
        provider: provider.name,
        providerRef: result.providerRef,
        clientSecret: result.clientSecret ?? null,
      } as Partial<Payment>,
      db,
    )!;
    return {
      payment: updated,
      status: 'requires_action',
      clientSecret: result.clientSecret,
      message: 'The bank needs the cardholder to confirm this payment.',
    };
  }

  const failed = failPayment(paymentId, result.failureMessage ?? 'The payment was declined.', db);
  return { payment: failed, status: 'failed', message: result.failureMessage };
}

/**
 * Charges every instalment that has come due. This is the live-processor
 * counterpart of the `capture-due-payments` job.
 */
export async function chargeDuePayments(
  onDate: CalendarDate = today(),
  db: Db = defaultDb(),
): Promise<{ charged: number; failed: number; actionRequired: number; total: number }> {
  const due = paymentRepo.findDuePayments(onDate, db);
  let charged = 0;
  let failed = 0;
  let actionRequired = 0;
  let total = 0;

  for (const payment of due) {
    // Never charge for a reservation that no longer stands.
    const booking = bookingRepo.findBookingById(payment.bookingId, db);
    if (!booking || ['cancelled', 'declined', 'expired'].includes(booking.status)) {
      paymentRepo.updatePayment(payment.id, { status: 'voided' }, db);
      continue;
    }

    try {
      const outcome = await chargePayment(payment.id, db);
      if (outcome.status === 'captured') {
        charged++;
        total += payment.amount;
      } else if (outcome.status === 'requires_action') {
        actionRequired++;
      }
    } catch (err) {
      failPayment(payment.id, err instanceof Error ? err.message : 'Charge failed', db);
      failed++;
    }
  }

  return { charged, failed, actionRequired, total };
}

/** Sends refunds that were recorded as pending because the provider is live. */
export async function submitPendingRefunds(db: Db = defaultDb()): Promise<{ sent: number; failed: number }> {
  const provider = getPaymentProvider();
  const pending = db.all<{ id: string; payment_id: string; booking_id: string; amount: number; currency: string; reason: string }>(
    "SELECT id, payment_id, booking_id, amount, currency, reason FROM refunds WHERE status = 'pending'",
  );

  let sent = 0;
  let failed = 0;

  for (const refund of pending) {
    const payment = paymentRepo.findPayment(refund.payment_id, db) as
      | (Payment & { providerRef?: string | null })
      | undefined;

    if (!payment?.providerRef) {
      // Nothing was ever charged at the processor, so there is nothing to send
      // back — settle it locally rather than leaving it stuck.
      db.run("UPDATE refunds SET status = 'completed', processed_at = ? WHERE id = ?", [nowISO(), refund.id]);
      sent++;
      continue;
    }

    try {
      const result = await provider.refund({
        reference: refund.id,
        chargeRef: payment.providerRef,
        amount: refund.amount,
        currency: refund.currency as Payment['currency'],
        reason: refund.reason,
        metadata: { bookingId: refund.booking_id, refundId: refund.id },
      });

      db.run('UPDATE refunds SET status = ?, provider = ?, provider_ref = ?, processed_at = ? WHERE id = ?', [
        result.status === 'succeeded' ? 'completed' : result.status === 'pending' ? 'pending' : 'failed',
        provider.name,
        result.providerRef,
        result.status === 'succeeded' ? nowISO() : null,
        refund.id,
      ]);
      sent++;
    } catch {
      db.run("UPDATE refunds SET status = 'failed' WHERE id = ?", [refund.id]);
      failed++;
    }
  }

  return { sent, failed };
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

export type WebhookResult = { handled: boolean; reason: string; event: ProviderEvent };

/**
 * Applies a processor webhook.
 *
 * Processors guarantee at-least-once delivery, so the same event WILL arrive
 * twice. `payment_events.event_id` is UNIQUE, and inserting before doing any
 * work is what turns at-least-once into exactly-once: a duplicate hits the
 * constraint and returns early.
 */
export function handleWebhook(
  rawBody: string,
  signature: string | null,
  db: Db = defaultDb(),
): WebhookResult {
  const provider = getPaymentProvider();
  // Throws on a bad signature — that must reach the caller as a 400.
  const event = provider.parseWebhook(rawBody, signature);

  const seen = db.get('SELECT 1 FROM payment_events WHERE event_id = ?', [event.id]);
  if (seen) return { handled: false, reason: 'Already processed.', event };

  const { sql, params } = buildInsert(
    'payment_events',
    {
      id: newId('payment').replace('pay_', 'pev_'),
      provider: provider.name,
      eventId: event.id,
      type: event.type,
      reference: event.reference,
      providerRef: event.providerRef,
      amount: event.amount,
      payload: rawBody.slice(0, 20_000),
      receivedAt: nowISO(),
      processedAt: null,
      error: null,
    },
    {},
  );
  db.run(sql, params);

  let reason = 'No action for this event type.';

  try {
    const payment = event.reference
      ? paymentRepo.findPaymentByExternalRef(event.reference, db)
      : event.providerRef
        ? paymentRepo.findPaymentByProviderRef(event.providerRef, db)
        : undefined;

    if (payment) {
      if (event.type === 'charge.succeeded' && payment.status !== 'captured') {
        capturePayment(payment.id, db);
        reason = 'Payment captured.';
      } else if (event.type === 'charge.failed' && payment.status !== 'failed') {
        failPayment(payment.id, 'The processor reported the charge failed.', db);
        reason = 'Payment marked failed.';
      } else if (event.type === 'charge.refunded') {
        db.run("UPDATE refunds SET status = 'completed', processed_at = ? WHERE payment_id = ? AND status = 'pending'", [
          nowISO(),
          payment.id,
        ]);
        reason = 'Refund settled.';
      }
    }

    db.run('UPDATE payment_events SET processed_at = ? WHERE event_id = ?', [nowISO(), event.id]);
    return { handled: true, reason, event };
  } catch (err) {
    db.run('UPDATE payment_events SET error = ? WHERE event_id = ?', [
      err instanceof Error ? err.message : String(err),
      event.id,
    ]);
    throw err;
  }
}
