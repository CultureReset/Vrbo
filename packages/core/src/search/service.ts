/**
 * Search.
 *
 * Two-stage by design. Stage one narrows with SQL — the cheap, indexable
 * predicates (destination, capacity, type, geography). Stage two prices and
 * scores the survivors in memory, because a real quote depends on seasonal
 * rules, discounts and per-night availability that no single query can express.
 *
 * The stage-one filter is deliberately generous: it must never drop a listing
 * that stage two would have kept.
 */

import type {
  CalendarDate,
  Property,
  SearchFacets,
  SearchParams,
  SearchResponse,
  SearchResult,
} from '@vrbo/shared/types';
import { nightsBetween } from '@vrbo/shared/dates';
import { db as defaultDb, decodeAll, placeholders, type Db } from '@vrbo/db/client';
import { propertyCodec } from '@vrbo/db/codecs';
import { properties as propertyRepo } from '@vrbo/db/repositories';
import { buildQuoteForProperty } from '../pricing/quote.ts';
import { getModule } from '../modules/registry.ts';
import { setReferencePrice } from './ranking.ts';

const DEFAULT_PAGE_SIZE = 24;
/** Hard ceiling on stage-two work, so a bare query cannot price the whole catalogue. */
const MAX_CANDIDATES = 300;

export function search(params: SearchParams = {}, db: Db = defaultDb()): SearchResponse {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? DEFAULT_PAGE_SIZE));

  const candidates = findCandidates(params, db);
  const hasDates = Boolean(params.checkIn && params.checkOut);

  // --- Stage two: price, filter, score ------------------------------------
  let priced: Omit<SearchResult, 'score' | 'scoreBreakdown'>[] = candidates.map((property) => {
    const summary = propertyRepo.toSummary(property, db);

    if (!hasDates) return { property: summary, quote: null };

    const quote = buildQuoteForProperty(
      property,
      {
        propertyId: property.id,
        checkIn: params.checkIn!,
        checkOut: params.checkOut!,
        guests: {
          adults: params.adults ?? 2,
          children: params.children ?? 0,
          infants: params.infants ?? 0,
          pets: params.pets ?? 0,
        },
      },
      {},
      db,
    );

    return {
      property: summary,
      quote: {
        nights: quote.nights,
        averageNightly: quote.averageNightly,
        total: quote.total,
        currency: quote.currency,
        available: quote.errors.length === 0,
        reason: quote.errors[0]?.code ?? null,
      },
    };
  });

  // Unavailable listings drop out entirely once dates are supplied — a result
  // page full of "not available" cards is worse than a shorter honest one.
  if (hasDates) priced = priced.filter((r) => r.quote?.available);

  // Price filters apply to the real quoted price, not the advertised base rate.
  if (params.minPrice != null || params.maxPrice != null) {
    priced = priced.filter((r) => {
      const nightly = r.quote?.averageNightly ?? r.property.baseNightlyRate;
      if (params.minPrice != null && nightly < params.minPrice) return false;
      if (params.maxPrice != null && nightly > params.maxPrice) return false;
      return true;
    });
  }

  if (params.minRating != null) {
    priced = priced.filter((r) => (r.property.ratingAvg ?? 0) >= params.minRating!);
  }

  // Facets describe the filtered set, so the counts a user sees are the counts
  // they would get by applying that filter.
  const facets = buildFacets(priced);

  // --- Ranking -------------------------------------------------------------
  const nightlies = priced
    .map((r) => r.quote?.averageNightly ?? r.property.baseNightlyRate)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  setReferencePrice(nightlies.length ? nightlies[Math.floor(nightlies.length / 2)] : 0);

  const ranking = getModule('ranking');
  const scored: SearchResult[] = priced.map((r) => {
    const { score, breakdown } = ranking.score(r, params);
    return { ...r, score, scoreBreakdown: breakdown };
  });

  sortResults(scored, params);

  const total = scored.length;
  const start = (page - 1) * pageSize;
  const items = scored.slice(start, start + pageSize);

  return {
    results: items,
    total,
    page,
    pageSize,
    facets,
    bounds: boundsOf(scored),
  };
}

// ---------------------------------------------------------------------------
// Stage one
// ---------------------------------------------------------------------------

function findCandidates(params: SearchParams, db: Db): Property[] {
  const where: string[] = ["p.status = 'published'"];
  const sqlParams: (string | number)[] = [];

  if (params.q) {
    // Destination match across the three place columns plus the title.
    where.push('(p.city LIKE ? OR p.region LIKE ? OR p.country LIKE ? OR p.title LIKE ?)');
    const q = `%${params.q}%`;
    sqlParams.push(q, q, q, q);
  }

  const guests = (params.adults ?? 0) + (params.children ?? 0);
  if (guests > 0) {
    where.push('p.max_guests >= ?');
    sqlParams.push(guests);
  }

  if (params.bedrooms) {
    where.push('p.bedrooms >= ?');
    sqlParams.push(params.bedrooms);
  }
  if (params.bathrooms) {
    where.push('p.bathrooms >= ?');
    sqlParams.push(params.bathrooms);
  }
  if (params.instantBook) {
    where.push('p.instant_book = 1');
  }
  if (params.propertyTypes && params.propertyTypes.length > 0) {
    where.push(`p.property_type IN (${placeholders(params.propertyTypes.length)})`);
    sqlParams.push(...params.propertyTypes);
  }
  if (params.bounds) {
    where.push('p.lat BETWEEN ? AND ? AND p.lng BETWEEN ? AND ?');
    sqlParams.push(params.bounds.south, params.bounds.north, params.bounds.west, params.bounds.east);
  }

  // Amenity filters require every requested code to be present.
  if (params.amenities && params.amenities.length > 0) {
    where.push(`(
      SELECT COUNT(DISTINCT a.code)
        FROM property_amenities pa
        JOIN amenities a ON a.id = pa.amenity_id
       WHERE pa.property_id = p.id AND a.code IN (${placeholders(params.amenities.length)})
    ) = ?`);
    sqlParams.push(...params.amenities, params.amenities.length);
  }

  if (params.petsAllowed) {
    where.push('EXISTS (SELECT 1 FROM house_rules hr WHERE hr.property_id = p.id AND hr.pets_allowed = 1)');
  }

  sqlParams.push(MAX_CANDIDATES);

  return decodeAll<Property>(
    db.all(
      `SELECT p.* FROM properties p
        WHERE ${where.join(' AND ')}
        ORDER BY p.rating_count DESC, p.rating_avg DESC
        LIMIT ?`,
      sqlParams,
    ),
    propertyCodec,
  );
}

// ---------------------------------------------------------------------------

function sortResults(results: SearchResult[], params: SearchParams): void {
  const nightly = (r: SearchResult) => r.quote?.averageNightly ?? r.property.baseNightlyRate;

  switch (params.sort) {
    case 'price_asc':
      results.sort((a, b) => nightly(a) - nightly(b));
      break;
    case 'price_desc':
      results.sort((a, b) => nightly(b) - nightly(a));
      break;
    case 'rating_desc':
      results.sort(
        (a, b) =>
          (b.property.ratingAvg ?? 0) - (a.property.ratingAvg ?? 0) ||
          b.property.ratingCount - a.property.ratingCount,
      );
      break;
    case 'newest':
      // Proxy for recency: unreviewed listings first, then by score.
      results.sort((a, b) => a.property.ratingCount - b.property.ratingCount || b.score - a.score);
      break;
    case 'distance_asc':
      if (params.bounds) {
        const cLat = (params.bounds.north + params.bounds.south) / 2;
        const cLng = (params.bounds.east + params.bounds.west) / 2;
        const d = (r: SearchResult) =>
          (r.property.lat - cLat) ** 2 + (r.property.lng - cLng) ** 2;
        results.sort((a, b) => d(a) - d(b));
        break;
      }
    // No viewport to measure from, so fall through to recommended order.
    // falls through
    default:
      results.sort((a, b) => b.score - a.score);
  }
}

function buildFacets(results: Omit<SearchResult, 'score' | 'scoreBreakdown'>[]): SearchFacets {
  const types = new Map<string, number>();
  const amenities = new Map<string, number>();
  const bedrooms = new Map<number, number>();
  const prices: number[] = [];

  for (const r of results) {
    types.set(r.property.propertyType, (types.get(r.property.propertyType) ?? 0) + 1);
    bedrooms.set(r.property.bedrooms, (bedrooms.get(r.property.bedrooms) ?? 0) + 1);
    for (const code of r.property.amenityCodes) {
      amenities.set(code, (amenities.get(code) ?? 0) + 1);
    }
    prices.push(r.quote?.averageNightly ?? r.property.baseNightlyRate);
  }

  return {
    propertyTypes: sortedCounts(types),
    amenities: sortedCounts(amenities),
    bedrooms: [...bedrooms.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => a.value - b.value),
    priceHistogram: histogram(prices),
  };
}

function sortedCounts(map: Map<string, number>): { value: string; count: number }[] {
  return [...map.entries()]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

/** Ten equal-width buckets across the observed range, for the price slider. */
function histogram(values: number[], buckets = 10): { bucket: number; count: number }[] {
  if (values.length === 0) return [];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (hi === lo) return [{ bucket: lo, count: values.length }];
  const width = (hi - lo) / buckets;
  const out = Array.from({ length: buckets }, (_, i) => ({
    bucket: Math.round(lo + i * width),
    count: 0,
  }));
  for (const v of values) {
    const idx = Math.min(buckets - 1, Math.floor((v - lo) / width));
    out[idx].count++;
  }
  return out;
}

function boundsOf(results: SearchResult[]): SearchResponse['bounds'] {
  if (results.length === 0) return null;
  let north = -90;
  let south = 90;
  let east = -180;
  let west = 180;
  for (const r of results) {
    north = Math.max(north, r.property.lat);
    south = Math.min(south, r.property.lat);
    east = Math.max(east, r.property.lng);
    west = Math.min(west, r.property.lng);
  }
  return { north, south, east, west };
}

/** Popular destinations for the empty-state home screen. */
export function popularDestinations(
  limit = 8,
  db: Db = defaultDb(),
): { city: string; region: string; country: string; listings: number; fromRate: number; photo: string | null }[] {
  // The grouping and the photo lookup have to happen in separate passes:
  // SQLite refuses a correlated subquery that references an aggregate from the
  // same SELECT list ("misuse of aggregate function MIN()"), so the group is
  // closed off in a derived table first and its sample id joined against after.
  return db.all(
    `SELECT d.city,
            d.region,
            d.country,
            d.listings,
            d.fromRate,
            (SELECT url FROM property_photos ph
              WHERE ph.property_id = d.sampleId
              ORDER BY ph.position LIMIT 1) AS photo
       FROM (
         SELECT city,
                region,
                country,
                COUNT(*)                AS listings,
                MIN(base_nightly_rate)  AS fromRate,
                MIN(id)                 AS sampleId
           FROM properties
          WHERE status = 'published'
          GROUP BY city, region, country
       ) d
      ORDER BY d.listings DESC, d.city
      LIMIT ?`,
    [limit],
  );
}

/** Nights already taken in a window — the listing page's disabled dates. */
export function unavailableNights(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): CalendarDate[] {
  if (nightsBetween(from, to) <= 0) return [];
  return db
    .all<{ date: string }>(
      `SELECT date FROM availability_days
        WHERE property_id = ? AND date >= ? AND date <= ? AND status != 'available'
        ORDER BY date`,
      [propertyId, from, to],
    )
    .map((r) => r.date);
}
