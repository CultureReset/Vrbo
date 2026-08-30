/**
 * Reference + inventory seed.
 *
 * Creates everything that exists before anybody books anything: the amenity
 * and policy catalogues, users, partner accounts, staff, payout methods,
 * listings with their full content and commercial configuration, and 18 months
 * of open availability.
 *
 * Demo bookings live in `@vrbo/core/seed-demo` instead — they are created by
 * driving the real booking service, so the seeded data is guaranteed to obey
 * the same rules a live reservation does.
 */

import type { Db } from '../client.ts';
import { buildInsert, type Codec } from '../client.ts';
import * as codecs from '../codecs.ts';
import { AMENITIES, CANCELLATION_POLICIES } from './catalog.ts';
import { ACCOUNTS, PROPERTIES, type PropertySeed, type RateRuleSeed } from './properties.ts';
import { newId, newToken } from '@vrbo/shared/ids';
import { hashPasswordSync } from '@vrbo/shared/passwords';
import { addDays, nowISO, today, yearOf, type CalendarDate } from '@vrbo/shared/dates';

/** Every seeded account uses this password. Demo data only. */
export const DEMO_PASSWORD = 'Password123!';

export type SeedResult = {
  users: Record<string, string>;
  accounts: Record<string, string>;
  properties: Record<string, string>;
  policies: Record<string, string>;
  amenities: Record<string, string>;
};

type UserSeed = {
  key: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: string[];
  phone: string;
  identityVerified?: boolean;
};

const USERS: UserSeed[] = [
  { key: 'admin', email: 'admin@vrbo.local', firstName: 'Avery', lastName: 'Chen', roles: ['admin', 'traveler'], phone: '+1-206-555-0100', identityVerified: true },

  // Account owners
  { key: 'host_summit', email: 'dana@summitstays.example', firstName: 'Dana', lastName: 'Okafor', roles: ['host', 'traveler'], phone: '+1-970-555-0142', identityVerified: true },
  { key: 'host_coastal', email: 'priya@coastalescapes.example', firstName: 'Priya', lastName: 'Raman', roles: ['host', 'traveler'], phone: '+1-850-555-0177', identityVerified: true },
  { key: 'host_smoky', email: 'wes@ridgelinecabins.example', firstName: 'Wes', lastName: 'Buchanan', roles: ['host', 'traveler'], phone: '+1-865-555-0113', identityVerified: true },
  { key: 'host_desert', email: 'noor@desertbloom.example', firstName: 'Noor', lastName: 'Haddad', roles: ['host', 'traveler'], phone: '+1-480-555-0198', identityVerified: true },
  { key: 'host_marla', email: 'marla@whitfieldstays.example', firstName: 'Marla', lastName: 'Whitfield', roles: ['host', 'traveler'], phone: '+1-512-555-0164', identityVerified: true },

  // Staff — exercise the scoped-permission paths in the dashboard
  { key: 'staff_coastal_ops', email: 'ops@coastalescapes.example', firstName: 'Tomas', lastName: 'Delgado', roles: ['host'], phone: '+1-850-555-0180' },
  { key: 'staff_coastal_books', email: 'books@coastalescapes.example', firstName: 'Renée', lastName: 'Fontaine', roles: ['host'], phone: '+1-850-555-0181' },
  { key: 'staff_summit_coord', email: 'coord@summitstays.example', firstName: 'Iris', lastName: 'Lindqvist', roles: ['host'], phone: '+1-970-555-0150' },

  // Travelers
  { key: 'trav_jordan', email: 'jordan@example.com', firstName: 'Jordan', lastName: 'Mitchell', roles: ['traveler'], phone: '+1-312-555-0121', identityVerified: true },
  { key: 'trav_sam', email: 'sam@example.com', firstName: 'Sam', lastName: 'Ortiz', roles: ['traveler'], phone: '+1-718-555-0133', identityVerified: true },
  { key: 'trav_lena', email: 'lena@example.com', firstName: 'Lena', lastName: 'Petrov', roles: ['traveler'], phone: '+1-415-555-0155' },
  { key: 'trav_marcus', email: 'marcus@example.com', firstName: 'Marcus', lastName: 'Bell', roles: ['traveler'], phone: '+1-404-555-0166', identityVerified: true },
  { key: 'trav_hana', email: 'hana@example.com', firstName: 'Hana', lastName: 'Suzuki', roles: ['traveler'], phone: '+1-206-555-0177' },
  { key: 'trav_theo', email: 'theo@example.com', firstName: 'Theo', lastName: 'Novak', roles: ['traveler'], phone: '+1-503-555-0188' },
];

/** Which user owns which account, and which staff sit under it. */
const ACCOUNT_OWNERS: Record<string, string> = {
  summit: 'host_summit',
  coastal: 'host_coastal',
  smoky: 'host_smoky',
  desert: 'host_desert',
  marla: 'host_marla',
};

const ACCOUNT_STAFF: { accountKey: string; userKey: string; role: string; propertyKeys: string[] }[] = [
  { accountKey: 'coastal', userKey: 'staff_coastal_ops', role: 'manager', propertyKeys: [] },
  { accountKey: 'coastal', userKey: 'staff_coastal_books', role: 'accountant', propertyKeys: [] },
  // Scoped: Iris coordinates only the two ski properties, not the lake cabin.
  { accountKey: 'summit', userKey: 'staff_summit_coord', role: 'coordinator', propertyKeys: ['aspen_chalet', 'parkcity_condo'] },
];

// ---------------------------------------------------------------------------

export function seed(db: Db, opts: { log?: (m: string) => void } = {}): SeedResult {
  const log = opts.log ?? (() => {});
  const ts = nowISO();
  const out: SeedResult = { users: {}, accounts: {}, properties: {}, policies: {}, amenities: {} };

  db.tx(() => {
    // --- Catalogues ------------------------------------------------------
    for (const p of CANCELLATION_POLICIES) {
      const id = `pol_${p.code}`;
      out.policies[p.code] = id;
      insert(db, 'cancellation_policies', { id, ...p }, codecs.cancellationPolicyCodec);
    }
    for (const a of AMENITIES) {
      const id = `amn_${a.code}`;
      out.amenities[a.code] = id;
      insert(db, 'amenities', { id, ...a }, codecs.amenityCodec);
    }
    log(`Seeded ${CANCELLATION_POLICIES.length} policies, ${AMENITIES.length} amenities`);

    // --- Users -----------------------------------------------------------
    // One hash, reused: scrypt at production cost would otherwise make the
    // seed take ~2 seconds per user for no benefit in demo data.
    const sharedHash = hashPasswordSync(DEMO_PASSWORD);
    for (const u of USERS) {
      const id = newId('user');
      out.users[u.key] = id;
      insert(
        db,
        'users',
        {
          id,
          email: u.email,
          passwordHash: sharedHash,
          firstName: u.firstName,
          lastName: u.lastName,
          phone: u.phone,
          avatarUrl: `https://i.pravatar.cc/240?u=${encodeURIComponent(u.email)}`,
          roles: u.roles,
          locale: 'en-US',
          currency: 'USD',
          emailVerifiedAt: ts,
          phoneVerifiedAt: ts,
          identityVerifiedAt: u.identityVerified ? ts : null,
          status: 'active',
          lastLoginAt: null,
          createdAt: ts,
          updatedAt: ts,
        },
        codecs.userCodec,
      );
    }
    log(`Seeded ${USERS.length} users (password: ${DEMO_PASSWORD})`);

    // --- Accounts, members, payout methods -------------------------------
    for (const a of ACCOUNTS) {
      const id = newId('account');
      out.accounts[a.key] = id;
      const methodId = newId('payoutMethod');

      insert(
        db,
        'accounts',
        {
          id,
          displayName: a.displayName,
          legalName: a.legalName,
          type: a.type,
          currency: 'USD',
          onboardingStatus: 'complete',
          onboardingStep: 'published',
          payoutMethodId: methodId,
          taxIdLast4: a.taxIdLast4,
          supportEmail: a.supportEmail,
          supportPhone: a.supportPhone,
          commissionPct: a.commissionPct,
          status: 'active',
          createdAt: ts,
          updatedAt: ts,
        },
        codecs.accountCodec,
      );

      insert(
        db,
        'payout_methods',
        {
          id: methodId,
          accountId: id,
          type: 'bank_transfer',
          currency: 'USD',
          last4: String(1000 + Math.floor(Math.random() * 8999)).slice(-4),
          bankName: 'First Republic Demo Bank',
          accountHolder: a.legalName ?? a.displayName,
          country: 'US',
          isDefault: true,
          verifiedAt: ts,
          createdAt: ts,
          updatedAt: ts,
        },
        codecs.payoutMethodCodec,
      );

      insert(
        db,
        'account_members',
        {
          id: newId('member'),
          accountId: id,
          userId: out.users[ACCOUNT_OWNERS[a.key]],
          role: 'owner',
          propertyIds: [],
          invitedAt: ts,
          acceptedAt: ts,
          createdAt: ts,
          updatedAt: ts,
        },
        codecs.accountMemberCodec,
      );
    }

    // --- Properties ------------------------------------------------------
    for (const p of PROPERTIES) {
      const id = newId('property');
      out.properties[p.key] = id;
      seedProperty(db, p, id, out, ts);
    }
    log(`Seeded ${PROPERTIES.length} properties with rates, rules, fees and taxes`);

    // Staff rows need property ids, so they come after the properties.
    for (const s of ACCOUNT_STAFF) {
      insert(
        db,
        'account_members',
        {
          id: newId('member'),
          accountId: out.accounts[s.accountKey],
          userId: out.users[s.userKey],
          role: s.role,
          propertyIds: s.propertyKeys.map((k) => out.properties[k]),
          invitedAt: ts,
          acceptedAt: ts,
          createdAt: ts,
          updatedAt: ts,
        },
        codecs.accountMemberCodec,
      );
    }

    // --- Traveler extras --------------------------------------------------
    seedWishlists(db, out, ts);
    log('Seeded staff members and traveler wishlists');
  });

  return out;
}

// ---------------------------------------------------------------------------

function seedProperty(db: Db, p: PropertySeed, id: string, out: SeedResult, ts: string): void {
  insert(
    db,
    'properties',
    {
      id,
      accountId: out.accounts[p.accountKey],
      reference: p.reference,
      title: p.title,
      headline: p.headline,
      description: p.description,
      propertyType: p.propertyType,
      spaceType: 'entire_place',
      status: 'published',
      ratingAvg: null,
      ratingCount: 0,
      maxGuests: p.maxGuests,
      bedrooms: p.bedrooms,
      beds: p.beds,
      bathrooms: p.bathrooms,
      sizeSqft: p.sizeSqft,
      address1: p.address1,
      address2: null,
      city: p.city,
      region: p.region,
      postalCode: p.postalCode,
      country: p.country,
      lat: p.lat,
      lng: p.lng,
      locationPrecision: 'approximate',
      timezone: p.timezone,
      currency: 'USD',
      baseNightlyRate: p.baseNightlyRate,
      cleaningFee: p.cleaningFee,
      securityDeposit: p.securityDeposit,
      cancellationPolicyId: out.policies[p.policyCode],
      instantBook: p.instantBook,
      publishedAt: ts,
      createdAt: ts,
      updatedAt: ts,
    },
    codecs.propertyCodec,
  );

  // Photos — deterministic placeholders so the same listing always looks the same.
  for (let i = 0; i < p.photoCount; i++) {
    insert(
      db,
      'property_photos',
      {
        id: newId('photo'),
        propertyId: id,
        url: `https://picsum.photos/seed/${p.key}-${i}/1600/1067`,
        caption: p.photoRooms[i % p.photoRooms.length],
        room: p.photoRooms[i % p.photoRooms.length],
        position: i,
        width: 1600,
        height: 1067,
        createdAt: ts,
        updatedAt: ts,
      },
      codecs.photoCodec,
    );
  }

  for (const code of new Set(p.amenities)) {
    if (!out.amenities[code]) continue;
    insert(db, 'property_amenities', { propertyId: id, amenityId: out.amenities[code], note: null }, {});
  }

  p.bedroomConfig.forEach((b, i) => {
    insert(
      db,
      'bedrooms',
      { id: newId('bedroom'), propertyId: id, name: b.name, position: i, beds: b.beds },
      codecs.bedroomCodec,
    );
  });

  insert(
    db,
    'house_rules',
    {
      propertyId: id,
      checkInFrom: p.houseRules.checkInFrom,
      checkInTo: p.houseRules.checkInTo,
      checkOutBy: p.houseRules.checkOutBy,
      petsAllowed: p.houseRules.petsAllowed,
      petFee: p.houseRules.petFee,
      maxPets: p.houseRules.maxPets,
      smokingAllowed: p.houseRules.smokingAllowed,
      eventsAllowed: p.houseRules.eventsAllowed,
      childrenWelcome: true,
      quietHoursFrom: '22:00',
      quietHoursTo: '08:00',
      minimumAge: p.houseRules.minimumAge ?? null,
      additionalRules: p.houseRules.additionalRules ?? null,
    },
    codecs.houseRulesCodec,
  );

  insert(db, 'stay_rules', { propertyId: id, ...p.stayRules }, codecs.stayRuleCodec);

  for (const d of p.losDiscounts) {
    insert(
      db,
      'los_discounts',
      { id: newId('losDiscount'), propertyId: id, minNights: d.minNights, discountPct: d.discountPct, enabled: true },
      codecs.losDiscountCodec,
    );
  }

  for (const f of p.fees) {
    insert(
      db,
      'fee_definitions',
      {
        id: newId('fee'),
        propertyId: id,
        code: f.code,
        label: f.label,
        calculation: f.calculation,
        value: f.value,
        taxable: f.taxable ?? true,
        appliesAboveGuests: f.appliesAboveGuests ?? null,
        refundable: f.refundable ?? false,
        enabled: true,
      },
      codecs.feeCodec,
    );
  }

  for (const t of p.taxes) {
    insert(
      db,
      'tax_definitions',
      {
        id: newId('tax'),
        propertyId: id,
        code: t.code,
        label: t.label,
        calculation: t.calculation,
        // Percent taxes carry fractional rates (4.712%), so store hundredths
        // of a percent as an integer and divide at calculation time.
        value: t.calculation === 'percent' ? Math.round(t.value * 100) : t.value,
        appliesTo: t.appliesTo,
        exemptAfterNights: t.exemptAfterNights ?? null,
        enabled: true,
      },
      codecs.taxCodec,
    );
  }

  seedRateRules(db, p, id, ts);
  seedAvailability(db, id, p.key);
  seedPromotions(db, p, id, ts);

  insert(
    db,
    'channel_connections',
    {
      id: newId('channel'),
      propertyId: id,
      channel: 'airbnb',
      direction: 'import',
      icalUrl: `https://www.airbnb.com/calendar/ical/demo-${p.key}.ics`,
      exportToken: newToken(16),
      lastSyncedAt: null,
      lastSyncStatus: 'never',
      lastSyncError: null,
      enabled: false,
      createdAt: ts,
      updatedAt: ts,
    },
    codecs.channelCodec,
  );
}

/**
 * Expand 'MM-DD' seasonal windows into concrete dated rules for the current
 * year and the next two, so the calendar has real seasonality wherever the
 * user looks. Windows that wrap the new year (12-15 -> 03-31) are split.
 */
function seedRateRules(db: Db, p: PropertySeed, propertyId: string, ts: string): void {
  const baseYear = yearOf(today());
  for (const rule of p.rateRules) {
    for (let y = baseYear; y <= baseYear + 2; y++) {
      for (const [from, to] of expandWindow(rule, y)) {
        insert(
          db,
          'rate_rules',
          {
            id: newId('rateRule'),
            propertyId,
            name: `${rule.name} ${y}`,
            startDate: from,
            endDate: to,
            nightlyRate: rule.nightly,
            weekendRate: rule.weekend ?? null,
            minNights: rule.minNights ?? null,
            priority: rule.priority,
            enabled: true,
            createdAt: ts,
            updatedAt: ts,
          },
          codecs.rateRuleCodec,
        );
      }
    }
  }
}

/** Returns one window, or two when the season crosses 31 December. */
function expandWindow(rule: RateRuleSeed, year: number): [CalendarDate, CalendarDate][] {
  const from = `${year}-${rule.from}`;
  const to = `${year}-${rule.to}`;
  if (rule.from <= rule.to) return [[from, to]];
  return [
    [from, `${year}-12-31`],
    [`${year + 1}-01-01`, `${year + 1}-${rule.to}`],
  ];
}

/**
 * Open the calendar for 18 months. A handful of owner-blocked nights are
 * scattered in so the PMS grid and the search "unavailable" path both have
 * something real to render.
 */
function seedAvailability(db: Db, propertyId: string, key: string, months = 18): void {
  const start = today();
  const days = months * 30;
  const stmt = db.raw.prepare(
    `INSERT INTO availability_days (property_id, date, status, rate_override, min_nights_override, booking_id, note)
     VALUES (?, ?, ?, NULL, NULL, NULL, ?)`,
  );
  for (let i = 0; i < days; i++) {
    const date = addDays(start, i);
    // Deterministic pseudo-random block: roughly one owner-blocked night a
    // month. Hashed on the fixture key, not the generated id, so the same
    // nights are blocked on every reseed and demos stay reproducible.
    const blocked = hashString(`${key}:${date}`) % 34 === 0;
    stmt.run(propertyId, date, blocked ? 'blocked' : 'available', blocked ? 'Owner use' : null);
  }
}

function seedPromotions(db: Db, p: PropertySeed, propertyId: string, ts: string): void {
  const start = today();
  // Every property gets a last-minute deal; instant-book ones also get early-bird.
  insert(
    db,
    'promotions',
    {
      id: newId('promotion'),
      propertyId,
      name: 'Last-minute getaway',
      type: 'last_minute',
      discountPct: 12,
      stayFrom: start,
      stayTo: addDays(start, 540),
      bookFrom: start,
      bookTo: addDays(start, 540),
      withinDays: 14,
      enabled: true,
      createdAt: ts,
      updatedAt: ts,
    },
    codecs.promotionCodec,
  );

  if (p.instantBook) {
    insert(
      db,
      'promotions',
      {
        id: newId('promotion'),
        propertyId,
        name: 'Book early, save more',
        type: 'early_bird',
        discountPct: 8,
        stayFrom: addDays(start, 120),
        stayTo: addDays(start, 540),
        bookFrom: start,
        bookTo: addDays(start, 200),
        withinDays: null,
        enabled: true,
        createdAt: ts,
        updatedAt: ts,
      },
      codecs.promotionCodec,
    );
  }
}

function seedWishlists(db: Db, out: SeedResult, ts: string): void {
  const lists: { userKey: string; name: string; propertyKeys: string[] }[] = [
    { userKey: 'trav_jordan', name: 'Ski trip 2027', propertyKeys: ['aspen_chalet', 'parkcity_condo', 'tahoe_cabin'] },
    { userKey: 'trav_sam', name: 'Beach shortlist', propertyKeys: ['destin_condo', 'obx_house', 'maui_villa'] },
    { userKey: 'trav_lena', name: 'Long weekends', propertyKeys: ['savannah_townhome', 'austin_loft', 'brokenbow_treehouse'] },
    { userKey: 'trav_marcus', name: 'Anniversary', propertyKeys: ['maui_villa', 'palmsprings_house'] },
  ];

  for (const l of lists) {
    const id = newId('wishlist');
    insert(db, 'wishlists', { id, userId: out.users[l.userKey], name: l.name, createdAt: ts, updatedAt: ts }, codecs.wishlistCodec);
    for (const k of l.propertyKeys) {
      insert(db, 'wishlist_items', { wishlistId: id, propertyId: out.properties[k], addedAt: ts }, {});
    }
  }

  insert(
    db,
    'saved_searches',
    {
      id: newId('savedSearch'),
      userId: out.users['trav_jordan'],
      name: 'Ski-in/ski-out, 8+ guests',
      params: { q: 'Colorado', amenities: ['ski_in_out'], adults: 8, sort: 'recommended' },
      alertsEnabled: true,
      createdAt: ts,
      updatedAt: ts,
    },
    codecs.savedSearchCodec,
  );
}

// ---------------------------------------------------------------------------

function insert(db: Db, table: string, obj: Record<string, unknown>, codec: Codec): void {
  const { sql, params } = buildInsert(table, obj, codec);
  db.run(sql, params);
}

/** Small stable hash — deterministic seeds beat Math.random for reproducibility. */
function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}
