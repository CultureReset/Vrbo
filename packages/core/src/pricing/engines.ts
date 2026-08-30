/**
 * Default pricing engines.
 *
 * Each is a standalone implementation of a registry interface. They are pure
 * functions of their `PricingContext` — no database access, no clock reads —
 * which is what makes the quote reproducible and the whole ladder testable.
 */

import type {
  DiscountEngine,
  FeeEngine,
  PaymentScheduler,
  PricingContext,
  RateResolver,
  ServiceFeeEngine,
  TaxableBase,
  TaxEngine,
} from '../modules/registry.ts';
import type { PaymentScheduleEntry, QuoteLine, QuoteNight } from '@vrbo/shared/types';
import { addDays, daysUntil, isWeekendNight, maxDate, minDate } from '@vrbo/shared/dates';
import { roundHalfUp } from '@vrbo/shared/money';

// ---------------------------------------------------------------------------
// Rates
// ---------------------------------------------------------------------------

/**
 * Layered rate resolution, cheapest layer first:
 *
 *   1. the property's base nightly rate
 *   2. seasonal rate rules, ascending `priority` — the last match wins, and a
 *      rule's `weekendRate` replaces its nightly rate on Friday and Saturday
 *   3. a per-date `rateOverride` on the availability row, which beats everything
 *
 * Every night records which layer set it, so the PMS rate inspector can
 * explain any price back to the host.
 */
export const layeredRateResolver: RateResolver = {
  name: 'layered-rate-resolver',

  resolve(ctx: PricingContext): QuoteNight[] {
    // Pre-sort once rather than per night.
    const rules = [...ctx.rateRules]
      .filter((r) => r.enabled)
      .sort((a, b) => a.priority - b.priority);

    return ctx.nights.map((date) => {
      let amount = ctx.property.baseNightlyRate;
      let source: QuoteNight['source'] = 'base';
      let sourceId: string | null = null;

      for (const rule of rules) {
        if (date < rule.startDate || date > rule.endDate) continue;
        const weekend = isWeekendNight(date) && rule.weekendRate != null;
        amount = weekend ? rule.weekendRate! : rule.nightlyRate;
        source = 'rate_rule';
        sourceId = rule.id;
      }

      const override = ctx.availability.get(date)?.rateOverride;
      if (override != null) {
        amount = override;
        source = 'date_override';
        sourceId = null;
      }

      return { date, amount, source, sourceId };
    });
  },
};

// ---------------------------------------------------------------------------
// Discounts
// ---------------------------------------------------------------------------

/**
 * Length-of-stay discounts and promotions.
 *
 * Under the default `best_single` strategy the guest gets the single largest
 * applicable discount — the rule most marketplaces use, because stacking a
 * 30-night discount onto an early-bird promotion routinely prices a stay below
 * the host's floor. Switch `discountStrategy` to 'stacked' to apply every
 * qualifying discount in sequence instead.
 */
export const standardDiscountEngine: DiscountEngine = {
  name: 'standard-discount-engine',

  apply(ctx: PricingContext, rent: number): QuoteLine[] {
    const nights = ctx.nights.length;
    const candidates: { label: string; code: string; pct: number; detail: string }[] = [];

    // --- Length of stay ---
    const los = ctx.losDiscounts
      .filter((d) => d.enabled && nights >= d.minNights)
      .sort((a, b) => b.minNights - a.minNights)[0];
    if (los) {
      candidates.push({
        code: 'los_discount',
        label: nights >= 28 ? 'Monthly discount' : 'Length-of-stay discount',
        pct: los.discountPct,
        detail: `${los.discountPct}% off for stays of ${los.minNights}+ nights`,
      });
    }

    // --- Promotions ---
    for (const promo of ctx.promotions) {
      if (!promo.enabled) continue;
      if (ctx.asOf < promo.bookFrom || ctx.asOf > promo.bookTo) continue;
      // The stay must fall entirely inside the promoted window.
      if (ctx.checkIn < promo.stayFrom || ctx.nights[ctx.nights.length - 1] > promo.stayTo) continue;

      if (promo.type === 'last_minute') {
        const lead = daysUntil(ctx.checkIn, ctx.asOf);
        if (promo.withinDays == null || lead > promo.withinDays || lead < 0) continue;
        candidates.push({
          code: 'promo_last_minute',
          label: promo.name,
          pct: promo.discountPct,
          detail: `${promo.discountPct}% off for booking within ${promo.withinDays} days of arrival`,
        });
      } else if (promo.type === 'early_bird') {
        // Early-bird is the mirror image: only for stays booked well ahead.
        const lead = daysUntil(ctx.checkIn, ctx.asOf);
        if (lead < (promo.withinDays ?? 120)) continue;
        candidates.push({
          code: 'promo_early_bird',
          label: promo.name,
          pct: promo.discountPct,
          detail: `${promo.discountPct}% off for booking early`,
        });
      } else {
        candidates.push({
          code: 'promo_custom',
          label: promo.name,
          pct: promo.discountPct,
          detail: `${promo.discountPct}% off`,
        });
      }
    }

    if (candidates.length === 0) return [];

    if (ctx.config.discountStrategy === 'best_single') {
      const best = candidates.reduce((a, b) => (b.pct > a.pct ? b : a));
      return [
        {
          code: best.code,
          label: best.label,
          kind: 'discount',
          amount: -roundHalfUp((rent * best.pct) / 100),
          detail: best.detail,
        },
      ];
    }

    // Stacked: each discount applies to what is left after the previous one.
    let remaining = rent;
    const lines: QuoteLine[] = [];
    for (const c of candidates.sort((a, b) => b.pct - a.pct)) {
      const amount = roundHalfUp((remaining * c.pct) / 100);
      remaining -= amount;
      lines.push({ code: c.code, label: c.label, kind: 'discount', amount: -amount, detail: c.detail });
    }
    return lines;
  },
};

// ---------------------------------------------------------------------------
// Fees
// ---------------------------------------------------------------------------

/**
 * The cleaning fee (a first-class property field) plus every enabled fee
 * definition. Guest-count-sensitive fees count adults + children; infants are
 * never charged, matching how the guest picker presents them.
 */
export const standardFeeEngine: FeeEngine = {
  name: 'standard-fee-engine',

  apply(ctx: PricingContext, rentAfterDiscount: number): QuoteLine[] {
    const lines: QuoteLine[] = [];
    const nights = ctx.nights.length;
    const chargeableGuests = ctx.guests.adults + ctx.guests.children;

    if (ctx.property.cleaningFee > 0) {
      lines.push({
        code: 'cleaning',
        label: 'Cleaning fee',
        kind: 'fee',
        amount: ctx.property.cleaningFee,
        detail: 'Charged once per stay',
      });
    }

    for (const fee of ctx.fees) {
      if (!fee.enabled) continue;

      // Threshold fees only bite above a guest count, e.g. "extra guest over 6".
      let billableGuests = chargeableGuests;
      if (fee.appliesAboveGuests != null) {
        billableGuests = Math.max(0, chargeableGuests - fee.appliesAboveGuests);
        if (billableGuests === 0) continue;
      }

      let amount = 0;
      let detail: string | null = null;
      switch (fee.calculation) {
        case 'flat':
          amount = fee.value;
          detail = 'Charged once per stay';
          break;
        case 'per_night':
          amount = fee.value * nights;
          detail = `${nights} × ${formatMinor(fee.value, ctx)} per night`;
          break;
        case 'per_guest':
          amount = fee.value * billableGuests;
          detail = `${billableGuests} × ${formatMinor(fee.value, ctx)} per guest`;
          break;
        case 'per_guest_per_night':
          amount = fee.value * billableGuests * nights;
          detail = `${billableGuests} guests × ${nights} nights × ${formatMinor(fee.value, ctx)}`;
          break;
        case 'percent_of_rent':
          amount = roundHalfUp((rentAfterDiscount * fee.value) / 100);
          detail = `${fee.value}% of the nightly total`;
          break;
      }

      if (amount > 0) {
        lines.push({ code: fee.code, label: fee.label, kind: 'fee', amount, detail });
      }
    }

    // Pets are configured on house rules rather than as a fee definition.
    if (ctx.guests.pets > 0 && ctx.houseRules?.petsAllowed && ctx.houseRules.petFee > 0) {
      const alreadyCharged = lines.some((l) => l.code === 'pet');
      if (!alreadyCharged) {
        lines.push({
          code: 'pet',
          label: 'Pet fee',
          kind: 'fee',
          amount: ctx.houseRules.petFee * ctx.guests.pets,
          detail: `${ctx.guests.pets} × ${formatMinor(ctx.houseRules.petFee, ctx)} per pet`,
        });
      }
    }

    return lines;
  },
};

// ---------------------------------------------------------------------------
// Taxes
// ---------------------------------------------------------------------------

/**
 * Percentage taxes are stored as hundredths of a percent (4.712% -> 4712) so
 * fractional rates survive the round trip through an integer column.
 *
 * Long-stay exemptions are real: many jurisdictions stop treating a stay as
 * transient after 30, 90 or 182 nights.
 */
export const standardTaxEngine: TaxEngine = {
  name: 'standard-tax-engine',

  apply(ctx: PricingContext, base: TaxableBase): QuoteLine[] {
    const nights = ctx.nights.length;
    const lines: QuoteLine[] = [];

    for (const tax of ctx.taxes) {
      if (!tax.enabled) continue;
      if (tax.exemptAfterNights != null && nights >= tax.exemptAfterNights) {
        lines.push({
          code: tax.code,
          label: `${tax.label} (exempt)`,
          kind: 'tax',
          amount: 0,
          detail: `Stays of ${tax.exemptAfterNights}+ nights are exempt`,
        });
        continue;
      }

      let amount = 0;
      let detail: string | null = null;

      if (tax.calculation === 'percent') {
        const taxable =
          (tax.appliesTo.includes('rent') ? base.rent : 0) +
          (tax.appliesTo.includes('cleaning') ? base.cleaning : 0) +
          (tax.appliesTo.includes('fees') ? base.fees : 0);
        const pct = tax.value / 100; // stored in hundredths of a percent
        amount = roundHalfUp((taxable * pct) / 100);
        detail = `${trimPct(pct)}% of ${tax.appliesTo.join(' + ')}`;
      } else if (tax.calculation === 'flat_per_night') {
        amount = tax.value * nights;
        detail = `${formatMinor(tax.value, ctx)} per night`;
      } else {
        amount = tax.value;
        detail = 'Charged once per stay';
      }

      if (amount > 0) lines.push({ code: tax.code, label: tax.label, kind: 'tax', amount, detail });
    }

    return lines;
  },
};

// ---------------------------------------------------------------------------
// Marketplace service fee
// ---------------------------------------------------------------------------

export const percentageServiceFee: ServiceFeeEngine = {
  name: 'percentage-service-fee',

  apply(ctx: PricingContext, rentAfterDiscount: number, feeTotal: number): QuoteLine | null {
    const { serviceFeePct, serviceFeeCap } = ctx.config;
    if (serviceFeePct <= 0) return null;
    let amount = roundHalfUp(((rentAfterDiscount + feeTotal) * serviceFeePct) / 100);
    if (serviceFeeCap > 0) amount = Math.min(amount, serviceFeeCap);
    if (amount <= 0) return null;
    return {
      code: 'service_fee',
      label: 'Service fee',
      kind: 'service_fee',
      amount,
      detail: 'Helps us run the platform and support your stay',
    };
  },
};

// ---------------------------------------------------------------------------
// Payment schedule
// ---------------------------------------------------------------------------

/**
 * Stays inside `depositThresholdDays` are paid in full at booking. Anything
 * further out takes a deposit now and charges the balance
 * `balanceDueDaysBeforeCheckIn` days before arrival — but never in the past,
 * and never before the booking date itself.
 */
export const depositPaymentScheduler: PaymentScheduler = {
  name: 'deposit-payment-scheduler',

  build(ctx: PricingContext, total: number): PaymentScheduleEntry[] {
    const { depositThresholdDays, depositPct, balanceDueDaysBeforeCheckIn } = ctx.config;
    const lead = daysUntil(ctx.checkIn, ctx.asOf);

    if (lead < depositThresholdDays || depositPct >= 100 || total <= 0) {
      return [{ kind: 'full', dueDate: ctx.asOf, amount: total, label: 'Paid at booking' }];
    }

    const deposit = roundHalfUp((total * depositPct) / 100);
    const balance = total - deposit;
    // Clamp so the balance is never scheduled before the booking is made.
    const balanceDue = maxDate(
      addDays(ctx.asOf, 1),
      minDate(addDays(ctx.checkIn, -balanceDueDaysBeforeCheckIn), ctx.checkIn),
    );

    return [
      { kind: 'deposit', dueDate: ctx.asOf, amount: deposit, label: `${depositPct}% due today` },
      { kind: 'balance', dueDate: balanceDue, amount: balance, label: 'Balance due before arrival' },
    ];
  },
};

// ---------------------------------------------------------------------------

function formatMinor(minor: number, ctx: PricingContext): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: ctx.currency }).format(minor / 100);
}

/** 8.20 -> '8.2', 4.712 -> '4.712' — no trailing zeros in tax explanations. */
function trimPct(pct: number): string {
  return String(Number(pct.toFixed(3)));
}
