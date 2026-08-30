/**
 * Reviews.
 *
 * Only a completed stay can be reviewed, only by the two parties to it, and
 * only once each. Publication is double-blind — see the repository for why.
 */

import type { Review, ReviewCategories } from '@vrbo/shared/types';
import { addDays, daysUntil, today } from '@vrbo/shared/dates';
import { badRequest, forbidden, notFound, unprocessable } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  accounts as accountRepo,
  bookings as bookingRepo,
  reviews as repo,
} from '@vrbo/db/repositories';

/** How long after checkout a review may still be written. */
export const REVIEW_DEADLINE_DAYS = 90;

export type SubmitReviewInput = {
  bookingId: string;
  authorId: string;
  overall: number;
  categories?: ReviewCategories | null;
  title?: string | null;
  body: string;
};

export function submitReview(input: SubmitReviewInput, db: Db = defaultDb()): Review {
  const booking = bookingRepo.findBookingById(input.bookingId, db);
  if (!booking) throw notFound('Reservation');

  if (booking.status !== 'completed') {
    throw unprocessable('You can review a stay once it is complete.');
  }
  if (daysUntil(today(), booking.checkOut) > REVIEW_DEADLINE_DAYS) {
    throw unprocessable(`The ${REVIEW_DEADLINE_DAYS}-day review window for this stay has closed.`);
  }
  if (input.overall < 1 || input.overall > 5 || !Number.isInteger(input.overall)) {
    throw badRequest('Rating must be a whole number from 1 to 5.', { overall: 'Choose 1–5 stars.' });
  }
  if (!input.body.trim()) {
    throw badRequest('Tell future guests about your stay.', { body: 'Please write a few words.' });
  }

  // Who is writing decides which direction this review runs in.
  const isTraveler = booking.travelerId === input.authorId;
  const membership = accountRepo.findMembership(booking.accountId, input.authorId, db);
  if (!isTraveler && !membership) {
    throw forbidden('Only the guest or the host can review this stay.');
  }
  const direction: Review['direction'] = isTraveler ? 'guest_to_host' : 'host_to_guest';

  if (repo.findReviewForBooking(booking.id, direction, db)) {
    throw unprocessable('You have already reviewed this stay.');
  }

  return repo.createReview(
    {
      bookingId: booking.id,
      propertyId: booking.propertyId,
      authorId: input.authorId,
      direction,
      overall: input.overall,
      categories: input.categories ?? null,
      title: input.title ?? null,
      body: input.body.trim(),
    },
    db,
  );
}

/** Host's public reply. One per review, and only by the owning account. */
export function respond(
  reviewId: string,
  userId: string,
  response: string,
  db: Db = defaultDb(),
): Review {
  const review = repo.findReview(reviewId, db);
  if (!review) throw notFound('Review');

  const booking = bookingRepo.findBookingById(review.bookingId, db);
  const membership = booking ? accountRepo.findMembership(booking.accountId, userId, db) : undefined;
  if (!membership || !accountRepo.memberCanWrite(membership)) {
    throw forbidden('Only the host can respond to this review.');
  }
  if (review.response) throw unprocessable('This review already has a response.');
  if (!response.trim()) throw badRequest('Response cannot be empty.');

  return repo.respondToReview(reviewId, response.trim(), db)!;
}

/** Stays the user still owes a review on — the "review your stay" prompt. */
export function reviewableStays(userId: string, db: Db = defaultDb()): {
  bookingId: string;
  reference: string;
  propertyId: string;
  checkOut: string;
  daysLeft: number;
}[] {
  const cutoff = addDays(today(), -REVIEW_DEADLINE_DAYS);
  return bookingRepo
    .listBookings({ travelerId: userId, statuses: ['completed'], limit: 50, order: 'check_in DESC' }, db)
    .filter((b) => b.checkOut >= cutoff)
    .filter((b) => !repo.findReviewForBooking(b.id, 'guest_to_host', db))
    .map((b) => ({
      bookingId: b.id,
      reference: b.reference,
      propertyId: b.propertyId,
      checkOut: b.checkOut,
      daysLeft: REVIEW_DEADLINE_DAYS - daysUntil(today(), b.checkOut),
    }));
}

export const summaryFor = repo.reviewSummary;
export const listForProperty = repo.listReviewsForProperty;
export const listForAccount = repo.listReviewsForAccount;
export const publishLapsed = repo.publishLapsedReviews;
