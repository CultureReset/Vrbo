/** Everything a signed-out visitor can reach: search, listings, quotes, iCal. */

import { notFound } from '@vrbo/shared/errors';
import { addDays, today } from '@vrbo/shared/dates';
import { db } from '@vrbo/db/client';
import { misc as miscRepo, properties as propertyRepo, reviews as reviewRepo } from '@vrbo/db/repositories';
import {
  buildQuote,
  popularDestinations,
  search,
  selectableCheckOuts,
  unavailableNights,
  icalService,
} from '@vrbo/core';
import { rates as rateRepo } from '@vrbo/db/repositories';
import { Router, raw } from '../http/router.ts';
import { date, guestsFrom, optionalDate, optionalInt, searchParamsFrom } from '../http/params.ts';

export const publicRoutes = new Router();

publicRoutes.get('/search', (ctx) => search(searchParamsFrom(ctx.query), db()));

publicRoutes.get('/destinations', (ctx) =>
  popularDestinations(optionalInt(ctx.query.get('limit'), 8) ?? 8, db()),
);

publicRoutes.get('/amenities', () => propertyRepo.listAllAmenities(db()));

publicRoutes.get('/cancellation-policies', () => propertyRepo.listCancellationPolicies(db()));

/**
 * The whole listing page in one response: content, host, reviews, policies,
 * and — when dates were supplied — a priced quote for them.
 */
publicRoutes.get('/properties/:id', (ctx) => {
  const detail = propertyRepo.loadPropertyDetail(ctx.params.id, db());
  if (!detail) throw notFound('Listing');

  // Draft and archived listings are only visible to people who can edit them.
  if (detail.property.status !== 'published') {
    const isStaff =
      ctx.user &&
      (ctx.user.roles.includes('admin') ||
        db().get('SELECT 1 FROM account_members WHERE account_id = ? AND user_id = ?', [
          detail.property.accountId,
          ctx.user.id,
        ]));
    if (!isStaff) throw notFound('Listing');
  }

  const checkIn = optionalDate(ctx.query.get('checkIn'));
  const checkOut = optionalDate(ctx.query.get('checkOut'));

  const quote =
    checkIn && checkOut
      ? buildQuote(
          { propertyId: detail.property.id, checkIn, checkOut, guests: guestsFrom(ctx.query) },
          {},
          db(),
        )
      : null;

  // Saved state so the heart renders correctly on first paint.
  const savedIn = ctx.user ? miscRepo.wishlistIdsContaining(ctx.user.id, detail.property.id, db()) : [];

  return { ...detail, quote, savedIn };
});

/** Nights that are taken, so the date picker can grey them out. */
publicRoutes.get('/properties/:id/availability', (ctx) => {
  const from = optionalDate(ctx.query.get('from')) ?? today();
  const to = optionalDate(ctx.query.get('to')) ?? addDays(from, 365);

  rateRepo.ensureAvailabilityRange(ctx.params.id, from, addDays(to, 1), db());

  const days = rateRepo.listAvailability(ctx.params.id, from, to, db());
  const stayRule = rateRepo.findStayRule(ctx.params.id, db());

  return {
    from,
    to,
    unavailable: unavailableNights(ctx.params.id, from, to, db()),
    // Minimum-stay per night, so the picker can enforce it as the user drags.
    minNights: Object.fromEntries(
      days.filter((d) => d.minNightsOverride != null).map((d) => [d.date, d.minNightsOverride]),
    ),
    stayRule,
  };
});

/** Valid check-out dates for a chosen arrival — drives the picker's second half. */
publicRoutes.get('/properties/:id/checkouts', (ctx) => {
  const checkIn = date(ctx.query.get('checkIn'), 'checkIn');
  const horizon = addDays(checkIn, 90);
  rateRepo.ensureAvailabilityRange(ctx.params.id, checkIn, horizon, db());

  return {
    checkIn,
    options: selectableCheckOuts(
      checkIn,
      rateRepo.availabilityMap(ctx.params.id, checkIn, horizon, db()),
      rateRepo.findStayRule(ctx.params.id, db()) ?? null,
    ),
  };
});

/**
 * Prices a stay. Always 200 — an unbookable stay comes back with `errors`
 * populated so the booking panel can explain the problem in place rather than
 * treating it as a request failure.
 */
publicRoutes.get('/properties/:id/quote', (ctx) => {
  const property = propertyRepo.findPropertyById(ctx.params.id, db());
  if (!property) throw notFound('Listing');

  return buildQuote(
    {
      propertyId: property.id,
      checkIn: date(ctx.query.get('checkIn'), 'checkIn'),
      checkOut: date(ctx.query.get('checkOut'), 'checkOut'),
      guests: guestsFrom(ctx.query),
    },
    {},
    db(),
  );
});

publicRoutes.get('/properties/:id/reviews', (ctx) => {
  const page = optionalInt(ctx.query.get('page'), 1) ?? 1;
  const pageSize = optionalInt(ctx.query.get('pageSize'), 10) ?? 10;

  return {
    summary: reviewRepo.reviewSummary(ctx.params.id, db()),
    items: reviewRepo.listReviewsForProperty(
      ctx.params.id,
      { limit: pageSize, offset: (page - 1) * pageSize },
      db(),
    ),
    page,
    pageSize,
  };
});

/** Other listings from the same host. */
publicRoutes.get('/properties/:id/related', (ctx) => {
  const property = propertyRepo.findPropertyById(ctx.params.id, db());
  if (!property) throw notFound('Listing');

  return propertyRepo
    .listPropertiesByAccount(property.accountId, { status: 'published' }, db())
    .filter((p) => p.id !== property.id)
    .slice(0, 6)
    .map((p) => propertyRepo.toSummary(p, db()));
});

/**
 * Public iCal feed. The token is the only credential, which is why it is
 * high-entropy and rotatable from the channel settings screen.
 */
publicRoutes.get('/ical/:token', (ctx) => {
  const token = ctx.params.token.replace(/\.ics$/i, '');
  const connection = miscRepo.findChannelByExportToken(token, db());
  if (!connection || !connection.enabled || connection.direction === 'import') {
    throw notFound('Calendar feed');
  }

  return raw(200, icalService.exportCalendar(connection.propertyId, {}, db()), {
    'content-type': 'text/calendar; charset=utf-8',
    'content-disposition': `attachment; filename="${connection.propertyId}.ics"`,
    'cache-control': 'no-cache',
  });
});
