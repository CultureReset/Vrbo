/**
 * Stay validation.
 *
 * Returns every reason a stay cannot be booked rather than the first, so the
 * booking form can surface all of them at once instead of making the guest
 * discover them one refresh at a time.
 *
 * The order of the returned errors is significant: the UI shows the first as
 * the headline message, so the most actionable check comes first.
 */

import type {
  AvailabilityDay,
  CalendarDate,
  GuestCounts,
  HouseRules,
  Property,
  QuoteError,
  RateRule,
  StayRule,
} from '@vrbo/shared/types';
import { addDays, dayOfWeek, daysUntil, eachNight, formatLong, nightsBetween } from '@vrbo/shared/dates';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type StayValidationInput = {
  property: Property;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  guests: GuestCounts;
  stayRule: StayRule | null;
  houseRules: HouseRules | null;
  availability: Map<CalendarDate, AvailabilityDay>;
  rateRules: RateRule[];
  asOf: CalendarDate;
  /** Lets a host edit an existing reservation without it blocking itself. */
  ignoreBookingId?: string;
  /** Hosts booking on behalf of a guest bypass lead-time and day-of-week rules. */
  bypassStayRules?: boolean;
};

export function validateStay(input: StayValidationInput): QuoteError[] {
  const errors: QuoteError[] = [];
  const {
    property,
    checkIn,
    checkOut,
    guests,
    stayRule,
    houseRules,
    availability,
    rateRules,
    asOf,
  } = input;

  // --- Range sanity -------------------------------------------------------
  const nights = nightsBetween(checkIn, checkOut);
  if (nights <= 0) {
    return [
      {
        code: 'invalid_range',
        message: 'Check-out must be at least one night after check-in.',
        meta: { checkIn, checkOut },
      },
    ];
  }

  if (property.status !== 'published') {
    errors.push({ code: 'not_bookable', message: 'This listing is not currently accepting bookings.' });
  }

  // --- Occupancy ----------------------------------------------------------
  // Infants do not count toward occupancy; that is the industry convention
  // and it is what the guest picker tells the traveler.
  const occupants = guests.adults + guests.children;
  if (occupants > property.maxGuests) {
    errors.push({
      code: 'max_guests',
      message: `This property sleeps up to ${property.maxGuests} guests. You selected ${occupants}.`,
      meta: { max: property.maxGuests, requested: occupants },
    });
  }

  if (guests.pets > 0) {
    if (!houseRules?.petsAllowed) {
      errors.push({ code: 'pets_not_allowed', message: 'Pets are not allowed at this property.' });
    } else if (houseRules.maxPets > 0 && guests.pets > houseRules.maxPets) {
      errors.push({
        code: 'pets_not_allowed',
        message: `This property allows up to ${houseRules.maxPets} pet${houseRules.maxPets === 1 ? '' : 's'}.`,
        meta: { maxPets: houseRules.maxPets },
      });
    }
  }

  // --- Availability -------------------------------------------------------
  const nightList = eachNight(checkIn, checkOut);
  const unavailable = nightList.filter((date) => {
    const day = availability.get(date);
    if (!day) return true; // outside the opened calendar
    if (day.status === 'available') return false;
    return !(input.ignoreBookingId && day.bookingId === input.ignoreBookingId);
  });

  if (unavailable.length > 0) {
    errors.push({
      code: 'unavailable',
      message:
        unavailable.length === nightList.length
          ? 'These dates are not available.'
          : `${formatLong(unavailable[0])} is not available.`,
      meta: { nights: unavailable },
    });
  }

  if (!input.bypassStayRules && stayRule) {
    // --- Minimum stay ----------------------------------------------------
    // The effective minimum is the strictest of: the property rule, any rate
    // rule covering the arrival night, and a per-date override on that night.
    const arrivalOverride = availability.get(checkIn)?.minNightsOverride ?? null;
    const rateMin = rateRules
      .filter((r) => r.enabled && r.minNights != null && checkIn >= r.startDate && checkIn <= r.endDate)
      .reduce((max, r) => Math.max(max, r.minNights!), 0);

    const effectiveMin = Math.max(stayRule.minNights, rateMin, arrivalOverride ?? 0);
    if (nights < effectiveMin) {
      errors.push({
        code: 'min_nights',
        message: `This stay requires at least ${effectiveMin} nights.`,
        meta: { required: effectiveMin, selected: nights },
      });
    }

    if (nights > stayRule.maxNights) {
      errors.push({
        code: 'max_nights',
        message: `This property can be booked for at most ${stayRule.maxNights} nights.`,
        meta: { max: stayRule.maxNights, selected: nights },
      });
    }

    // --- Lead time and booking horizon -----------------------------------
    const lead = daysUntil(checkIn, asOf);
    if (lead < 0) {
      errors.push({ code: 'advance_notice', message: 'Check-in cannot be in the past.' });
    } else if (lead < stayRule.advanceNoticeDays) {
      errors.push({
        code: 'advance_notice',
        message:
          stayRule.advanceNoticeDays === 1
            ? 'This host needs at least one day’s notice.'
            : `This host needs at least ${stayRule.advanceNoticeDays} days’ notice.`,
        meta: { required: stayRule.advanceNoticeDays, actual: lead },
      });
    }

    if (lead > stayRule.bookingWindowDays) {
      errors.push({
        code: 'booking_window',
        message: `This property is only bookable ${Math.floor(stayRule.bookingWindowDays / 30)} months ahead.`,
        meta: { windowDays: stayRule.bookingWindowDays },
      });
    }

    // --- Arrival / departure days ----------------------------------------
    if (stayRule.checkInDays.length > 0 && !stayRule.checkInDays.includes(dayOfWeek(checkIn))) {
      errors.push({
        code: 'check_in_day',
        message: `Stays here start on ${listDays(stayRule.checkInDays)}.`,
        meta: { allowed: stayRule.checkInDays },
      });
    }

    if (stayRule.checkOutDays.length > 0 && !stayRule.checkOutDays.includes(dayOfWeek(checkOut))) {
      errors.push({
        code: 'check_out_day',
        message: `Stays here end on ${listDays(stayRule.checkOutDays)}.`,
        meta: { allowed: stayRule.checkOutDays },
      });
    }

    // --- Turnover gap -----------------------------------------------------
    // Some hosts need a clear night either side for deep cleaning.
    if (stayRule.turnoverDays > 0) {
      const before = availability.get(addDays(checkIn, -1));
      const after = availability.get(checkOut);
      const beforeBusy = before && before.status !== 'available' && before.bookingId !== input.ignoreBookingId;
      const afterBusy = after && after.status !== 'available' && after.bookingId !== input.ignoreBookingId;
      if (beforeBusy || afterBusy) {
        errors.push({
          code: 'turnover',
          message: `This host needs ${stayRule.turnoverDays} night${stayRule.turnoverDays === 1 ? '' : 's'} between stays.`,
          meta: { turnoverDays: stayRule.turnoverDays },
        });
      }
    }
  }

  return errors;
}

function listDays(days: number[]): string {
  const names = days.slice().sort((a, b) => a - b).map((d) => WEEKDAYS[d] ?? String(d));
  if (names.length === 1) return `${names[0]}s`;
  return `${names.slice(0, -1).map((n) => `${n}s`).join(', ')} or ${names[names.length - 1]}s`;
}

/**
 * The nights a guest may still select, given a chosen arrival date. Powers the
 * date picker's "grey out anything that would be rejected" behaviour, so the
 * traveler never picks a range the server then refuses.
 */
export function selectableCheckOuts(
  checkIn: CalendarDate,
  availability: Map<CalendarDate, AvailabilityDay>,
  stayRule: StayRule | null,
  maxScan = 60,
): CalendarDate[] {
  const out: CalendarDate[] = [];
  const min = stayRule?.minNights ?? 1;
  const max = Math.min(stayRule?.maxNights ?? maxScan, maxScan);

  for (let n = 1; n <= max; n++) {
    const night = addDays(checkIn, n - 1);
    const day = availability.get(night);
    // Stop at the first taken night: everything past it is unreachable.
    if (!day || day.status !== 'available') break;
    if (n >= min) out.push(addDays(checkIn, n));
  }
  return out;
}
