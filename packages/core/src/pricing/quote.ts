/**
 * The quote engine.
 *
 * This is the single place a price is calculated. The listing page, the search
 * card, the checkout screen, the PMS reservation editor and the booking record
 * itself all call `buildQuote` — there is no second implementation to drift
 * out of step.
 *
 * Order of operations, which is also the order the breakdown is displayed in:
 *
 *   nightly rates  →  discounts  →  fees  →  taxes  →  service fee
 *
 * Taxes are calculated on the post-discount rent plus the taxable fees, which
 * is what the jurisdictions modelled here actually require.
 */

import type {
  CalendarDate,
  CancellationPolicy,
  GuestCounts,
  Property,
  Quote,
  QuoteLine,
  QuoteRequest,
} from '@vrbo/shared/types';
import { eachNight, nightsBetween, today } from '@vrbo/shared/dates';
import { roundHalfUp } from '@vrbo/shared/money';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import { properties as propertyRepo, rates as rateRepo } from '@vrbo/db/repositories';
import { getConfig, getModule, type PricingContext } from '../modules/registry.ts';
import { validateStay } from '../availability/rules.ts';

export type BuildQuoteOptions = {
  /** Pins "today" so a quote can be reproduced exactly. */
  asOf?: CalendarDate;
  /** Skip lead-time and day-of-week rules — hosts booking on a guest's behalf. */
  bypassStayRules?: boolean;
  /** Allows re-quoting a stay without its own nights blocking it. */
  ignoreBookingId?: string;
  /** Include the host's net — never send this to a traveler. */
  includeHostPayout?: boolean;
  /** Commission override; defaults to the owning account's rate. */
  commissionPct?: number;
};

const NO_GUESTS: GuestCounts = { adults: 1, children: 0, infants: 0, pets: 0 };

export function buildQuote(
  request: QuoteRequest,
  opts: BuildQuoteOptions = {},
  db: Db = defaultDb(),
): Quote {
  const property = propertyRepo.findPropertyById(request.propertyId, db);
  if (!property) throw new Error(`Unknown property ${request.propertyId}`);
  return buildQuoteForProperty(property, request, opts, db);
}

/**
 * Same as `buildQuote` but takes an already-loaded property. Search quotes
 * hundreds of listings per query and must not re-fetch each one.
 */
export function buildQuoteForProperty(
  property: Property,
  request: QuoteRequest,
  opts: BuildQuoteOptions = {},
  db: Db = defaultDb(),
): Quote {
  const asOf = opts.asOf ?? today();
  const guests = { ...NO_GUESTS, ...request.guests };
  const currency = request.currency ?? property.currency;
  const config = getConfig();
  const { checkIn, checkOut } = request;

  const nights = nightsBetween(checkIn, checkOut);
  const policy =
    (property.cancellationPolicyId
      ? propertyRepo.findCancellationPolicy(property.cancellationPolicyId, db)
      : undefined) ?? fallbackPolicy();

  // A backwards range cannot produce a context, so bail before loading anything.
  if (nights <= 0) {
    return emptyQuote(property, request, guests, currency, policy, [
      { code: 'invalid_range', message: 'Check-out must be at least one night after check-in.' },
    ]);
  }

  const nightList = eachNight(checkIn, checkOut);
  const lastNight = nightList[nightList.length - 1];

  // One read per collection, then everything else is pure computation.
  const ctx: PricingContext = {
    property,
    checkIn,
    checkOut,
    nights: nightList,
    guests,
    currency,
    availability: rateRepo.availabilityMap(property.id, checkIn, checkOut, db),
    rateRules: rateRepo.listRateRulesInRange(property.id, checkIn, lastNight, db),
    losDiscounts: rateRepo.listLosDiscounts(property.id, db),
    promotions: rateRepo.listPromotions(property.id, db),
    fees: rateRepo.listFees(property.id, db),
    taxes: rateRepo.listTaxes(property.id, db),
    houseRules: propertyRepo.findHouseRules(property.id, db) ?? null,
    asOf,
    config,
  };

  const errors = validateStay({
    property,
    checkIn,
    checkOut,
    guests,
    stayRule: rateRepo.findStayRule(property.id, db) ?? null,
    houseRules: ctx.houseRules,
    availability: ctx.availability,
    rateRules: ctx.rateRules,
    asOf,
    ignoreBookingId: opts.ignoreBookingId,
    bypassStayRules: opts.bypassStayRules,
  });

  // --- The pricing ladder -------------------------------------------------
  const perNight = getModule('rate').resolve(ctx);
  const subtotal = perNight.reduce((sum, n) => sum + n.amount, 0);

  const discountLines = getModule('discount').apply(ctx, subtotal);
  const discountTotal = discountLines.reduce((sum, l) => sum + l.amount, 0); // negative
  const rentAfterDiscount = subtotal + discountTotal;

  const feeLines = getModule('fee').apply(ctx, rentAfterDiscount);
  const cleaningLine = feeLines.find((l) => l.code === 'cleaning');
  const cleaning = cleaningLine?.amount ?? 0;
  const otherFees = feeLines.filter((l) => l.code !== 'cleaning');
  const feeTotal = feeLines.reduce((sum, l) => sum + l.amount, 0);

  // Only fees the host marked taxable enter the tax base.
  const taxableFeeCodes = new Set(ctx.fees.filter((f) => f.taxable).map((f) => f.code));
  const taxableFees = otherFees
    .filter((l) => taxableFeeCodes.has(l.code))
    .reduce((sum, l) => sum + l.amount, 0);

  const taxLines = getModule('tax').apply(ctx, {
    rent: rentAfterDiscount,
    cleaning,
    fees: taxableFees,
  });
  const taxTotal = taxLines.reduce((sum, l) => sum + l.amount, 0);

  const serviceFeeLine = getModule('serviceFee').apply(ctx, rentAfterDiscount, feeTotal);
  const serviceFee = serviceFeeLine?.amount ?? 0;

  const total = rentAfterDiscount + feeTotal + taxTotal + serviceFee;

  const lines: QuoteLine[] = [
    {
      code: 'rent',
      label: `${nights} ${nights === 1 ? 'night' : 'nights'}`,
      kind: 'rent',
      amount: subtotal,
      detail: describeNightly(perNight, currency),
    },
    ...discountLines,
    ...feeLines,
    ...taxLines,
    ...(serviceFeeLine ? [serviceFeeLine] : []),
  ];

  const schedule = errors.length === 0 ? getModule('paymentSchedule').build(ctx, total) : [];

  // --- Host economics -----------------------------------------------------
  // The host earns rent + fees. Taxes are remitted to the jurisdiction and the
  // service fee belongs to the marketplace, so neither is ever host revenue.
  const quote: Quote = {
    propertyId: property.id,
    checkIn,
    checkOut,
    nights,
    guests,
    currency,
    perNight,
    lines,
    subtotal,
    discountTotal,
    feeTotal,
    taxTotal,
    serviceFee,
    total,
    securityDeposit: property.securityDeposit,
    averageNightly: nights > 0 ? roundHalfUp(rentAfterDiscount / nights) : 0,
    schedule,
    cancellation: policy,
    errors,
  };

  if (opts.includeHostPayout) {
    const commissionPct = opts.commissionPct ?? accountCommission(property.accountId, db);
    const hostRevenue = rentAfterDiscount + feeTotal;
    quote.hostPayout = hostRevenue - roundHalfUp((hostRevenue * commissionPct) / 100);
  }

  return quote;
}

/** Marketplace commission on a booking, in minor units. */
export function commissionFor(hostRevenue: number, commissionPct: number): number {
  return roundHalfUp((hostRevenue * commissionPct) / 100);
}

/** The host's gross revenue from a quote: rent after discount, plus fees. */
export function hostRevenueOf(quote: Quote): number {
  return quote.subtotal + quote.discountTotal + quote.feeTotal;
}

export function accountCommission(accountId: string, db: Db = defaultDb()): number {
  const row = db.get<{ commission_pct: number }>('SELECT commission_pct FROM accounts WHERE id = ?', [accountId]);
  return row?.commission_pct ?? getConfig().defaultCommissionPct;
}

// ---------------------------------------------------------------------------

/** "$890.00 avg per night" or "$720–$1,650 per night" when rates vary. */
function describeNightly(perNight: { amount: number }[], currency: string): string {
  if (perNight.length === 0) return '';
  const amounts = perNight.map((n) => n.amount);
  const lo = Math.min(...amounts);
  const hi = Math.max(...amounts);
  const fmt = (v: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: v % 100 === 0 ? 0 : 2,
    }).format(v / 100);
  return lo === hi ? `${fmt(lo)} per night` : `${fmt(lo)} – ${fmt(hi)} per night`;
}

function emptyQuote(
  property: Property,
  request: QuoteRequest,
  guests: GuestCounts,
  currency: Quote['currency'],
  cancellation: CancellationPolicy,
  errors: Quote['errors'],
): Quote {
  return {
    propertyId: property.id,
    checkIn: request.checkIn,
    checkOut: request.checkOut,
    nights: 0,
    guests,
    currency,
    perNight: [],
    lines: [],
    subtotal: 0,
    discountTotal: 0,
    feeTotal: 0,
    taxTotal: 0,
    serviceFee: 0,
    total: 0,
    securityDeposit: property.securityDeposit,
    averageNightly: 0,
    schedule: [],
    cancellation,
    errors,
  };
}

/** Used only when a listing references a policy that no longer exists. */
function fallbackPolicy(): CancellationPolicy {
  return {
    id: 'pol_moderate',
    code: 'moderate',
    label: 'Moderate',
    description: 'Full refund if you cancel at least 30 days before check-in.',
    tiers: [
      { daysBeforeCheckIn: 30, refundPct: 100, label: 'Full refund 30+ days before check-in' },
      { daysBeforeCheckIn: 14, refundPct: 50, label: '50% refund 14–29 days before check-in' },
      { daysBeforeCheckIn: 0, refundPct: 0, label: 'No refund within 14 days of check-in' },
    ],
    refundCleaningAlways: true,
    refundServiceFee: false,
  };
}
