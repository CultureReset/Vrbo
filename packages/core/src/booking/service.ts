/**
 * Booking lifecycle.
 *
 *   inquiry ──► pending ──► confirmed ──► checked_in ──► completed
 *                  │            │
 *                  ├─► declined ├─► cancelled
 *                  └─► expired  └─► cancelled
 *
 * Two rules govern everything here:
 *
 *  1. Nights are held in the same transaction that creates the reservation.
 *     Availability is the lock; there is no separate lock table to fall out of
 *     step with it.
 *  2. The quote is frozen onto the booking at creation. Later rate changes,
 *     new promotions or edited fees never alter a reservation that already
 *     exists — the stored `quote` is the contract.
 */

import type {
  Booking,
  BookingSource,
  BookingStatus,
  CalendarDate,
  GuestCounts,
  Quote,
} from '@vrbo/shared/types';
import { addDays, nightsBetween, nowISO, today } from '@vrbo/shared/dates';
import { conflict, forbidden, notFound, unprocessable } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  accounts as accountRepo,
  bookings as bookingRepo,
  messaging as messageRepo,
  misc as miscRepo,
  payments as paymentRepo,
  properties as propertyRepo,
  rates as rateRepo,
} from '@vrbo/db/repositories';
import { accountCommission, buildQuote, commissionFor, hostRevenueOf } from '../pricing/quote.ts';
import { getConfig } from '../modules/registry.ts';
import { computeRefund } from './cancellation.ts';
import { schedulePayments, refundPayments } from '../payments/service.ts';

/** Transitions the state machine permits. Anything else throws. */
const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  inquiry: ['pending', 'expired'],
  pending: ['confirmed', 'declined', 'expired', 'cancelled'],
  confirmed: ['checked_in', 'cancelled', 'completed'],
  checked_in: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
  declined: [],
  expired: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

function assertTransition(booking: Booking, to: BookingStatus): void {
  if (!canTransition(booking.status, to)) {
    throw unprocessable(
      `A ${booking.status} reservation cannot become ${to}.`,
      { from: booking.status, to },
    );
  }
}

// ---------------------------------------------------------------------------
// Creating a reservation
// ---------------------------------------------------------------------------

export type CreateBookingInput = {
  propertyId: string;
  travelerId: string;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  guests: GuestCounts;
  guestMessage?: string | null;
  source?: BookingSource;
  /** Primary guest details captured at checkout. */
  guest?: { firstName: string; lastName: string; email?: string | null; phone?: string | null };
  /** Host-created reservations skip lead-time rules and confirm immediately. */
  createdByHost?: boolean;
  /** Overrides the computed total. Host-entered manual bookings only. */
  overrideTotal?: number;
  asOf?: CalendarDate;
};

export type CreateBookingResult = {
  booking: Booking;
  quote: Quote;
};

/**
 * Quotes, validates and books in one transaction.
 *
 * Instant-book listings land in `confirmed`; everything else lands in
 * `pending` and holds the nights while the host decides, which is what stops a
 * request from being overtaken by a later instant booking.
 */
export function createBooking(
  input: CreateBookingInput,
  db: Db = defaultDb(),
): CreateBookingResult {
  const asOf = input.asOf ?? today();
  const property = propertyRepo.findPropertyById(input.propertyId, db);
  if (!property) throw notFound('Property');

  return db.tx(() => {
    const quote = buildQuote(
      {
        propertyId: input.propertyId,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        guests: input.guests,
      },
      {
        asOf,
        bypassStayRules: input.createdByHost,
        includeHostPayout: true,
      },
      db,
    );

    if (quote.errors.length > 0) {
      throw conflict(quote.errors[0].message, { errors: quote.errors });
    }

    // Re-check inside the transaction. The quote read availability a moment
    // ago; this is the check that actually races other bookings.
    if (!rateRepo.isRangeAvailable(input.propertyId, input.checkIn, input.checkOut, {}, db)) {
      throw conflict('Those dates were just taken. Please choose different dates.', {
        nights: rateRepo.blockedNightsIn(input.propertyId, input.checkIn, input.checkOut, db),
      });
    }

    const commissionPct = accountCommission(property.accountId, db);
    const hostRevenue = hostRevenueOf(quote);
    const commission = commissionFor(hostRevenue, commissionPct);
    const total = input.overrideTotal ?? quote.total;

    const instant = property.instantBook || input.createdByHost === true;
    const status: BookingStatus = instant ? 'confirmed' : 'pending';

    const booking = bookingRepo.createBooking(
      {
        propertyId: property.id,
        accountId: property.accountId,
        travelerId: input.travelerId,
        status,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        nights: nightsBetween(input.checkIn, input.checkOut),
        guests: input.guests,
        currency: quote.currency,
        quote,
        total,
        paidToDate: 0,
        refundedToDate: 0,
        hostPayout: hostRevenue - commission,
        commission,
        source: input.source ?? 'web',
        guestMessage: input.guestMessage ?? null,
        // A pending request lapses if the host does not answer in time.
        expiresAt: instant
          ? null
          : new Date(Date.now() + getConfig().pendingRequestTtlHours * 3_600_000).toISOString(),
        confirmedAt: instant ? nowISO() : null,
        cancelledAt: null,
        cancelledBy: null,
        cancellationReason: null,
      },
      db,
    );

    // Hold the nights. Pending and confirmed both occupy the calendar.
    rateRepo.setAvailabilityRange(
      property.id,
      input.checkIn,
      input.checkOut,
      { status: instant ? 'booked' : 'hold', bookingId: booking.id },
      db,
    );

    if (input.guest) {
      bookingRepo.addBookingGuest(
        booking.id,
        {
          firstName: input.guest.firstName,
          lastName: input.guest.lastName,
          email: input.guest.email ?? null,
          phone: input.guest.phone ?? null,
          isPrimary: true,
        },
        db,
      );
    }

    // Confirmed bookings start their payment schedule right away; a pending
    // request takes no money until the host accepts.
    if (instant) schedulePayments(booking, db);

    openThread(booking, input.guestMessage ?? null, db);

    miscRepo.recordAudit(
      {
        actorId: input.travelerId,
        actorRole: input.createdByHost ? 'host' : 'traveler',
        action: instant ? 'booking.created.instant' : 'booking.requested',
        entityType: 'booking',
        entityId: booking.id,
        changes: null,
      },
      db,
    );

    return { booking, quote };
  });
}

// ---------------------------------------------------------------------------
// Host decisions
// ---------------------------------------------------------------------------

export function confirmBooking(bookingId: string, actorId: string, db: Db = defaultDb()): Booking {
  return db.tx(() => {
    const booking = mustFind(bookingId, db);
    assertTransition(booking, 'confirmed');

    // The hold is ours already, but a host may have blocked the dates manually
    // while the request sat waiting.
    if (!rateRepo.isRangeAvailable(booking.propertyId, booking.checkIn, booking.checkOut, { ignoreBookingId: booking.id }, db)) {
      throw conflict('Those nights are no longer free.');
    }

    const updated = bookingRepo.updateBooking(
      bookingId,
      { status: 'confirmed', confirmedAt: nowISO(), expiresAt: null },
      db,
    )!;

    rateRepo.setAvailabilityRange(
      booking.propertyId,
      booking.checkIn,
      booking.checkOut,
      { status: 'booked', bookingId: booking.id },
      db,
    );

    schedulePayments(updated, db);
    systemMessage(updated, 'booking_confirmed', 'Your booking is confirmed.', db);
    audit(actorId, 'host', 'booking.confirmed', updated, db);
    return updated;
  });
}

export function declineBooking(
  bookingId: string,
  actorId: string,
  reason: string | null,
  db: Db = defaultDb(),
): Booking {
  return db.tx(() => {
    const booking = mustFind(bookingId, db);
    assertTransition(booking, 'declined');

    const updated = bookingRepo.updateBooking(
      bookingId,
      { status: 'declined', cancelledAt: nowISO(), cancelledBy: actorId, cancellationReason: reason },
      db,
    )!;

    releaseNights(booking, db);
    systemMessage(updated, 'booking_declined', 'The host declined this request.', db);
    audit(actorId, 'host', 'booking.declined', updated, db);
    return updated;
  });
}

/** Lapses a request the host never answered. Run by the scheduler. */
export function expireBooking(bookingId: string, db: Db = defaultDb()): Booking {
  return db.tx(() => {
    const booking = mustFind(bookingId, db);
    assertTransition(booking, 'expired');
    const updated = bookingRepo.updateBooking(bookingId, { status: 'expired', expiresAt: null }, db)!;
    releaseNights(booking, db);
    systemMessage(updated, 'booking_expired', 'This request expired before the host replied.', db);
    audit(null, 'system', 'booking.expired', updated, db);
    return updated;
  });
}

// ---------------------------------------------------------------------------
// Cancellation
// ---------------------------------------------------------------------------

export type CancelResult = {
  booking: Booking;
  refund: ReturnType<typeof computeRefund>;
};

export function cancelBooking(
  bookingId: string,
  actorId: string,
  opts: { reason?: string | null; byHost?: boolean; asOf?: CalendarDate } = {},
  db: Db = defaultDb(),
): CancelResult {
  return db.tx(() => {
    const booking = mustFind(bookingId, db);
    assertTransition(booking, 'cancelled');

    const property = propertyRepo.findPropertyById(booking.propertyId, db);
    const policy =
      (property?.cancellationPolicyId
        ? propertyRepo.findCancellationPolicy(property.cancellationPolicyId, db)
        : undefined) ?? booking.quote.cancellation;

    // A host cancelling on the guest always refunds in full — the guest did
    // nothing wrong and has to rebook at short notice.
    const refund = computeRefund(booking, policy, {
      asOf: opts.asOf,
      fullRefund: opts.byHost === true,
      commissionPct: accountCommission(booking.accountId, db),
    });

    refundPayments(booking, refund.totalRefund, opts.reason ?? 'Booking cancelled', db);

    const updated = bookingRepo.updateBooking(
      bookingId,
      {
        status: 'cancelled',
        cancelledAt: nowISO(),
        cancelledBy: actorId,
        cancellationReason: opts.reason ?? null,
        refundedToDate: booking.refundedToDate + refund.totalRefund,
        hostPayout: refund.hostRetains,
      },
      db,
    )!;

    releaseNights(booking, db);
    systemMessage(
      updated,
      'booking_cancelled',
      opts.byHost
        ? 'The host cancelled this reservation. You have been refunded in full.'
        : `This reservation was cancelled. ${refund.explanation}`,
      db,
    );
    audit(actorId, opts.byHost ? 'host' : 'traveler', 'booking.cancelled', updated, db);

    return { booking: updated, refund };
  });
}

// ---------------------------------------------------------------------------
// Stay progression
// ---------------------------------------------------------------------------

export function checkIn(bookingId: string, db: Db = defaultDb()): Booking {
  const booking = mustFind(bookingId, db);
  assertTransition(booking, 'checked_in');
  const updated = bookingRepo.updateBooking(bookingId, { status: 'checked_in' }, db)!;
  audit(null, 'system', 'booking.checked_in', updated, db);
  return updated;
}

export function complete(bookingId: string, db: Db = defaultDb()): Booking {
  const booking = mustFind(bookingId, db);
  assertTransition(booking, 'completed');
  const updated = bookingRepo.updateBooking(bookingId, { status: 'completed' }, db)!;
  systemMessage(updated, 'stay_completed', 'Your stay is complete. Leave a review?', db);
  audit(null, 'system', 'booking.completed', updated, db);
  return updated;
}

// ---------------------------------------------------------------------------
// Modifying dates
// ---------------------------------------------------------------------------

/**
 * Re-dates a reservation and re-prices it. The old nights are released and the
 * new ones taken inside one transaction, so a failed move never leaves the
 * calendar half-written.
 */
export function changeDates(
  bookingId: string,
  checkIn: CalendarDate,
  checkOut: CalendarDate,
  actorId: string,
  db: Db = defaultDb(),
): CreateBookingResult {
  return db.tx(() => {
    const booking = mustFind(bookingId, db);
    if (booking.status !== 'confirmed' && booking.status !== 'pending') {
      throw unprocessable(`A ${booking.status} reservation cannot be re-dated.`);
    }

    releaseNights(booking, db);

    const quote = buildQuote(
      { propertyId: booking.propertyId, checkIn, checkOut, guests: booking.guests },
      { bypassStayRules: true, includeHostPayout: true, ignoreBookingId: booking.id },
      db,
    );

    if (quote.errors.length > 0) {
      // Put the original nights back before surfacing the failure.
      rateRepo.setAvailabilityRange(
        booking.propertyId,
        booking.checkIn,
        booking.checkOut,
        { status: booking.status === 'confirmed' ? 'booked' : 'hold', bookingId: booking.id },
        db,
      );
      throw conflict(quote.errors[0].message, { errors: quote.errors });
    }

    const commissionPct = accountCommission(booking.accountId, db);
    const hostRevenue = hostRevenueOf(quote);
    const commission = commissionFor(hostRevenue, commissionPct);

    const updated = bookingRepo.updateBooking(
      bookingId,
      {
        checkIn,
        checkOut,
        nights: nightsBetween(checkIn, checkOut),
        quote,
        total: quote.total,
        hostPayout: hostRevenue - commission,
        commission,
      },
      db,
    )!;

    rateRepo.setAvailabilityRange(
      booking.propertyId,
      checkIn,
      checkOut,
      { status: booking.status === 'confirmed' ? 'booked' : 'hold', bookingId: booking.id },
      db,
    );

    systemMessage(updated, 'dates_changed', `Dates changed to ${checkIn} → ${checkOut}.`, db);
    audit(actorId, 'host', 'booking.dates_changed', updated, db);
    return { booking: updated, quote };
  });
}

// ---------------------------------------------------------------------------
// Access control
// ---------------------------------------------------------------------------

/** Throws unless the user is the traveler, an admin, or staff on the account. */
export function assertCanViewBooking(
  booking: Booking,
  user: { id: string; roles: string[] },
  db: Db = defaultDb(),
): void {
  if (user.roles.includes('admin')) return;
  if (booking.travelerId === user.id) return;
  const membership = accountRepo.findMembership(booking.accountId, user.id, db);
  if (membership && accountRepo.memberCanAccessProperty(membership, booking.propertyId)) return;
  throw forbidden('You do not have access to this reservation.');
}

export function assertCanManageBooking(
  booking: Booking,
  user: { id: string; roles: string[] },
  db: Db = defaultDb(),
): void {
  if (user.roles.includes('admin')) return;
  const membership = accountRepo.findMembership(booking.accountId, user.id, db);
  if (
    membership &&
    accountRepo.memberCanWrite(membership) &&
    accountRepo.memberCanAccessProperty(membership, booking.propertyId)
  ) {
    return;
  }
  throw forbidden('You do not have permission to manage this reservation.');
}

// ---------------------------------------------------------------------------

function mustFind(id: string, db: Db): Booking {
  const booking = bookingRepo.findBookingById(id, db);
  if (!booking) throw notFound('Reservation');
  return booking;
}

/** Returns the nights to the pool and clears the reservation link. */
function releaseNights(booking: Booking, db: Db): void {
  rateRepo.setAvailabilityRange(
    booking.propertyId,
    booking.checkIn,
    booking.checkOut,
    { status: 'available', bookingId: null },
    db,
  );
}

function openThread(booking: Booking, message: string | null, db: Db): void {
  const conversation = messageRepo.ensureConversation(
    {
      propertyId: booking.propertyId,
      accountId: booking.accountId,
      travelerId: booking.travelerId,
      bookingId: booking.id,
      subject: `Reservation ${booking.reference}`,
    },
    db,
  );

  if (message && message.trim()) {
    messageRepo.addMessage(
      {
        conversationId: conversation.id,
        senderId: booking.travelerId,
        senderRole: 'traveler',
        body: message.trim(),
      },
      db,
    );
  }

  messageRepo.addMessage(
    {
      conversationId: conversation.id,
      senderId: 'system',
      senderRole: 'system',
      body:
        booking.status === 'confirmed'
          ? `Booking ${booking.reference} confirmed for ${booking.checkIn} → ${booking.checkOut}.`
          : `Booking request ${booking.reference} sent for ${booking.checkIn} → ${booking.checkOut}.`,
      systemEvent: booking.status === 'confirmed' ? 'booking_confirmed' : 'booking_requested',
    },
    db,
  );
}

function systemMessage(booking: Booking, event: string, body: string, db: Db): void {
  const conversation = messageRepo.findConversationFor(booking.propertyId, booking.travelerId, db);
  if (!conversation) return;
  messageRepo.addMessage(
    { conversationId: conversation.id, senderId: 'system', senderRole: 'system', body, systemEvent: event },
    db,
  );
}

function audit(
  actorId: string | null,
  actorRole: 'traveler' | 'host' | 'admin' | 'system',
  action: string,
  booking: Booking,
  db: Db,
): void {
  miscRepo.recordAudit(
    { actorId, actorRole, action, entityType: 'booking', entityId: booking.id, changes: null },
    db,
  );
}

/** Reservations arriving today or tomorrow — the host dashboard's "arriving" list. */
export function upcomingArrivals(
  accountId: string,
  withinDays = 7,
  db: Db = defaultDb(),
): Booking[] {
  const from = today();
  return bookingRepo.listBookings(
    {
      accountId,
      statuses: ['confirmed'],
      from,
      to: addDays(from, withinDays),
      order: 'check_in ASC',
    },
    db,
  );
}

export function pendingRequests(accountId: string, db: Db = defaultDb()): Booking[] {
  return bookingRepo.listBookings(
    { accountId, statuses: ['pending'], order: 'created_at DESC' },
    db,
  );
}

/** Money still owed on a reservation. */
export function balanceDue(booking: Booking, db: Db = defaultDb()): number {
  const captured = paymentRepo.sumCapturedForBooking(booking.id, db);
  const refunded = paymentRepo.sumRefundedForBooking(booking.id, db);
  return Math.max(0, booking.total - (captured - refunded));
}
