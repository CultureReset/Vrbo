/**
 * Cancellation and refund maths.
 *
 * The policy ladder decides what share of the *rent* comes back. Cleaning and
 * the marketplace service fee are governed separately, because a stay that
 * never happens incurs no cleaning, and whether the platform keeps its fee is a
 * marketplace decision rather than the host's.
 *
 * Taxes follow the refunded amount proportionally — you do not owe occupancy
 * tax on a night nobody occupied.
 */

import type { Booking, CancellationPolicy, CancellationTier, Quote } from '@vrbo/shared/types';
import { daysUntil, today, type CalendarDate } from '@vrbo/shared/dates';
import { roundHalfUp } from '@vrbo/shared/money';

export type RefundBreakdown = {
  /** The tier that applied, or null when the policy had none. */
  tier: CancellationTier | null;
  refundPct: number;
  rentRefund: number;
  cleaningRefund: number;
  feeRefund: number;
  taxRefund: number;
  serviceFeeRefund: number;
  /** What the guest gets back. */
  totalRefund: number;
  /** What the guest does not get back. */
  guestForfeits: number;
  /** What the host keeps after the marketplace commission on the retained rent. */
  hostRetains: number;
  daysBeforeCheckIn: number;
  explanation: string;
};

/** Picks the most generous tier the cancellation date qualifies for. */
export function resolveTier(policy: CancellationPolicy, daysBefore: number): CancellationTier | null {
  const ordered = [...policy.tiers].sort((a, b) => b.daysBeforeCheckIn - a.daysBeforeCheckIn);
  for (const tier of ordered) {
    if (daysBefore >= tier.daysBeforeCheckIn) return tier;
  }
  return ordered[ordered.length - 1] ?? null;
}

export type RefundOptions = {
  /** Date the cancellation is made. Defaults to today. */
  asOf?: CalendarDate;
  /** Host-initiated cancellations refund the guest in full, always. */
  fullRefund?: boolean;
  /** Commission rate used to compute what the host keeps. */
  commissionPct?: number;
};

export function computeRefund(
  booking: Booking,
  policy: CancellationPolicy,
  opts: RefundOptions = {},
): RefundBreakdown {
  const asOf = opts.asOf ?? today();
  const daysBefore = daysUntil(booking.checkIn, asOf);
  const quote = booking.quote;

  const rent = quote.subtotal + quote.discountTotal; // post-discount rent
  const cleaning = cleaningOf(quote);
  const otherFees = quote.feeTotal - cleaning;

  // --- How much rent comes back -------------------------------------------
  const tier = opts.fullRefund ? null : resolveTier(policy, daysBefore);
  const refundPct = opts.fullRefund ? 100 : (tier?.refundPct ?? 0);

  const rentRefund = roundHalfUp((rent * refundPct) / 100);

  // Cleaning is returned whenever the stay does not happen, if the policy says so.
  const cleaningRefund = opts.fullRefund || policy.refundCleaningAlways ? cleaning : roundHalfUp((cleaning * refundPct) / 100);

  // Other host fees track the rent refund.
  const feeRefund = opts.fullRefund ? otherFees : roundHalfUp((otherFees * refundPct) / 100);

  // Tax is refunded in proportion to the taxable amount actually returned.
  const taxableBefore = rent + cleaning + otherFees;
  const taxableRefunded = rentRefund + cleaningRefund + feeRefund;
  const taxRefund =
    taxableBefore > 0 ? roundHalfUp((quote.taxTotal * taxableRefunded) / taxableBefore) : 0;

  const serviceFeeRefund =
    opts.fullRefund || policy.refundServiceFee ? quote.serviceFee : 0;

  const totalRefund = Math.min(
    rentRefund + cleaningRefund + feeRefund + taxRefund + serviceFeeRefund,
    booking.total,
  );
  const guestForfeits = booking.total - totalRefund;

  // The host keeps the retained rent and fees, less commission on that amount.
  const retainedHostRevenue = rent - rentRefund + (cleaning - cleaningRefund) + (otherFees - feeRefund);
  const commissionPct = opts.commissionPct ?? 0;
  const hostRetains = retainedHostRevenue - roundHalfUp((retainedHostRevenue * commissionPct) / 100);

  return {
    tier,
    refundPct,
    rentRefund,
    cleaningRefund,
    feeRefund,
    taxRefund,
    serviceFeeRefund,
    totalRefund,
    guestForfeits,
    hostRetains,
    daysBeforeCheckIn: daysBefore,
    explanation: explain(opts.fullRefund ?? false, tier, daysBefore, policy),
  };
}

/**
 * What a guest would get back if they cancelled today — shown on the trip
 * detail screen so the choice is never a surprise.
 */
export function previewRefund(
  booking: Booking,
  policy: CancellationPolicy,
  asOf: CalendarDate = today(),
): RefundBreakdown {
  return computeRefund(booking, policy, { asOf });
}

function cleaningOf(quote: Quote): number {
  return quote.lines.find((l) => l.code === 'cleaning')?.amount ?? 0;
}

function explain(
  fullRefund: boolean,
  tier: CancellationTier | null,
  daysBefore: number,
  policy: CancellationPolicy,
): string {
  if (fullRefund) return 'Cancelled by the host — the guest is refunded in full.';
  if (!tier) return `No refund tier applied under the ${policy.label} policy.`;
  if (daysBefore < 0) {
    return `Cancelled after check-in. Under the ${policy.label} policy this refunds ${tier.refundPct}%.`;
  }
  return `Cancelled ${daysBefore} day${daysBefore === 1 ? '' : 's'} before check-in. ${tier.label}.`;
}
