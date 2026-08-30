/**
 * Partner surface: onboarding, listing management, the PMS calendar,
 * reservations, earnings, team and channel sync.
 *
 * Every route resolves a `PartnerContext` first, which settles three questions
 * before any work happens: which account is being acted on, whether this member
 * may write, and which properties they are scoped to.
 */

import { badRequest, forbidden, notFound } from '@vrbo/shared/errors';
import { addDays, today } from '@vrbo/shared/dates';
import { db } from '@vrbo/db/client';
import {
  accounts as accountRepo,
  bookings as bookingRepo,
  misc as miscRepo,
  payments as paymentRepo,
  properties as propertyRepo,
  rates as rateRepo,
  reviews as reviewRepo,
  users as userRepo,
} from '@vrbo/db/repositories';
import {
  accountCalendar,
  analytics,
  bookingService,
  buildCalendar,
  icalService,
  messagingService,
  monthlySummary,
  onboarding,
  paymentService,
  payoutService,
  reviewService,
} from '@vrbo/core';
import { Router, created } from '../http/router.ts';
import { assertPropertyAccess, requirePartner, requireUser } from '../http/auth.ts';
import {
  bool,
  date,
  guestsFrom,
  int,
  list,
  optionalDate,
  optionalInt,
  optionalStr,
  pick,
  str,
} from '../http/params.ts';

export const partnerRoutes = new Router();

// ---------------------------------------------------------------------------
// Onboarding
// ---------------------------------------------------------------------------

/** Creates the partner account and its first draft listing. */
partnerRoutes.post('/onboarding/start', (ctx) => {
  const user = requireUser(ctx);
  return created(
    onboarding.startOnboarding(
      {
        userId: user.id,
        displayName: str(ctx.body.displayName, 'displayName'),
        type: (optionalStr(ctx.body.type) as 'individual') ?? 'individual',
        legalName: optionalStr(ctx.body.legalName) ?? null,
      },
      db(),
    ),
  );
});

partnerRoutes.get('/onboarding/steps', () => onboarding.stepDefinitions());

partnerRoutes.get('/onboarding', (ctx) => {
  const partner = requirePartner(ctx);
  return onboarding.progress(partner.accountId, ctx.query.get('propertyId'), db());
});

partnerRoutes.post('/onboarding/step', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return onboarding.advanceTo(partner.accountId, str(ctx.body.step, 'step') as 'photos', db());
});

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

partnerRoutes.get('/account', (ctx) => {
  const partner = requirePartner(ctx);
  const account = accountRepo.findAccountById(partner.accountId, db());
  if (!account) throw notFound('Account');
  return {
    account,
    membership: partner.membership,
    payoutMethods: accountRepo.listPayoutMethods(partner.accountId, db()),
  };
});

partnerRoutes.patch('/account', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const patch = pick(ctx.body, ['displayName', 'legalName', 'supportEmail', 'supportPhone', 'currency', 'type']);
  return accountRepo.updateAccount(partner.accountId, patch, db());
});

// --- Team ---

partnerRoutes.get('/team', (ctx) => {
  const partner = requirePartner(ctx);
  return accountRepo.listMembers(partner.accountId, db()).map((member) => {
    const user = userRepo.findUserById(member.userId, db());
    return {
      ...member,
      user: user
        ? { id: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email, avatarUrl: user.avatarUrl }
        : null,
    };
  });
});

/** Invites by email, creating a shell user if that address is new. */
partnerRoutes.post('/team', (ctx) => {
  const partner = requirePartner(ctx);
  if (partner.membership.role !== 'owner') throw forbidden('Only the account owner can manage the team.');

  const email = str(ctx.body.email, 'email').toLowerCase();
  const role = str(ctx.body.role, 'role') as 'manager';

  let user = userRepo.findUserByEmail(email, db());
  if (!user) {
    user = userRepo.createUser(
      {
        email,
        // No usable password: the invitee sets one through a reset flow.
        passwordHash: 'invited',
        firstName: optionalStr(ctx.body.firstName) ?? email.split('@')[0],
        lastName: optionalStr(ctx.body.lastName) ?? '',
        roles: ['host'],
      },
      db(),
    );
  } else {
    userRepo.grantRole(user.id, 'host', db());
  }

  return created(
    accountRepo.addMember(partner.accountId, user.id, role, list(ctx.body.propertyIds), db()),
  );
});

partnerRoutes.patch('/team/:id', (ctx) => {
  const partner = requirePartner(ctx);
  if (partner.membership.role !== 'owner') throw forbidden('Only the account owner can manage the team.');
  accountRepo.updateMember(
    ctx.params.id,
    {
      role: optionalStr(ctx.body.role) as 'manager' | undefined,
      propertyIds: ctx.body.propertyIds !== undefined ? list(ctx.body.propertyIds) : undefined,
    },
    db(),
  );
  return { ok: true };
});

partnerRoutes.delete('/team/:id', (ctx) => {
  const partner = requirePartner(ctx);
  if (partner.membership.role !== 'owner') throw forbidden('Only the account owner can manage the team.');
  if (ctx.params.id === partner.membership.id) throw badRequest('You cannot remove yourself from the account.');
  accountRepo.removeMember(ctx.params.id, db());
  return { ok: true };
});

// --- Payout methods ---

partnerRoutes.get('/payout-methods', (ctx) =>
  accountRepo.listPayoutMethods(requirePartner(ctx).accountId, db()),
);

partnerRoutes.post('/payout-methods', (ctx) => {
  const partner = requirePartner(ctx);
  if (!partner.canManageFinances) throw forbidden('Your role cannot change payout details.');

  return created(
    accountRepo.createPayoutMethod(
      {
        accountId: partner.accountId,
        type: (optionalStr(ctx.body.type) as 'bank_transfer') ?? 'bank_transfer',
        last4: str(ctx.body.last4, 'last4').slice(-4),
        accountHolder: str(ctx.body.accountHolder, 'accountHolder'),
        bankName: optionalStr(ctx.body.bankName) ?? null,
        country: optionalStr(ctx.body.country) ?? 'US',
        isDefault: bool(ctx.body.isDefault) ?? true,
      },
      db(),
    ),
  );
});

partnerRoutes.delete('/payout-methods/:id', (ctx) => {
  const partner = requirePartner(ctx);
  if (!partner.canManageFinances) throw forbidden('Your role cannot change payout details.');
  accountRepo.deletePayoutMethod(ctx.params.id, db());
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

partnerRoutes.get('/properties', (ctx) => {
  const partner = requirePartner(ctx);
  return propertyRepo
    .listPropertiesByAccount(partner.accountId, { propertyIds: partner.scopedPropertyIds }, db())
    .map((property) => ({
      property,
      photo: propertyRepo.listPhotos(property.id, db())[0]?.url ?? null,
      upcoming: bookingRepo.countBookings(
        { propertyId: property.id, statuses: ['confirmed', 'checked_in'], from: today() },
        db(),
      ),
      pending: bookingRepo.countBookings({ propertyId: property.id, statuses: ['pending'] }, db()),
    }));
});

partnerRoutes.post('/properties', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return created(onboarding.addListing(partner.accountId, db()));
});

partnerRoutes.get('/properties/:id', (ctx) => {
  const partner = requirePartner(ctx);
  assertPropertyAccess(partner, ctx.params.id);
  const detail = propertyRepo.loadPropertyDetail(ctx.params.id, db());
  if (!detail) throw notFound('Listing');
  return {
    ...detail,
    channels: miscRepo.listChannels(ctx.params.id, db()),
    onboarding: onboarding.progress(partner.accountId, ctx.params.id, db()),
  };
});

/** Fields the listing editor may set. Anything else is ignored. */
const EDITABLE_PROPERTY_FIELDS = [
  'title',
  'headline',
  'description',
  'propertyType',
  'spaceType',
  'maxGuests',
  'bedrooms',
  'beds',
  'bathrooms',
  'sizeSqft',
  'address1',
  'address2',
  'city',
  'region',
  'postalCode',
  'country',
  'lat',
  'lng',
  'locationPrecision',
  'timezone',
  'currency',
  'baseNightlyRate',
  'cleaningFee',
  'securityDeposit',
  'cancellationPolicyId',
  'instantBook',
] as const;

partnerRoutes.patch('/properties/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);

  const before = propertyRepo.findPropertyById(ctx.params.id, db());
  if (!before) throw notFound('Listing');

  const patch = pick(ctx.body, EDITABLE_PROPERTY_FIELDS);
  const updated = propertyRepo.updateProperty(ctx.params.id, patch, db());

  miscRepo.recordAudit(
    {
      actorId: partner.user.id,
      actorRole: 'host',
      action: 'property.updated',
      entityType: 'property',
      entityId: ctx.params.id,
      changes: miscRepo.diff(before as unknown as Record<string, unknown>, patch),
      ip: ctx.ip,
    },
    db(),
  );

  return updated;
});

partnerRoutes.post('/properties/:id/publish', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  return onboarding.publishListing(ctx.params.id, db());
});

partnerRoutes.post('/properties/:id/unpublish', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  return onboarding.unpublishListing(ctx.params.id, db());
});

partnerRoutes.delete('/properties/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  propertyRepo.deleteProperty(ctx.params.id, db());
  return { ok: true };
});

// --- Photos ---

partnerRoutes.post('/properties/:id/photos', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  return created(
    propertyRepo.addPhoto(
      ctx.params.id,
      {
        url: str(ctx.body.url, 'url'),
        caption: optionalStr(ctx.body.caption) ?? null,
        room: optionalStr(ctx.body.room) ?? null,
        width: optionalInt(ctx.body.width, 1600),
        height: optionalInt(ctx.body.height, 1067),
      },
      db(),
    ),
  );
});

partnerRoutes.patch('/properties/:id/photos/:photoId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  propertyRepo.updatePhoto(ctx.params.photoId, pick(ctx.body, ['caption', 'room']), db());
  return { ok: true };
});

partnerRoutes.delete('/properties/:id/photos/:photoId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  propertyRepo.deletePhoto(ctx.params.photoId, db());
  return { ok: true };
});

partnerRoutes.put('/properties/:id/photos/order', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  propertyRepo.reorderPhotos(ctx.params.id, list(ctx.body.order), db());
  return propertyRepo.listPhotos(ctx.params.id, db());
});

// --- Content sections ---

partnerRoutes.put('/properties/:id/amenities', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  propertyRepo.setPropertyAmenities(ctx.params.id, list(ctx.body.amenityIds), db());
  return propertyRepo.listPropertyAmenities(ctx.params.id, db());
});

partnerRoutes.put('/properties/:id/bedrooms', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  const rooms = (ctx.body.rooms ?? []) as { name: string; beds: { type: string; count: number }[] }[];
  propertyRepo.setBedrooms(ctx.params.id, rooms as never, db());
  return propertyRepo.listBedrooms(ctx.params.id, db());
});

partnerRoutes.patch('/properties/:id/house-rules', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  return propertyRepo.updateHouseRules(
    ctx.params.id,
    pick(ctx.body, [
      'checkInFrom',
      'checkInTo',
      'checkOutBy',
      'petsAllowed',
      'petFee',
      'maxPets',
      'smokingAllowed',
      'eventsAllowed',
      'childrenWelcome',
      'quietHoursFrom',
      'quietHoursTo',
      'minimumAge',
      'additionalRules',
    ]),
    db(),
  );
});

partnerRoutes.patch('/properties/:id/stay-rules', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  return rateRepo.upsertStayRule(
    ctx.params.id,
    pick(ctx.body, [
      'minNights',
      'maxNights',
      'advanceNoticeDays',
      'bookingWindowDays',
      'checkInDays',
      'checkOutDays',
      'turnoverDays',
    ]),
    db(),
  );
});

// --- Commercial configuration ---

partnerRoutes.get('/properties/:id/rate-rules', (ctx) => {
  const partner = requirePartner(ctx);
  assertPropertyAccess(partner, ctx.params.id);
  return rateRepo.listRateRules(ctx.params.id, db());
});

partnerRoutes.post('/properties/:id/rate-rules', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);

  return created(
    rateRepo.createRateRule(
      {
        propertyId: ctx.params.id,
        name: str(ctx.body.name, 'name'),
        startDate: date(ctx.body.startDate, 'startDate'),
        endDate: date(ctx.body.endDate, 'endDate'),
        nightlyRate: int(ctx.body.nightlyRate, 'nightlyRate', { min: 0 }),
        weekendRate: optionalInt(ctx.body.weekendRate) ?? null,
        minNights: optionalInt(ctx.body.minNights) ?? null,
        priority: optionalInt(ctx.body.priority, 10) ?? 10,
        enabled: bool(ctx.body.enabled) ?? true,
      },
      db(),
    ),
  );
});

partnerRoutes.patch('/properties/:id/rate-rules/:ruleId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  rateRepo.updateRateRule(
    ctx.params.ruleId,
    pick(ctx.body, ['name', 'startDate', 'endDate', 'nightlyRate', 'weekendRate', 'minNights', 'priority', 'enabled']),
    db(),
  );
  return { ok: true };
});

partnerRoutes.delete('/properties/:id/rate-rules/:ruleId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  rateRepo.deleteRateRule(ctx.params.ruleId, db());
  return { ok: true };
});

partnerRoutes.put('/properties/:id/los-discounts', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  rateRepo.setLosDiscounts(
    ctx.params.id,
    (ctx.body.discounts ?? []) as { minNights: number; discountPct: number }[],
    db(),
  );
  return rateRepo.listLosDiscounts(ctx.params.id, db());
});

partnerRoutes.get('/properties/:id/promotions', (ctx) => {
  const partner = requirePartner(ctx);
  assertPropertyAccess(partner, ctx.params.id);
  return rateRepo.listPromotions(ctx.params.id, db());
});

partnerRoutes.post('/properties/:id/promotions', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);

  return created(
    rateRepo.createPromotion(
      {
        propertyId: ctx.params.id,
        name: str(ctx.body.name, 'name'),
        type: (optionalStr(ctx.body.type) as 'custom') ?? 'custom',
        discountPct: Number(ctx.body.discountPct ?? 10),
        stayFrom: date(ctx.body.stayFrom, 'stayFrom'),
        stayTo: date(ctx.body.stayTo, 'stayTo'),
        bookFrom: optionalDate(ctx.body.bookFrom) ?? today(),
        bookTo: optionalDate(ctx.body.bookTo) ?? date(ctx.body.stayTo, 'stayTo'),
        withinDays: optionalInt(ctx.body.withinDays) ?? null,
        enabled: bool(ctx.body.enabled) ?? true,
      },
      db(),
    ),
  );
});

partnerRoutes.patch('/properties/:id/promotions/:promoId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  rateRepo.updatePromotion(ctx.params.promoId, pick(ctx.body, ['name', 'discountPct', 'enabled', 'stayFrom', 'stayTo']), db());
  return { ok: true };
});

partnerRoutes.delete('/properties/:id/promotions/:promoId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  rateRepo.deletePromotion(ctx.params.promoId, db());
  return { ok: true };
});

partnerRoutes.put('/properties/:id/fees/:code', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);

  return rateRepo.upsertFee(
    ctx.params.id,
    {
      id: optionalStr(ctx.body.id),
      code: ctx.params.code,
      label: str(ctx.body.label, 'label'),
      calculation: str(ctx.body.calculation, 'calculation') as 'flat',
      value: int(ctx.body.value, 'value', { min: 0 }),
      taxable: bool(ctx.body.taxable) ?? true,
      appliesAboveGuests: optionalInt(ctx.body.appliesAboveGuests) ?? null,
      refundable: bool(ctx.body.refundable) ?? false,
      enabled: bool(ctx.body.enabled) ?? true,
    },
    db(),
  );
});

partnerRoutes.delete('/properties/:id/fees/:feeId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  rateRepo.deleteFee(ctx.params.feeId, db());
  return { ok: true };
});

partnerRoutes.put('/properties/:id/taxes/:code', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);

  return rateRepo.upsertTax(
    ctx.params.id,
    {
      id: optionalStr(ctx.body.id),
      code: ctx.params.code,
      label: str(ctx.body.label, 'label'),
      calculation: str(ctx.body.calculation, 'calculation') as 'percent',
      // Percentages arrive as a decimal and are stored in hundredths.
      value:
        ctx.body.calculation === 'percent'
          ? Math.round(Number(ctx.body.value) * 100)
          : int(ctx.body.value, 'value', { min: 0 }),
      appliesTo: list(ctx.body.appliesTo) as ('rent' | 'fees' | 'cleaning')[],
      exemptAfterNights: optionalInt(ctx.body.exemptAfterNights) ?? null,
      enabled: bool(ctx.body.enabled) ?? true,
    },
    db(),
  );
});

partnerRoutes.delete('/properties/:id/taxes/:taxId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  rateRepo.deleteTax(ctx.params.taxId, db());
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

/** Single-property grid, with a per-month rollup for the header strip. */
partnerRoutes.get('/properties/:id/calendar', (ctx) => {
  const partner = requirePartner(ctx);
  assertPropertyAccess(partner, ctx.params.id);

  const from = optionalDate(ctx.query.get('from')) ?? today();
  const to = optionalDate(ctx.query.get('to')) ?? addDays(from, 90);

  return {
    from,
    to,
    nights: buildCalendar(ctx.params.id, from, to, { includeGuestNames: true }, db()),
    months: monthlySummary(ctx.params.id, from, to, db()),
  };
});

/** Portfolio grid: one row per property. */
partnerRoutes.get('/calendar', (ctx) => {
  const partner = requirePartner(ctx);
  const from = optionalDate(ctx.query.get('from')) ?? today();
  const to = optionalDate(ctx.query.get('to')) ?? addDays(from, 30);

  return {
    from,
    to,
    rows: accountCalendar(partner.accountId, from, to, { propertyIds: partner.scopedPropertyIds }, db()),
  };
});

/**
 * Bulk edit a date range — the calendar's drag-select. `to` is exclusive,
 * matching the nights-occupied convention used everywhere else.
 */
partnerRoutes.patch('/properties/:id/calendar', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);

  const from = date(ctx.body.from, 'from');
  const to = date(ctx.body.to, 'to');

  // Guard against wiping a reservation with a careless drag.
  const status = optionalStr(ctx.body.status) as 'available' | 'blocked' | undefined;
  if (status) {
    const taken = bookingRepo.bookingsOverlapping(ctx.params.id, from, to, db());
    if (taken.length > 0) {
      throw badRequest(
        `Those dates include reservation ${taken[0].reference}. Cancel or move it first.`,
        { from: 'Overlaps a reservation.' },
      );
    }
  }

  const changed = rateRepo.setAvailabilityRange(
    ctx.params.id,
    from,
    to,
    {
      status,
      rateOverride: ctx.body.rateOverride === null ? null : optionalInt(ctx.body.rateOverride),
      minNightsOverride: ctx.body.minNightsOverride === null ? null : optionalInt(ctx.body.minNightsOverride),
      note: ctx.body.note === null ? null : optionalStr(ctx.body.note),
    },
    db(),
  );

  miscRepo.recordAudit(
    {
      actorId: partner.user.id,
      actorRole: 'host',
      action: 'calendar.updated',
      entityType: 'property',
      entityId: ctx.params.id,
      changes: { range: { from: null, to: `${from}..${to}` } },
      ip: ctx.ip,
    },
    db(),
  );

  return { changed, nights: buildCalendar(ctx.params.id, from, addDays(to, -1), {}, db()) };
});

// ---------------------------------------------------------------------------
// Reservations
// ---------------------------------------------------------------------------

partnerRoutes.get('/reservations', (ctx) => {
  const partner = requirePartner(ctx);
  const page = optionalInt(ctx.query.get('page'), 1) ?? 1;
  const pageSize = optionalInt(ctx.query.get('pageSize'), 25) ?? 25;
  const statuses = list(ctx.query.get('status')) as ('confirmed' | 'pending')[];

  const query = {
    accountId: partner.accountId,
    propertyIds: partner.scopedPropertyIds.length ? partner.scopedPropertyIds : undefined,
    propertyId: optionalStr(ctx.query.get('propertyId')),
    statuses: statuses.length ? statuses : undefined,
    from: optionalDate(ctx.query.get('from')),
    to: optionalDate(ctx.query.get('to')),
    search: optionalStr(ctx.query.get('q')),
    limit: pageSize,
    offset: (page - 1) * pageSize,
    order: 'check_in ASC' as const,
  };

  const items = bookingRepo.listBookings(query, db()).map((booking) => ({
    booking,
    property: propertyRepo.findPropertyById(booking.propertyId, db()),
    guest: bookingRepo.primaryGuest(booking.id, db()),
  }));

  return { items, total: bookingRepo.countBookings(query, db()), page, pageSize };
});

partnerRoutes.get('/reservations/:id', (ctx) => {
  const partner = requirePartner(ctx);
  const booking = bookingRepo.findBookingById(ctx.params.id, db());
  if (!booking) throw notFound('Reservation');
  assertPropertyAccess(partner, booking.propertyId);

  const traveler = userRepo.findUserById(booking.travelerId, db());

  return {
    booking,
    property: propertyRepo.findPropertyById(booking.propertyId, db()),
    guests: bookingRepo.listBookingGuests(booking.id, db()),
    traveler: traveler ? userRepo.toPublicUser(traveler) : null,
    payments: paymentService.paymentSummary(booking.id, db()),
    conversation: db().get('SELECT id FROM conversations WHERE property_id = ? AND traveler_id = ?', [
      booking.propertyId,
      booking.travelerId,
    ]),
    audit: miscRepo.listAudit({ entityType: 'booking', entityId: booking.id, limit: 20 }, db()),
  };
});

partnerRoutes.post('/reservations/:id/confirm', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const booking = mustLoad(ctx.params.id, partner);
  return bookingService.confirmBooking(booking.id, partner.user.id, db());
});

partnerRoutes.post('/reservations/:id/decline', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const booking = mustLoad(ctx.params.id, partner);
  return bookingService.declineBooking(booking.id, partner.user.id, optionalStr(ctx.body.reason) ?? null, db());
});

partnerRoutes.post('/reservations/:id/cancel', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const booking = mustLoad(ctx.params.id, partner);
  return bookingService.cancelBooking(
    booking.id,
    partner.user.id,
    { byHost: true, reason: optionalStr(ctx.body.reason) ?? null },
    db(),
  );
});

partnerRoutes.post('/reservations/:id/dates', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const booking = mustLoad(ctx.params.id, partner);
  return bookingService.changeDates(
    booking.id,
    date(ctx.body.checkIn, 'checkIn'),
    date(ctx.body.checkOut, 'checkOut'),
    partner.user.id,
    db(),
  );
});

partnerRoutes.post('/reservations/:id/charge', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const booking = mustLoad(ctx.params.id, partner);
  return created(
    paymentService.chargeExtra(
      booking.id,
      int(ctx.body.amount, 'amount', { min: 1 }),
      str(ctx.body.label, 'label'),
      'card',
      db(),
    ),
  );
});

/** Host-entered reservation, e.g. a repeat guest who phoned. */
partnerRoutes.post('/reservations', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const propertyId = str(ctx.body.propertyId, 'propertyId');
  assertPropertyAccess(partner, propertyId);

  const email = optionalStr(ctx.body.email);
  let travelerId = optionalStr(ctx.body.travelerId);

  if (!travelerId && email) {
    const existing = userRepo.findUserByEmail(email, db());
    travelerId =
      existing?.id ??
      userRepo.createUser(
        {
          email,
          passwordHash: 'manual',
          firstName: optionalStr(ctx.body.firstName) ?? 'Guest',
          lastName: optionalStr(ctx.body.lastName) ?? '',
          phone: optionalStr(ctx.body.phone) ?? null,
        },
        db(),
      ).id;
  }
  if (!travelerId) throw badRequest('Provide the guest’s email address.', { email: 'Required.' });

  return created(
    bookingService.createBooking(
      {
        propertyId,
        travelerId,
        checkIn: date(ctx.body.checkIn, 'checkIn'),
        checkOut: date(ctx.body.checkOut, 'checkOut'),
        guests: guestsFrom(ctx.body),
        createdByHost: true,
        source: 'manual',
        overrideTotal: optionalInt(ctx.body.total),
        guest: {
          firstName: optionalStr(ctx.body.firstName) ?? 'Guest',
          lastName: optionalStr(ctx.body.lastName) ?? '',
          email: email ?? null,
          phone: optionalStr(ctx.body.phone) ?? null,
        },
      },
      db(),
    ),
  );
});

// ---------------------------------------------------------------------------
// Dashboard, earnings, reviews, inbox
// ---------------------------------------------------------------------------

partnerRoutes.get('/dashboard', (ctx) => {
  const partner = requirePartner(ctx);
  const from = optionalDate(ctx.query.get('from')) ?? addDays(today(), -365);
  const to = optionalDate(ctx.query.get('to')) ?? addDays(today(), 365);

  return {
    dashboard: analytics.accountDashboard(
      partner.accountId,
      { from, to },
      { propertyIds: partner.scopedPropertyIds },
      db(),
    ),
    pacing: analytics.pacing(partner.accountId, { from, to }, db()),
    arrivals: bookingService.upcomingArrivals(partner.accountId, 7, db()).map((booking) => ({
      booking,
      property: propertyRepo.findPropertyById(booking.propertyId, db()),
      guest: bookingRepo.primaryGuest(booking.id, db()),
    })),
    requests: bookingService.pendingRequests(partner.accountId, db()).map((booking) => ({
      booking,
      property: propertyRepo.findPropertyById(booking.propertyId, db()),
    })),
    onboarding: onboarding.progress(partner.accountId, null, db()),
  };
});

partnerRoutes.get('/earnings', (ctx) => {
  const partner = requirePartner(ctx);
  return {
    overview: payoutService.earningsOverview(partner.accountId, db()),
    preview: payoutService.previewPayout(partner.accountId, today(), db()),
    byMonth: bookingRepo.revenueByMonth(partner.accountId, addDays(today(), -365), addDays(today(), 365), db()),
  };
});

partnerRoutes.get('/payouts', (ctx) => {
  const partner = requirePartner(ctx);
  return paymentRepo.listPayouts(partner.accountId, { limit: 50 }, db()).map((payout) => ({
    payout,
    lines: paymentRepo.listPayoutLines(payout.id, db()),
  }));
});

partnerRoutes.post('/payouts/run', (ctx) => {
  const partner = requirePartner(ctx);
  if (!partner.canManageFinances) throw forbidden('Your role cannot run payouts.');
  const payout = payoutService.runPayout(partner.accountId, today(), db());
  if (!payout) return { payout: null, message: 'Nothing is ready to pay out yet.' };
  return created({ payout, lines: paymentRepo.listPayoutLines(payout.id, db()) });
});

partnerRoutes.get('/reviews', (ctx) => {
  const partner = requirePartner(ctx);
  return reviewRepo.listReviewsForAccount(partner.accountId, { limit: 50 }, db()).map((review) => ({
    review,
    property: propertyRepo.findPropertyById(review.propertyId, db()),
    booking: bookingRepo.findBookingById(review.bookingId, db()),
  }));
});

partnerRoutes.post('/reviews/:id/respond', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return reviewService.respond(ctx.params.id, partner.user.id, str(ctx.body.response, 'response'), db());
});

partnerRoutes.get('/inbox', (ctx) => {
  const partner = requirePartner(ctx);
  return messagingService.inbox(
    { userId: partner.user.id, accountId: partner.accountId, propertyIds: partner.scopedPropertyIds },
    'host',
    db(),
  );
});

partnerRoutes.get('/conversations/:id', (ctx) => {
  const partner = requirePartner(ctx);
  return messagingService.loadThread(ctx.params.id, partner.user.id, db());
});

partnerRoutes.post('/conversations/:id/messages', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return created(messagingService.reply(ctx.params.id, partner.user.id, str(ctx.body.body, 'body'), db()));
});

// ---------------------------------------------------------------------------
// Channel sync
// ---------------------------------------------------------------------------

partnerRoutes.get('/properties/:id/channels', (ctx) => {
  const partner = requirePartner(ctx);
  assertPropertyAccess(partner, ctx.params.id);

  const base = process.env.VRBO_PUBLIC_URL ?? 'http://localhost:4000/api';
  return miscRepo.listChannels(ctx.params.id, db()).map((channel) => ({
    ...channel,
    exportUrl: icalService.exportUrlFor(channel, base),
  }));
});

partnerRoutes.post('/properties/:id/channels', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  return created(
    miscRepo.createChannel(
      {
        propertyId: ctx.params.id,
        channel: str(ctx.body.channel, 'channel'),
        direction: (optionalStr(ctx.body.direction) as 'both') ?? 'both',
        icalUrl: optionalStr(ctx.body.icalUrl) ?? null,
      },
      db(),
    ),
  );
});

partnerRoutes.patch('/properties/:id/channels/:channelId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  miscRepo.updateChannel(ctx.params.channelId, pick(ctx.body, ['icalUrl', 'direction', 'enabled']), db());
  return { ok: true };
});

partnerRoutes.delete('/properties/:id/channels/:channelId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);
  miscRepo.deleteChannel(ctx.params.channelId, db());
  return { ok: true };
});

/** Pulls the remote feed now. Also accepts pasted .ics text for testing. */
partnerRoutes.post('/properties/:id/channels/:channelId/sync', async (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  assertPropertyAccess(partner, ctx.params.id);

  const inline = optionalStr(ctx.body.ics);
  if (inline) return icalService.importCalendar(ctx.params.channelId, inline, db());

  const channel = miscRepo.findChannel(ctx.params.channelId, db());
  if (!channel?.icalUrl) throw badRequest('This connection has no import URL configured.');

  const response = await fetch(channel.icalUrl);
  if (!response.ok) throw badRequest(`The feed returned ${response.status}.`);
  return icalService.importCalendar(channel.id, await response.text(), db());
});

// ---------------------------------------------------------------------------

function mustLoad(id: string, partner: ReturnType<typeof requirePartner>) {
  const booking = bookingRepo.findBookingById(id, db());
  if (!booking) throw notFound('Reservation');
  assertPropertyAccess(partner, booking.propertyId);
  return booking;
}
