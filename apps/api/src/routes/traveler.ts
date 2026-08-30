/** Signed-in traveler surface: trips, wishlists, inbox, reviews. */

import { forbidden, notFound } from '@vrbo/shared/errors';
import { today } from '@vrbo/shared/dates';
import { db } from '@vrbo/db/client';
import {
  bookings as bookingRepo,
  misc as miscRepo,
  properties as propertyRepo,
} from '@vrbo/db/repositories';
import {
  bookingService,
  cancellation,
  messagingService,
  paymentService,
  reviewService,
} from '@vrbo/core';
import { Router, created } from '../http/router.ts';
import { requireUser } from '../http/auth.ts';
import { date, guestsFrom, list, optionalInt, optionalStr, str } from '../http/params.ts';

export const travelerRoutes = new Router();

// ---------------------------------------------------------------------------
// Trips
// ---------------------------------------------------------------------------

/** A booking plus the listing card the trips screen renders beside it. */
function withProperty(booking: ReturnType<typeof bookingRepo.findBookingById>) {
  if (!booking) return null;
  const property = propertyRepo.findPropertyById(booking.propertyId, db());
  return {
    booking,
    property: property
      ? {
          id: property.id,
          title: property.title,
          city: property.city,
          region: property.region,
          country: property.country,
          propertyType: property.propertyType,
          photo: propertyRepo.listPhotos(property.id, db())[0]?.url ?? null,
          timezone: property.timezone,
          lat: property.lat,
          lng: property.lng,
        }
      : null,
  };
}

travelerRoutes.get('/bookings', (ctx) => {
  const user = requireUser(ctx);
  const scope = ctx.query.get('scope') ?? 'all';
  const now = today();

  const all = bookingRepo.listBookings(
    { travelerId: user.id, limit: 200, order: 'check_in DESC' },
    db(),
  );

  const upcoming = all.filter(
    (b) => ['pending', 'confirmed', 'checked_in'].includes(b.status) && b.checkOut >= now,
  );
  const past = all.filter((b) => b.status === 'completed' || (b.checkOut < now && b.status !== 'cancelled'));
  const cancelled = all.filter((b) => ['cancelled', 'declined', 'expired'].includes(b.status));

  const shape = (rows: typeof all) => rows.map((b) => withProperty(b));

  if (scope === 'upcoming') return { items: shape(upcoming) };
  if (scope === 'past') return { items: shape(past) };
  if (scope === 'cancelled') return { items: shape(cancelled) };

  return {
    upcoming: shape(upcoming),
    past: shape(past),
    cancelled: shape(cancelled),
  };
});

travelerRoutes.get('/bookings/:id', (ctx) => {
  const user = requireUser(ctx);
  const booking = bookingRepo.findBookingById(ctx.params.id, db());
  if (!booking) throw notFound('Reservation');
  bookingService.assertCanViewBooking(booking, user, db());

  const property = propertyRepo.loadPropertyDetail(booking.propertyId, db());
  const isTraveler = booking.travelerId === user.id;

  return {
    ...withProperty(booking),
    // The exact address is released only once a stay is confirmed.
    address:
      ['confirmed', 'checked_in', 'completed'].includes(booking.status) && property
        ? {
            address1: property.property.address1,
            address2: property.property.address2,
            city: property.property.city,
            region: property.property.region,
            postalCode: property.property.postalCode,
            country: property.property.country,
            lat: property.property.lat,
            lng: property.property.lng,
          }
        : null,
    houseRules: property?.houseRules ?? null,
    host: property?.host ?? null,
    guests: bookingRepo.listBookingGuests(booking.id, db()),
    payments: isTraveler ? paymentService.paymentSummary(booking.id, db()) : null,
    // What cancelling today would return, so the decision is never a surprise.
    refundPreview:
      ['pending', 'confirmed'].includes(booking.status) && property?.cancellationPolicy
        ? cancellation.previewRefund(booking, property.cancellationPolicy)
        : null,
    canCancel: ['pending', 'confirmed'].includes(booking.status),
    canReview:
      booking.status === 'completed' &&
      isTraveler &&
      !db().get('SELECT 1 FROM reviews WHERE booking_id = ? AND direction = ?', [booking.id, 'guest_to_host']),
  };
});

travelerRoutes.post('/bookings', (ctx) => {
  const user = requireUser(ctx);

  const result = bookingService.createBooking(
    {
      propertyId: str(ctx.body.propertyId, 'propertyId'),
      travelerId: user.id,
      checkIn: date(ctx.body.checkIn, 'checkIn'),
      checkOut: date(ctx.body.checkOut, 'checkOut'),
      guests: guestsFrom(ctx.body),
      guestMessage: optionalStr(ctx.body.message) ?? null,
      source: 'web',
      guest: {
        firstName: optionalStr(ctx.body.firstName) ?? user.firstName,
        lastName: optionalStr(ctx.body.lastName) ?? user.lastName,
        email: optionalStr(ctx.body.email) ?? user.email,
        phone: optionalStr(ctx.body.phone) ?? user.phone,
      },
    },
    db(),
  );

  return created(result);
});

travelerRoutes.post('/bookings/:id/cancel', (ctx) => {
  const user = requireUser(ctx);
  const booking = bookingRepo.findBookingById(ctx.params.id, db());
  if (!booking) throw notFound('Reservation');
  if (booking.travelerId !== user.id) throw forbidden('Only the guest can cancel their own trip.');

  return bookingService.cancelBooking(
    booking.id,
    user.id,
    { reason: optionalStr(ctx.body.reason) ?? null },
    db(),
  );
});

// ---------------------------------------------------------------------------
// Wishlists
// ---------------------------------------------------------------------------

travelerRoutes.get('/wishlists', (ctx) => {
  const user = requireUser(ctx);
  return miscRepo.listWishlists(user.id, db()).map((list) => ({
    ...list,
    properties: list.propertyIds
      .map((id) => propertyRepo.findPropertyById(id, db()))
      .filter(Boolean)
      .map((p) => propertyRepo.toSummary(p!, db())),
  }));
});

travelerRoutes.post('/wishlists', (ctx) => {
  const user = requireUser(ctx);
  return created(miscRepo.createWishlist(user.id, str(ctx.body.name, 'name'), db()));
});

travelerRoutes.patch('/wishlists/:id', (ctx) => {
  assertOwnsWishlist(ctx.params.id, requireUser(ctx).id);
  miscRepo.renameWishlist(ctx.params.id, str(ctx.body.name, 'name'), db());
  return miscRepo.findWishlist(ctx.params.id, db());
});

travelerRoutes.delete('/wishlists/:id', (ctx) => {
  assertOwnsWishlist(ctx.params.id, requireUser(ctx).id);
  miscRepo.deleteWishlist(ctx.params.id, db());
  return { ok: true };
});

/**
 * Toggles a property in a list. With no `wishlistId` the traveler's default
 * list is used, creating it on first save — the heart icon must never make the
 * user pick a list before it does anything.
 */
travelerRoutes.post('/wishlists/toggle', (ctx) => {
  const user = requireUser(ctx);
  const propertyId = str(ctx.body.propertyId, 'propertyId');

  let wishlistId = optionalStr(ctx.body.wishlistId);
  if (!wishlistId) {
    const lists = miscRepo.listWishlists(user.id, db());
    wishlistId = lists[0]?.id ?? miscRepo.createWishlist(user.id, 'My favourites', db()).id;
  } else {
    assertOwnsWishlist(wishlistId, user.id);
  }

  const contains = miscRepo.wishlistIdsContaining(user.id, propertyId, db()).includes(wishlistId);
  if (contains) miscRepo.removeFromWishlist(wishlistId, propertyId, db());
  else miscRepo.addToWishlist(wishlistId, propertyId, db());

  return { wishlistId, saved: !contains };
});

travelerRoutes.get('/saved-searches', (ctx) => miscRepo.listSavedSearches(requireUser(ctx).id, db()));

travelerRoutes.post('/saved-searches', (ctx) => {
  const user = requireUser(ctx);
  return created(
    miscRepo.createSavedSearch(
      user.id,
      str(ctx.body.name, 'name'),
      (ctx.body.params ?? {}) as Record<string, never>,
      Boolean(ctx.body.alertsEnabled),
      db(),
    ),
  );
});

travelerRoutes.delete('/saved-searches/:id', (ctx) => {
  requireUser(ctx);
  miscRepo.deleteSavedSearch(ctx.params.id, db());
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Messaging
// ---------------------------------------------------------------------------

travelerRoutes.get('/inbox', (ctx) => {
  const user = requireUser(ctx);
  return messagingService.inbox({ userId: user.id }, 'traveler', db());
});

travelerRoutes.get('/conversations/:id', (ctx) => {
  const user = requireUser(ctx);
  return messagingService.loadThread(ctx.params.id, user.id, db());
});

travelerRoutes.post('/conversations/:id/messages', (ctx) => {
  const user = requireUser(ctx);
  return created(messagingService.reply(ctx.params.id, user.id, str(ctx.body.body, 'body'), db()));
});

travelerRoutes.post('/properties/:id/inquire', (ctx) => {
  const user = requireUser(ctx);
  return created(
    messagingService.startInquiry(
      { propertyId: ctx.params.id, travelerId: user.id, body: str(ctx.body.body, 'body') },
      db(),
    ),
  );
});

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

travelerRoutes.get('/reviews/pending', (ctx) =>
  reviewService
    .reviewableStays(requireUser(ctx).id, db())
    .map((stay) => {
      const property = propertyRepo.findPropertyById(stay.propertyId, db());
      return {
        ...stay,
        property: property
          ? {
              id: property.id,
              title: property.title,
              city: property.city,
              region: property.region,
              photo: propertyRepo.listPhotos(property.id, db())[0]?.url ?? null,
            }
          : null,
      };
    }),
);

travelerRoutes.post('/reviews', (ctx) => {
  const user = requireUser(ctx);
  return created(
    reviewService.submitReview(
      {
        bookingId: str(ctx.body.bookingId, 'bookingId'),
        authorId: user.id,
        overall: Number(ctx.body.overall),
        categories: (ctx.body.categories ?? null) as null,
        title: optionalStr(ctx.body.title) ?? null,
        body: str(ctx.body.body, 'body'),
      },
      db(),
    ),
  );
});

// ---------------------------------------------------------------------------

function assertOwnsWishlist(wishlistId: string, userId: string): void {
  const row = db().get<{ user_id: string }>('SELECT user_id FROM wishlists WHERE id = ?', [wishlistId]);
  if (!row) throw notFound('Wishlist');
  if (row.user_id !== userId) throw forbidden('That list belongs to someone else.');
}
