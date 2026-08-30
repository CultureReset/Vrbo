/**
 * Reviews.
 *
 * Double-blind: a review is written immediately after checkout but stays
 * unpublished until both sides have submitted, or the 14-day window closes.
 * That is what stops retaliatory scoring, and it is why `publishedAt` is
 * separate from `createdAt`.
 */

import type { PublicReview, Review, ReviewCategories, ReviewSummary } from '@vrbo/shared/types';
import { addDays, formatLong, nowISO, today } from '@vrbo/shared/dates';
import { newId } from '@vrbo/shared/ids';
import { buildInsert, buildUpdate, db as defaultDb, decode, decodeAll, type Db } from '../client.ts';
import { reviewCodec } from '../codecs.ts';

/** Days a counterparty has to respond before the other review auto-publishes. */
export const REVIEW_WINDOW_DAYS = 14;

export function findReview(id: string, db: Db = defaultDb()): Review | undefined {
  return decode<Review>(db.get('SELECT * FROM reviews WHERE id = ?', [id]), reviewCodec);
}

export function findReviewForBooking(
  bookingId: string,
  direction: Review['direction'],
  db: Db = defaultDb(),
): Review | undefined {
  return decode<Review>(
    db.get('SELECT * FROM reviews WHERE booking_id = ? AND direction = ?', [bookingId, direction]),
    reviewCodec,
  );
}

export function listReviewsForProperty(
  propertyId: string,
  opts: { publishedOnly?: boolean; limit?: number; offset?: number } = {},
  db: Db = defaultDb(),
): Review[] {
  const where = ["property_id = ?", "direction = 'guest_to_host'"];
  const params: (string | number)[] = [propertyId];
  if (opts.publishedOnly !== false) where.push("status = 'published'");
  params.push(opts.limit ?? 20, opts.offset ?? 0);
  return decodeAll<Review>(
    db.all(
      `SELECT * FROM reviews WHERE ${where.join(' AND ')} ORDER BY published_at DESC, created_at DESC LIMIT ? OFFSET ?`,
      params,
    ),
    reviewCodec,
  );
}

export function listReviewsForAccount(
  accountId: string,
  opts: { limit?: number; offset?: number } = {},
  db: Db = defaultDb(),
): Review[] {
  return decodeAll<Review>(
    db.all(
      `SELECT r.* FROM reviews r
         JOIN properties p ON p.id = r.property_id
        WHERE p.account_id = ? AND r.direction = 'guest_to_host'
        ORDER BY r.created_at DESC LIMIT ? OFFSET ?`,
      [accountId, opts.limit ?? 50, opts.offset ?? 0],
    ),
    reviewCodec,
  );
}

export type NewReview = {
  bookingId: string;
  propertyId: string;
  authorId: string;
  direction: Review['direction'];
  overall: number;
  categories?: ReviewCategories | null;
  title?: string | null;
  body: string;
};

/**
 * Writes the review, then publishes both sides if the counterparty has
 * already submitted theirs.
 */
export function createReview(input: NewReview, db: Db = defaultDb()): Review {
  const ts = nowISO();
  const row = {
    id: newId('review'),
    bookingId: input.bookingId,
    propertyId: input.propertyId,
    authorId: input.authorId,
    direction: input.direction,
    overall: input.overall,
    categories: input.categories ?? null,
    title: input.title ?? null,
    body: input.body,
    publishedAt: null,
    response: null,
    responseAt: null,
    status: 'pending',
    createdAt: ts,
    updatedAt: ts,
  };

  return db.tx(() => {
    const { sql, params } = buildInsert('reviews', row, reviewCodec);
    db.run(sql, params);

    const counterpart = findReviewForBooking(
      input.bookingId,
      input.direction === 'guest_to_host' ? 'host_to_guest' : 'guest_to_host',
      db,
    );
    if (counterpart) {
      publishReview(row.id, db);
      publishReview(counterpart.id, db);
    }
    return findReview(row.id, db)!;
  });
}

export function publishReview(id: string, db: Db = defaultDb()): void {
  const review = findReview(id, db);
  if (!review || review.status === 'published') return;
  db.run("UPDATE reviews SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?", [
    nowISO(),
    nowISO(),
    id,
  ]);
  if (review.direction === 'guest_to_host') recomputePropertyRating(review.propertyId, db);
}

/** Publishes anything whose 14-day window has elapsed. Run daily. */
export function publishLapsedReviews(db: Db = defaultDb()): number {
  const cutoff = addDays(today(), -REVIEW_WINDOW_DAYS);
  const pending = decodeAll<Review>(
    db.all("SELECT * FROM reviews WHERE status = 'pending' AND substr(created_at, 1, 10) <= ?", [cutoff]),
    reviewCodec,
  );
  for (const r of pending) publishReview(r.id, db);
  return pending.length;
}

export function respondToReview(id: string, response: string, db: Db = defaultDb()): Review | undefined {
  const built = buildUpdate('reviews', id, { response, responseAt: nowISO(), updatedAt: nowISO() }, reviewCodec);
  if (built) db.run(built.sql, built.params);
  return findReview(id, db);
}

export function setReviewStatus(id: string, status: Review['status'], db: Db = defaultDb()): void {
  const review = findReview(id, db);
  db.run('UPDATE reviews SET status = ?, updated_at = ? WHERE id = ?', [status, nowISO(), id]);
  if (review) recomputePropertyRating(review.propertyId, db);
}

/**
 * Refreshes the denormalised rating on the property. Called on every publish
 * so search ranking never has to aggregate reviews at query time.
 */
export function recomputePropertyRating(propertyId: string, db: Db = defaultDb()): void {
  const row = db.get<{ avg: number | null; n: number }>(
    `SELECT AVG(overall) AS avg, COUNT(*) AS n
       FROM reviews
      WHERE property_id = ? AND direction = 'guest_to_host' AND status = 'published'`,
    [propertyId],
  );
  db.run('UPDATE properties SET rating_avg = ?, rating_count = ?, updated_at = ? WHERE id = ?', [
    row?.avg != null ? Math.round(row.avg * 100) / 100 : null,
    row?.n ?? 0,
    nowISO(),
    propertyId,
  ]);
}

/** The full review block rendered on a listing page. */
export function reviewSummary(propertyId: string, db: Db = defaultDb()): ReviewSummary {
  const agg = db.get<{ avg: number | null; n: number }>(
    `SELECT AVG(overall) AS avg, COUNT(*) AS n FROM reviews
      WHERE property_id = ? AND direction = 'guest_to_host' AND status = 'published'`,
    [propertyId],
  );

  const distRows = db.all<{ overall: number; n: number }>(
    `SELECT overall, COUNT(*) AS n FROM reviews
      WHERE property_id = ? AND direction = 'guest_to_host' AND status = 'published'
      GROUP BY overall`,
    [propertyId],
  );
  const distribution: Record<string, number> = { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 };
  for (const r of distRows) distribution[String(r.overall)] = r.n;

  const reviews = listReviewsForProperty(propertyId, { limit: 12 }, db);

  return {
    average: agg?.avg != null ? Math.round(agg.avg * 100) / 100 : null,
    count: agg?.n ?? 0,
    categories: averageCategories(reviews),
    distribution,
    recent: reviews.map((r) => toPublicReview(r, db)),
  };
}

function averageCategories(reviews: Review[]): ReviewCategories | null {
  const scored = reviews.filter((r) => r.categories);
  if (scored.length === 0) return null;
  const keys: (keyof ReviewCategories)[] = [
    'cleanliness',
    'accuracy',
    'checkIn',
    'communication',
    'location',
    'value',
  ];
  const out = {} as ReviewCategories;
  for (const k of keys) {
    const sum = scored.reduce((s, r) => s + (r.categories![k] ?? 0), 0);
    out[k] = Math.round((sum / scored.length) * 10) / 10;
  }
  return out;
}

function toPublicReview(r: Review, db: Db): PublicReview {
  const author = db.get<{ first_name: string; last_name: string; avatar_url: string | null; created_at: string; identity_verified_at: string | null }>(
    'SELECT first_name, last_name, avatar_url, created_at, identity_verified_at FROM users WHERE id = ?',
    [r.authorId],
  );
  const booking = db.get<{ nights: number; check_in: string }>(
    'SELECT nights, check_in FROM bookings WHERE id = ?',
    [r.bookingId],
  );

  return {
    id: r.id,
    overall: r.overall,
    categories: r.categories,
    title: r.title,
    body: r.body,
    createdAt: r.createdAt,
    publishedAt: r.publishedAt,
    author: author
      ? {
          id: r.authorId,
          firstName: author.first_name,
          lastInitial: author.last_name ? `${author.last_name[0]}.` : '',
          avatarUrl: author.avatar_url,
          memberSince: author.created_at,
          identityVerified: Boolean(author.identity_verified_at),
        }
      : null,
    stayLabel: booking
      ? `${booking.nights} ${booking.nights === 1 ? 'night' : 'nights'} · ${formatLong(booking.check_in).replace(/^\w+, /, '')}`
      : null,
    response: r.response,
    responseAt: r.responseAt,
  };
}
