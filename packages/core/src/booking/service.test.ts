import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, type TestContext } from '@vrbo/db/testing';
import { bookings as bookingRepo, payments as paymentRepo, rates as rateRepo } from '@vrbo/db/repositories';
import { addDays, today } from '@vrbo/shared/dates';
import { isAppError } from '@vrbo/shared/errors';
import '../bootstrap.ts';
import { cancelBooking, canTransition, changeDates, confirmBooking, createBooking, declineBooking } from './service.ts';
import { computeRefund, resolveTier } from './cancellation.ts';
import { buildQuote } from '../pricing/quote.ts';
import { paymentSummary } from '../payments/service.ts';

let ctx: TestContext;

before(() => {
  ctx = createTestDatabase();
});
after(() => ctx.close());

const guests = { adults: 2, children: 0, infants: 0, pets: 0 };

/**
 * Finds a window that genuinely satisfies the property's own rules — arrival
 * days, minimum stay, owner-blocked nights and the booking horizon are all
 * real in the seed, so hard-coded dates make brittle fixtures. Scans forward
 * from `offset` and grows the stay when a rate rule demands a longer minimum.
 */
function findWindow(key: string, offset: number, nights: number) {
  const propertyId = ctx.property(key);
  let want = nights;

  for (let i = 0; i < 200; i++) {
    const checkIn = addDays(today(), offset + i);
    const quote = buildQuote(
      { propertyId, checkIn, checkOut: addDays(checkIn, want), guests },
      {},
      ctx.db,
    );
    if (quote.errors.length === 0) return { checkIn, checkOut: addDays(checkIn, want), nights: want };

    const minNights = quote.errors.find((e) => e.code === 'min_nights');
    if (minNights) {
      want = Math.max(want, Number((minNights.meta as { required?: number })?.required ?? want));
    }
  }
  throw new Error(`No bookable ${nights}-night window for ${key} near +${offset} days.`);
}

function book(key: string, offset: number, nights = 4, overrides = {}) {
  const window = findWindow(key, offset, nights);
  return createBooking(
    {
      propertyId: ctx.property(key),
      travelerId: ctx.user('trav_jordan'),
      checkIn: window.checkIn,
      checkOut: window.checkOut,
      guests,
      guest: { firstName: 'Jordan', lastName: 'Mitchell', email: 'jordan@example.com' },
      ...overrides,
    },
    ctx.db,
  );
}

test('instant-book listings confirm immediately and take the calendar', () => {
  const { booking } = book('destin_condo', 400, 4);
  assert.equal(booking.status, 'confirmed');
  assert.ok(booking.confirmedAt);
  assert.equal(booking.expiresAt, null);

  const nights = rateRepo.listAvailability(booking.propertyId, booking.checkIn, addDays(booking.checkOut, -1), ctx.db);
  assert.equal(nights.length, booking.nights);
  assert.ok(nights.every((n) => n.status === 'booked' && n.bookingId === booking.id));
});

test('request-to-book listings hold the nights while pending, and expire with a deadline', () => {
  const { booking } = book('scottsdale_villa', 300, 5);
  assert.equal(booking.status, 'pending');
  assert.ok(booking.expiresAt, 'a pending request must carry a decision deadline');

  const nights = rateRepo.listAvailability(booking.propertyId, booking.checkIn, addDays(booking.checkOut, -1), ctx.db);
  assert.ok(nights.every((n) => n.status === 'hold'), 'pending requests hold, they do not book');
});

test('a pending request takes no money until the host accepts', () => {
  const { booking } = book('scottsdale_villa', 340, 4);
  assert.equal(paymentRepo.listPayments(booking.id, ctx.db).length, 0);

  const confirmed = confirmBooking(booking.id, ctx.user('host_desert'), ctx.db);
  assert.equal(confirmed.status, 'confirmed');
  assert.ok(paymentRepo.listPayments(booking.id, ctx.db).length > 0, 'confirming schedules payment');
});

test('double-booking the same nights is refused', () => {
  const { booking } = book('parkcity_condo', 430, 4);
  const overlapStart = addDays(booking.checkIn, 2); // overlaps the last two nights

  assert.throws(
    () =>
      createBooking(
        {
          propertyId: ctx.property('parkcity_condo'),
          travelerId: ctx.user('trav_sam'),
          checkIn: overlapStart,
          checkOut: addDays(overlapStart, 4),
          guests,
        },
        ctx.db,
      ),
    (err: unknown) => isAppError(err) && err.status === 409,
  );
});

test('back-to-back stays are allowed — check-out morning is check-in day', () => {
  const { booking } = book('tahoe_cabin', 200, 3);
  const next = createBooking(
    {
      propertyId: ctx.property('tahoe_cabin'),
      travelerId: ctx.user('trav_sam'),
      checkIn: booking.checkOut,
      checkOut: addDays(booking.checkOut, booking.nights),
      guests,
    },
    ctx.db,
  );
  assert.equal(next.booking.status, 'confirmed');
});

test('declining releases the held nights', () => {
  const { booking } = book('scottsdale_villa', 380, 4);
  declineBooking(booking.id, ctx.user('host_desert'), 'Blocked for owner use', ctx.db);

  const nights = rateRepo.listAvailability(booking.propertyId, booking.checkIn, addDays(booking.checkOut, -1), ctx.db);
  assert.ok(nights.every((n) => n.status === 'available' && n.bookingId === null));
});

test('the state machine refuses illegal transitions', () => {
  assert.equal(canTransition('pending', 'confirmed'), true);
  assert.equal(canTransition('completed', 'cancelled'), false);
  assert.equal(canTransition('cancelled', 'confirmed'), false);
  assert.equal(canTransition('declined', 'confirmed'), false);

  const { booking } = book('destin_condo', 200, 3);
  cancelBooking(booking.id, ctx.user('trav_jordan'), {}, ctx.db);
  assert.throws(() => confirmBooking(booking.id, ctx.user('host_coastal'), ctx.db), /cannot become/);
});

test('cancelling refunds per policy, releases nights and voids future instalments', () => {
  // 300 days out on a Moderate policy: full refund, and a deposit/balance split.
  const { booking } = book('destin_condo', 300, 5);
  const before = paymentSummary(booking.id, ctx.db);
  assert.ok(before.scheduled > 0, 'a distant stay should have a scheduled balance');

  const { booking: cancelled, refund } = cancelBooking(
    booking.id,
    ctx.user('trav_jordan'),
    { reason: 'Plans changed' },
    ctx.db,
  );

  assert.equal(cancelled.status, 'cancelled');
  assert.equal(refund.refundPct, 100, 'Moderate refunds fully at 30+ days');

  const after = paymentSummary(booking.id, ctx.db);
  assert.equal(after.scheduled, 0, 'unpaid instalments must be voided, not left to fire');
  assert.ok(after.refunded > 0);
  // Never refund more than was actually captured.
  assert.ok(after.refunded <= before.paid);

  const nights = rateRepo.listAvailability(booking.propertyId, booking.checkIn, addDays(booking.checkOut, -1), ctx.db);
  assert.ok(nights.every((n) => n.status === 'available'));
});

test('a host cancellation always refunds the guest in full', () => {
  // 3 days out — the guest's own policy would refund nothing.
  const { booking } = book('destin_condo', 3, 3);
  const { refund } = cancelBooking(
    booking.id,
    ctx.user('host_coastal'),
    { byHost: true, reason: 'Burst pipe' },
    ctx.db,
  );
  assert.equal(refund.refundPct, 100);
  assert.equal(refund.totalRefund, booking.total);
  assert.equal(refund.guestForfeits, 0);
});

test('refund never exceeds the booking total, at any lead time', () => {
  for (const offset of [1, 10, 45, 120, 300]) {
    const { booking } = book('gatlinburg_cabin', offset, 3);
    const policy = booking.quote.cancellation;
    const refund = computeRefund(booking, policy, { asOf: today() });
    assert.ok(refund.totalRefund <= booking.total, `refund exceeded total at ${offset} days`);
    assert.ok(refund.totalRefund >= 0);
    assert.equal(refund.totalRefund + refund.guestForfeits, booking.total);
  }
});

test('the most generous qualifying refund tier wins', () => {
  const policy = {
    id: 'p',
    code: 'test',
    label: 'Test',
    description: '',
    tiers: [
      { daysBeforeCheckIn: 60, refundPct: 100, label: '100% at 60+' },
      { daysBeforeCheckIn: 30, refundPct: 50, label: '50% at 30+' },
      { daysBeforeCheckIn: 0, refundPct: 0, label: 'nothing' },
    ],
    refundCleaningAlways: true,
    refundServiceFee: false,
  };

  assert.equal(resolveTier(policy, 90)?.refundPct, 100);
  assert.equal(resolveTier(policy, 60)?.refundPct, 100, 'the boundary is inclusive');
  assert.equal(resolveTier(policy, 59)?.refundPct, 50);
  assert.equal(resolveTier(policy, 30)?.refundPct, 50);
  assert.equal(resolveTier(policy, 29)?.refundPct, 0);
  assert.equal(resolveTier(policy, -5)?.refundPct, 0, 'cancelling after check-in refunds nothing');
});

test('re-dating moves the calendar atomically and re-prices the stay', () => {
  const { booking } = book('palmsprings_house', 250, 4);
  const originalCheckIn = booking.checkIn;

  const moved = changeDates(
    booking.id,
    addDays(originalCheckIn, 30),
    addDays(originalCheckIn, 30 + booking.nights + 2),
    ctx.user('host_desert'),
    ctx.db,
  );

  assert.equal(moved.booking.nights, booking.nights + 2);
  assert.notEqual(moved.booking.total, booking.total, 'a longer stay must re-price');

  const oldNights = rateRepo.listAvailability(booking.propertyId, originalCheckIn, addDays(originalCheckIn, booking.nights - 1), ctx.db);
  assert.ok(oldNights.every((n) => n.status === 'available'), 'the original nights must be released');

  const newNights = rateRepo.listAvailability(
    booking.propertyId,
    moved.booking.checkIn,
    addDays(moved.booking.checkOut, -1),
    ctx.db,
  );
  assert.ok(newNights.every((n) => n.status === 'booked'));
});

test('a failed re-date leaves the original reservation untouched', () => {
  // Two stays on one property. Moving the first onto the second's nights must
  // fail, and must not damage the first — the release-and-retake has to be
  // all-or-nothing.
  const first = book('brokenbow_treehouse', 260, 3).booking;
  const second = book('brokenbow_treehouse', 300, 3).booking;

  assert.throws(
    () => changeDates(first.id, second.checkIn, second.checkOut, ctx.user('host_smoky'), ctx.db),
    (err: unknown) => isAppError(err) && err.status === 409,
  );

  const nights = rateRepo.listAvailability(first.propertyId, first.checkIn, addDays(first.checkOut, -1), ctx.db);
  assert.ok(
    nights.every((n) => n.status === 'booked' && n.bookingId === first.id),
    'the reservation must survive a rejected move intact',
  );

  const reloaded = bookingRepo.findBookingById(first.id, ctx.db)!;
  assert.equal(reloaded.checkIn, first.checkIn);
  assert.equal(reloaded.nights, first.nights);

  // And the reservation it collided with is undisturbed too.
  const other = rateRepo.listAvailability(second.propertyId, second.checkIn, addDays(second.checkOut, -1), ctx.db);
  assert.ok(other.every((n) => n.bookingId === second.id));
});

test('a host may re-date beyond the listing maximum — stay rules are theirs to waive', () => {
  const { booking } = book('brokenbow_treehouse', 340, 3);

  // Clear the target range first: this test is about waiving the 21-night
  // maximum, not about owner-blocked nights, which are enforced regardless.
  rateRepo.setAvailabilityRange(
    booking.propertyId,
    addDays(booking.checkIn, 3),
    addDays(booking.checkIn, 30),
    { status: 'available', bookingId: null, note: null },
    ctx.db,
  );

  const moved = changeDates(
    booking.id,
    booking.checkIn,
    addDays(booking.checkIn, 30),
    ctx.user('host_smoky'),
    ctx.db,
  );
  assert.equal(moved.booking.nights, 30);
});

test('minimum-stay rules are enforced at booking time', () => {
  // Maui requires 5 nights. Bypass the window helper deliberately: this test
  // exists to prove a too-short stay is rejected, not to find a valid one.
  const checkIn = addDays(today(), 270);
  assert.throws(
    () =>
      createBooking(
        {
          propertyId: ctx.property('maui_villa'),
          travelerId: ctx.user('trav_lena'),
          checkIn,
          checkOut: addDays(checkIn, 2),
          guests,
        },
        ctx.db,
      ),
    (err: unknown) => isAppError(err) && /at least 5 nights/.test(err.message),
  );
});

test('arrival-day rules are enforced — the OBX house is Saturday-to-Saturday', () => {
  // Find a non-Saturday inside the peak window.
  const checkIn = addDays(today(), 200);
  const err = (() => {
    try {
      createBooking(
        {
          propertyId: ctx.property('obx_house'),
          travelerId: ctx.user('trav_sam'),
          checkIn,
          checkOut: addDays(checkIn, 7),
          guests,
        },
        ctx.db,
      );
      return null;
    } catch (e) {
      return e;
    }
  })();

  const dow = new Date(`${checkIn}T00:00:00Z`).getUTCDay();
  if (dow !== 6) {
    assert.ok(err, 'a non-Saturday arrival must be refused');
  }
});
