/** Properties and everything attached to a listing. */

import type {
  Amenity,
  BedroomConfig,
  CancellationPolicy,
  HostProfile,
  HouseRules,
  ListingStatus,
  Property,
  PropertyDetail,
  PropertyPhoto,
  PropertySummary,
} from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId, newReference } from '@vrbo/shared/ids';
import {
  buildInsert,
  buildUpdate,
  db as defaultDb,
  decode,
  decodeAll,
  placeholders,
  type Db,
} from '../client.ts';
import {
  amenityCodec,
  bedroomCodec,
  cancellationPolicyCodec,
  houseRulesCodec,
  photoCodec,
  propertyCodec,
} from '../codecs.ts';
import { listFees, listLosDiscounts, listPromotions, listTaxes, findStayRule } from './rates.ts';
import { reviewSummary } from './reviews.ts';
import { findAccountById, listMembers } from './accounts.ts';
import { findUserById, toPublicUser } from './users.ts';

export function findPropertyById(id: string, db: Db = defaultDb()): Property | undefined {
  return decode<Property>(db.get('SELECT * FROM properties WHERE id = ?', [id]), propertyCodec);
}

export function findPropertyByReference(reference: string, db: Db = defaultDb()): Property | undefined {
  return decode<Property>(db.get('SELECT * FROM properties WHERE reference = ?', [reference]), propertyCodec);
}

export function listPropertiesByAccount(
  accountId: string,
  opts: { status?: ListingStatus; propertyIds?: string[] } = {},
  db: Db = defaultDb(),
): Property[] {
  const where = ['account_id = ?'];
  const params: (string | number)[] = [accountId];
  if (opts.status) {
    where.push('status = ?');
    params.push(opts.status);
  }
  // Scoped staff see only their assigned properties.
  if (opts.propertyIds && opts.propertyIds.length > 0) {
    where.push(`id IN (${placeholders(opts.propertyIds.length)})`);
    params.push(...opts.propertyIds);
  }
  return decodeAll<Property>(
    db.all(`SELECT * FROM properties WHERE ${where.join(' AND ')} ORDER BY reference`, params),
    propertyCodec,
  );
}

export function listPublishedProperties(db: Db = defaultDb()): Property[] {
  return decodeAll<Property>(
    db.all("SELECT * FROM properties WHERE status = 'published'"),
    propertyCodec,
  );
}

export function countPropertiesByAccount(accountId: string, db: Db = defaultDb()): number {
  return (
    db.get<{ n: number }>(
      "SELECT COUNT(*) AS n FROM properties WHERE account_id = ? AND status = 'published'",
      [accountId],
    )?.n ?? 0
  );
}

export type NewProperty = {
  accountId: string;
  title?: string;
  propertyType?: Property['propertyType'];
  currency?: string;
};

/**
 * Creates a draft listing with the child rows the editor expects to exist
 * (stay rules, house rules), so every step of the onboarding wizard can PATCH
 * rather than having to know whether it is creating or updating.
 */
export function createProperty(input: NewProperty, db: Db = defaultDb()): Property {
  const ts = nowISO();
  const id = newId('property');
  return db.tx(() => {
    const row = {
      id,
      accountId: input.accountId,
      reference: newReference('LST', 6),
      title: input.title ?? 'Untitled listing',
      headline: null,
      description: '',
      propertyType: input.propertyType ?? 'house',
      spaceType: 'entire_place',
      status: 'draft',
      ratingAvg: null,
      ratingCount: 0,
      maxGuests: 2,
      bedrooms: 1,
      beds: 1,
      bathrooms: 1,
      sizeSqft: null,
      address1: '',
      address2: null,
      city: '',
      region: '',
      postalCode: '',
      country: 'US',
      lat: 0,
      lng: 0,
      locationPrecision: 'approximate',
      timezone: 'America/New_York',
      currency: input.currency ?? 'USD',
      baseNightlyRate: 0,
      cleaningFee: 0,
      securityDeposit: 0,
      cancellationPolicyId: 'pol_moderate',
      instantBook: false,
      publishedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    const ins = buildInsert('properties', row, propertyCodec);
    db.run(ins.sql, ins.params);

    db.run(
      `INSERT INTO stay_rules (property_id, min_nights, max_nights, advance_notice_days, booking_window_days, check_in_days, check_out_days, turnover_days)
       VALUES (?, 2, 365, 0, 540, '', '', 0)`,
      [id],
    );
    db.run(
      `INSERT INTO house_rules (property_id, check_in_from, check_in_to, check_out_by, pets_allowed, pet_fee, max_pets,
                                smoking_allowed, events_allowed, children_welcome, quiet_hours_from, quiet_hours_to, minimum_age, additional_rules)
       VALUES (?, '16:00', '21:00', '10:00', 0, 0, 0, 0, 0, 1, '22:00', '08:00', NULL, NULL)`,
      [id],
    );
    return findPropertyById(id, db)!;
  });
}

export function updateProperty(
  id: string,
  patch: Partial<Property>,
  db: Db = defaultDb(),
): Property | undefined {
  const built = buildUpdate('properties', id, { ...patch, updatedAt: nowISO() }, propertyCodec);
  if (built) db.run(built.sql, built.params);
  return findPropertyById(id, db);
}

export function setPropertyStatus(
  id: string,
  status: ListingStatus,
  db: Db = defaultDb(),
): Property | undefined {
  const patch: Partial<Property> = { status };
  if (status === 'published') patch.publishedAt = nowISO();
  return updateProperty(id, patch, db);
}

export function deleteProperty(id: string, db: Db = defaultDb()): void {
  // Archive rather than delete: bookings reference the property forever.
  db.run("UPDATE properties SET status = 'archived', updated_at = ? WHERE id = ?", [nowISO(), id]);
}

// --- Photos ----------------------------------------------------------------

export function listPhotos(propertyId: string, db: Db = defaultDb()): PropertyPhoto[] {
  return decodeAll<PropertyPhoto>(
    db.all('SELECT * FROM property_photos WHERE property_id = ? ORDER BY position', [propertyId]),
    photoCodec,
  );
}

export function addPhoto(
  propertyId: string,
  input: { url: string; caption?: string | null; room?: string | null; width?: number; height?: number },
  db: Db = defaultDb(),
): PropertyPhoto {
  const ts = nowISO();
  const next =
    db.get<{ n: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM property_photos WHERE property_id = ?', [
      propertyId,
    ])?.n ?? 0;
  const row = {
    id: newId('photo'),
    propertyId,
    url: input.url,
    caption: input.caption ?? null,
    room: input.room ?? null,
    position: next,
    width: input.width ?? 1600,
    height: input.height ?? 1067,
    createdAt: ts,
    updatedAt: ts,
  };
  const { sql, params } = buildInsert('property_photos', row, photoCodec);
  db.run(sql, params);
  return row as PropertyPhoto;
}

export function updatePhoto(id: string, patch: Partial<PropertyPhoto>, db: Db = defaultDb()): void {
  const built = buildUpdate('property_photos', id, { ...patch, updatedAt: nowISO() }, photoCodec);
  if (built) db.run(built.sql, built.params);
}

export function deletePhoto(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM property_photos WHERE id = ?', [id]);
}

/** Re-orders the gallery. Position 0 becomes the hero image. */
export function reorderPhotos(propertyId: string, orderedIds: string[], db: Db = defaultDb()): void {
  db.tx(() => {
    orderedIds.forEach((id, i) => {
      db.run('UPDATE property_photos SET position = ?, updated_at = ? WHERE id = ? AND property_id = ?', [
        i,
        nowISO(),
        id,
        propertyId,
      ]);
    });
  });
}

// --- Amenities -------------------------------------------------------------

export function listAllAmenities(db: Db = defaultDb()): Amenity[] {
  return decodeAll<Amenity>(db.all('SELECT * FROM amenities ORDER BY category, label'), amenityCodec);
}

export function listPropertyAmenities(
  propertyId: string,
  db: Db = defaultDb(),
): (Amenity & { note: string | null })[] {
  return decodeAll<Amenity & { note: string | null }>(
    db.all(
      `SELECT a.*, pa.note
         FROM property_amenities pa
         JOIN amenities a ON a.id = pa.amenity_id
        WHERE pa.property_id = ?
        ORDER BY a.category, a.label`,
      [propertyId],
    ),
    amenityCodec,
  );
}

/** Replaces the whole amenity set — how the listing editor saves that section. */
export function setPropertyAmenities(propertyId: string, amenityIds: string[], db: Db = defaultDb()): void {
  db.tx(() => {
    db.run('DELETE FROM property_amenities WHERE property_id = ?', [propertyId]);
    for (const amenityId of new Set(amenityIds)) {
      db.run('INSERT INTO property_amenities (property_id, amenity_id, note) VALUES (?, ?, NULL)', [
        propertyId,
        amenityId,
      ]);
    }
  });
}

export function amenityCodesFor(propertyId: string, db: Db = defaultDb()): string[] {
  return db
    .all<{ code: string }>(
      'SELECT a.code FROM property_amenities pa JOIN amenities a ON a.id = pa.amenity_id WHERE pa.property_id = ?',
      [propertyId],
    )
    .map((r) => r.code);
}

// --- Bedrooms & house rules ------------------------------------------------

export function listBedrooms(propertyId: string, db: Db = defaultDb()): BedroomConfig[] {
  return decodeAll<BedroomConfig>(
    db.all('SELECT * FROM bedrooms WHERE property_id = ? ORDER BY position', [propertyId]),
    bedroomCodec,
  );
}

export function setBedrooms(
  propertyId: string,
  rooms: { name: string; beds: BedroomConfig['beds'] }[],
  db: Db = defaultDb(),
): void {
  db.tx(() => {
    db.run('DELETE FROM bedrooms WHERE property_id = ?', [propertyId]);
    rooms.forEach((r, i) => {
      const { sql, params } = buildInsert(
        'bedrooms',
        { id: newId('bedroom'), propertyId, name: r.name, position: i, beds: r.beds },
        bedroomCodec,
      );
      db.run(sql, params);
    });
    // Keep the denormalised bed count in step with the configuration.
    const beds = rooms.reduce((sum, r) => sum + r.beds.reduce((s, b) => s + b.count, 0), 0);
    db.run('UPDATE properties SET beds = ?, bedrooms = ?, updated_at = ? WHERE id = ?', [
      beds,
      rooms.length,
      nowISO(),
      propertyId,
    ]);
  });
}

export function findHouseRules(propertyId: string, db: Db = defaultDb()): HouseRules | undefined {
  return decode<HouseRules>(
    db.get('SELECT * FROM house_rules WHERE property_id = ?', [propertyId]),
    houseRulesCodec,
  );
}

export function updateHouseRules(
  propertyId: string,
  patch: Partial<HouseRules>,
  db: Db = defaultDb(),
): HouseRules | undefined {
  const built = buildUpdate('house_rules', propertyId, patch, houseRulesCodec, 'property_id');
  if (built) db.run(built.sql, built.params);
  return findHouseRules(propertyId, db);
}

// --- Cancellation policies -------------------------------------------------

export function listCancellationPolicies(db: Db = defaultDb()): CancellationPolicy[] {
  return decodeAll<CancellationPolicy>(
    db.all('SELECT * FROM cancellation_policies'),
    cancellationPolicyCodec,
  );
}

export function findCancellationPolicy(id: string, db: Db = defaultDb()): CancellationPolicy | undefined {
  return decode<CancellationPolicy>(
    db.get('SELECT * FROM cancellation_policies WHERE id = ?', [id]),
    cancellationPolicyCodec,
  );
}

// --- Composites ------------------------------------------------------------

/** Card-sized projection used by search results and wishlists. */
export function toSummary(p: Property, db: Db = defaultDb()): PropertySummary {
  const photos = db
    .all<{ url: string; caption: string | null }>(
      'SELECT url, caption FROM property_photos WHERE property_id = ? ORDER BY position LIMIT 8',
      [p.id],
    )
    .map((r) => ({ url: r.url, caption: r.caption }));
  return {
    id: p.id,
    title: p.title,
    propertyType: p.propertyType,
    city: p.city,
    region: p.region,
    country: p.country,
    lat: p.lat,
    lng: p.lng,
    maxGuests: p.maxGuests,
    bedrooms: p.bedrooms,
    bathrooms: p.bathrooms,
    ratingAvg: p.ratingAvg,
    ratingCount: p.ratingCount,
    instantBook: p.instantBook,
    photos,
    amenityCodes: amenityCodesFor(p.id, db),
    baseNightlyRate: p.baseNightlyRate,
    currency: p.currency,
  };
}

/**
 * Assembles the whole listing in one call. The public listing page and the
 * partner listing editor read exactly the same shape — the editor simply
 * renders fields the public page displays as text.
 */
export function loadPropertyDetail(id: string, db: Db = defaultDb()): PropertyDetail | undefined {
  const property = findPropertyById(id, db);
  if (!property) return undefined;

  const account = findAccountById(property.accountId, db);
  const owner = account
    ? listMembers(account.id, db).find((m) => m.role === 'owner')
    : undefined;
  const ownerUser = owner ? findUserById(owner.userId, db) : undefined;

  const host: HostProfile = {
    accountId: property.accountId,
    displayName: account?.displayName ?? 'Host',
    type: account?.type ?? 'individual',
    memberSince: account?.createdAt ?? property.createdAt,
    supportEmail: account?.supportEmail ?? null,
    supportPhone: account?.supportPhone ?? null,
    listingCount: countPropertiesByAccount(property.accountId, db),
    owner: ownerUser ? toPublicUser(ownerUser) : null,
  };

  return {
    property,
    photos: listPhotos(id, db),
    amenities: listPropertyAmenities(id, db),
    bedroomConfig: listBedrooms(id, db),
    houseRules: findHouseRules(id, db) ?? null,
    stayRule: findStayRule(id, db) ?? null,
    fees: listFees(id, db),
    taxes: listTaxes(id, db),
    losDiscounts: listLosDiscounts(id, db),
    promotions: listPromotions(id, db),
    cancellationPolicy: property.cancellationPolicyId
      ? (findCancellationPolicy(property.cancellationPolicyId, db) ?? null)
      : null,
    host,
    reviews: reviewSummary(id, db),
  };
}
