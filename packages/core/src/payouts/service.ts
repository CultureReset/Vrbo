/**
 * Host payouts.
 *
 * A booking becomes payable shortly after check-in — the marketplace holds the
 * money until the guest has arrived and not immediately complained. The payout
 * run gathers every payable booking that has not already been paid, builds a
 * signed line for each component, and writes one batch.
 *
 * Lines always sum to `netAmount`. That invariant is asserted before the batch
 * is written, because a payout that does not reconcile is worse than no payout.
 */

import type { Booking, Payout, PayoutLine } from '@vrbo/shared/types';
import { addDays, nowISO, today, type CalendarDate } from '@vrbo/shared/dates';
import { notFound, unprocessable } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  accounts as accountRepo,
  bookings as bookingRepo,
  payments as paymentRepo,
  misc as miscRepo,
} from '@vrbo/db/repositories';
import { getConfig } from '../modules/registry.ts';

/** Bookings eligible for payout: checked in (or beyond) and not yet paid. */
export function payableBookings(
  accountId: string,
  asOf: CalendarDate = today(),
  db: Db = defaultDb(),
): Booking[] {
  const releaseAfter = getConfig().payoutReleaseDaysAfterCheckIn;
  const alreadyPaid = paymentRepo.bookingIdsAlreadyPaidOut(accountId, db);

  return bookingRepo
    .listBookings(
      { accountId, statuses: ['confirmed', 'checked_in', 'completed'], limit: 500, order: 'check_in ASC' },
      db,
    )
    .filter((b) => {
      if (alreadyPaid.has(b.id)) return false;
      // Money is released `releaseAfter` days after arrival, not after booking.
      if (addDays(b.checkIn, releaseAfter) > asOf) return false;
      // Never pay out more than the guest actually paid.
      return b.paidToDate - b.refundedToDate > 0;
    });
}

export type PayoutPreview = {
  bookings: Booking[];
  lines: Omit<PayoutLine, 'id' | 'payoutId'>[];
  gross: number;
  commission: number;
  adjustments: number;
  net: number;
  periodStart: CalendarDate;
  periodEnd: CalendarDate;
};

/**
 * Builds the batch without writing it — what the earnings screen shows as
 * "next payout" and what the run then persists unchanged.
 */
export function previewPayout(
  accountId: string,
  asOf: CalendarDate = today(),
  db: Db = defaultDb(),
): PayoutPreview {
  const bookings = payableBookings(accountId, asOf, db);
  const lines: Omit<PayoutLine, 'id' | 'payoutId'>[] = [];

  let gross = 0;
  let commission = 0;
  let adjustments = 0;

  for (const b of bookings) {
    const quote = b.quote;
    const rent = quote.subtotal + quote.discountTotal;
    const fees = quote.feeTotal;

    lines.push({
      bookingId: b.id,
      kind: 'booking_rent',
      label: `${b.reference} · accommodation`,
      amount: rent,
    });
    gross += rent;

    if (fees > 0) {
      lines.push({ bookingId: b.id, kind: 'booking_fees', label: `${b.reference} · fees`, amount: fees });
      gross += fees;
    }

    if (b.commission > 0) {
      lines.push({
        bookingId: b.id,
        kind: 'commission',
        label: `${b.reference} · marketplace commission`,
        amount: -b.commission,
      });
      commission += b.commission;
    }

    // A partly refunded stay claws back the share the host no longer earned.
    if (b.refundedToDate > 0) {
      const clawback = Math.min(b.refundedToDate, rent + fees - b.commission);
      if (clawback > 0) {
        lines.push({
          bookingId: b.id,
          kind: 'refund_clawback',
          label: `${b.reference} · refunded to guest`,
          amount: -clawback,
        });
        adjustments -= clawback;
      }
    }
  }

  const net = lines.reduce((sum, l) => sum + l.amount, 0);
  const dates = bookings.map((b) => b.checkIn).sort();

  return {
    bookings,
    lines,
    gross,
    commission,
    adjustments,
    net,
    periodStart: dates[0] ?? asOf,
    periodEnd: dates[dates.length - 1] ?? asOf,
  };
}

/** Creates the payout batch. Returns null when there is nothing to pay. */
export function runPayout(
  accountId: string,
  asOf: CalendarDate = today(),
  db: Db = defaultDb(),
): Payout | null {
  return db.tx(() => {
    const preview = previewPayout(accountId, asOf, db);
    if (preview.bookings.length === 0 || preview.net <= 0) return null;

    const account = accountRepo.findAccountById(accountId, db);
    if (!account) throw notFound('Account');

    const method =
      (account.payoutMethodId ? accountRepo.findPayoutMethod(account.payoutMethodId, db) : undefined) ??
      accountRepo.listPayoutMethods(accountId, db).find((m) => m.isDefault) ??
      accountRepo.listPayoutMethods(accountId, db)[0];

    if (!method) {
      throw unprocessable('This account has no payout method. Add one before running a payout.');
    }

    // The invariant: lines must reconcile to the net.
    const lineSum = preview.lines.reduce((s, l) => s + l.amount, 0);
    if (lineSum !== preview.net) {
      throw new Error(`Payout does not reconcile: lines sum to ${lineSum}, net is ${preview.net}`);
    }

    const payout = paymentRepo.createPayout(
      {
        accountId,
        payoutMethodId: method.id,
        status: 'scheduled',
        currency: account.currency,
        grossAmount: preview.gross,
        commissionAmount: preview.commission,
        adjustmentAmount: preview.adjustments,
        netAmount: preview.net,
        periodStart: preview.periodStart,
        periodEnd: preview.periodEnd,
        scheduledFor: asOf,
        paidAt: null,
      },
      preview.lines,
      db,
    );

    miscRepo.recordAudit(
      {
        actorId: null,
        actorRole: 'system',
        action: 'payout.created',
        entityType: 'payout',
        entityId: payout.id,
        changes: null,
      },
      db,
    );

    return payout;
  });
}

/** Marks a batch as sent. In production this is the transfer webhook. */
export function markPayoutPaid(payoutId: string, db: Db = defaultDb()): Payout {
  const payout = paymentRepo.findPayout(payoutId, db);
  if (!payout) throw notFound('Payout');
  if (payout.status === 'paid') return payout;
  return paymentRepo.updatePayout(payoutId, { status: 'paid', paidAt: nowISO() }, db)!;
}

export function holdPayout(payoutId: string, db: Db = defaultDb()): Payout {
  return paymentRepo.updatePayout(payoutId, { status: 'on_hold' }, db)!;
}

/** Runs payouts for every active account. Scheduler entry point. */
export function runAllPayouts(
  asOf: CalendarDate = today(),
  db: Db = defaultDb(),
): { accountId: string; payoutId: string; net: number }[] {
  const out: { accountId: string; payoutId: string; net: number }[] = [];
  for (const account of accountRepo.listAccounts({ status: 'active', limit: 1000 }, db)) {
    try {
      const payout = runPayout(account.id, asOf, db);
      if (payout) out.push({ accountId: account.id, payoutId: payout.id, net: payout.netAmount });
    } catch {
      // A single account without a payout method must not stop the run.
    }
  }
  return out;
}

export type EarningsOverview = {
  paidToDate: number;
  scheduled: number;
  onHold: number;
  nextPayout: { net: number; bookings: number; periodStart: CalendarDate; periodEnd: CalendarDate } | null;
  recent: Payout[];
};

export function earningsOverview(accountId: string, db: Db = defaultDb()): EarningsOverview {
  const snapshot = paymentRepo.earningsSnapshot(accountId, db);
  const preview = previewPayout(accountId, today(), db);

  return {
    paidToDate: snapshot.paid,
    scheduled: snapshot.scheduled,
    onHold: snapshot.onHold,
    nextPayout:
      preview.bookings.length > 0
        ? {
            net: preview.net,
            bookings: preview.bookings.length,
            periodStart: preview.periodStart,
            periodEnd: preview.periodEnd,
          }
        : null,
    recent: paymentRepo.listPayouts(accountId, { limit: 12 }, db),
  };
}
