/**
 * Scheduled work.
 *
 * Everything the platform does on a clock lives here as a named, individually
 * runnable job. They are all idempotent: running the daily batch twice in one
 * day changes nothing the second time, which is what makes them safe to retry
 * and safe to trigger by hand from the admin console.
 */

import type { CalendarDate } from '@vrbo/shared/types';
import { addDays, today } from '@vrbo/shared/dates';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import { bookings as bookingRepo, reviews as reviewRepo, users as userRepo } from '@vrbo/db/repositories';
import { checkIn, complete, expireBooking } from '../booking/service.ts';
import { captureDuePayments } from '../payments/service.ts';
import { runAllPayouts } from '../payouts/service.ts';
import { generateTurnovers } from '../housekeeping/service.ts';
import { accounts as accountRepo } from '@vrbo/db/repositories';

export type JobResult = { job: string; ran: number; detail?: Record<string, unknown> };

export type Job = {
  name: string;
  description: string;
  /** Informational cron expression; this build triggers jobs explicitly. */
  schedule: string;
  run(asOf: CalendarDate, db: Db): JobResult;
};

export const JOBS: Job[] = [
  {
    name: 'expire-pending-requests',
    description: 'Lapses booking requests the host never answered, releasing the held nights.',
    schedule: '*/15 * * * *',
    run(_asOf, db) {
      const lapsed = bookingRepo.findLapsedPendingBookings(db);
      for (const b of lapsed) {
        try {
          expireBooking(b.id, db);
        } catch {
          // A booking confirmed a moment ago is no longer expirable — fine.
        }
      }
      return { job: 'expire-pending-requests', ran: lapsed.length };
    },
  },

  {
    name: 'capture-due-payments',
    description: 'Charges balance instalments that have reached their due date.',
    schedule: '0 6 * * *',
    run(asOf, db) {
      const result = captureDuePayments(asOf, db);
      return { job: 'capture-due-payments', ran: result.captured, detail: { ...result } };
    },
  },

  {
    name: 'advance-stays',
    description: 'Moves reservations into checked_in on arrival and completed after departure.',
    schedule: '0 * * * *',
    run(asOf, db) {
      let moved = 0;

      // Departures first: a one-night stay must not be checked in and then
      // completed in the same pass under the wrong order.
      for (const b of bookingRepo.findBookingsToComplete(asOf, db)) {
        try {
          complete(b.id, db);
          moved++;
        } catch {
          /* already past this state */
        }
      }
      for (const b of bookingRepo.findBookingsToCheckIn(asOf, db)) {
        if (b.checkOut <= asOf) continue;
        try {
          checkIn(b.id, db);
          moved++;
        } catch {
          /* already past this state */
        }
      }

      return { job: 'advance-stays', ran: moved };
    },
  },

  {
    name: 'publish-lapsed-reviews',
    description: 'Publishes reviews whose 14-day double-blind window has closed.',
    schedule: '0 5 * * *',
    run(_asOf, db) {
      return { job: 'publish-lapsed-reviews', ran: reviewRepo.publishLapsedReviews(db) };
    },
  },

  {
    name: 'run-payouts',
    description: 'Builds payout batches for every account with released earnings.',
    schedule: '0 7 * * *',
    run(asOf, db) {
      const payouts = runAllPayouts(asOf, db);
      return {
        job: 'run-payouts',
        ran: payouts.length,
        detail: { total: payouts.reduce((s, p) => s + p.net, 0) },
      };
    },
  },

  {
    name: 'generate-turnovers',
    description: 'Creates the cleaning job for every upcoming departure that lacks one.',
    schedule: '0 3 * * *',
    run(asOf, db) {
      let created = 0;
      for (const account of accountRepo.listAccounts({ status: 'active', limit: 1000 }, db)) {
        // Idempotent — a unique index means a second run creates nothing.
        created += generateTurnovers(account.id, { from: asOf, to: addDays(asOf, 45) }, db).created;
      }
      return { job: 'generate-turnovers', ran: created };
    },
  },

  {
    name: 'purge-expired-sessions',
    description: 'Deletes session rows past their expiry.',
    schedule: '0 4 * * *',
    run(_asOf, db) {
      return { job: 'purge-expired-sessions', ran: userRepo.purgeExpiredSessions(db) };
    },
  },
];

export function listJobs(): { name: string; description: string; schedule: string }[] {
  return JOBS.map(({ name, description, schedule }) => ({ name, description, schedule }));
}

export function runJob(name: string, asOf: CalendarDate = today(), db: Db = defaultDb()): JobResult {
  const job = JOBS.find((j) => j.name === name);
  if (!job) throw new Error(`Unknown job "${name}". Known: ${JOBS.map((j) => j.name).join(', ')}`);
  return job.run(asOf, db);
}

/** Runs every job in declaration order. Safe to call repeatedly. */
export function runDailyBatch(asOf: CalendarDate = today(), db: Db = defaultDb()): JobResult[] {
  return JOBS.map((job) => {
    try {
      return job.run(asOf, db);
    } catch (err) {
      return {
        job: job.name,
        ran: 0,
        detail: { error: err instanceof Error ? err.message : String(err) },
      };
    }
  });
}

/**
 * Fast-forwards the platform day by day. Used by the demo seed to age
 * reservations into completed stays with reviews and payouts behind them.
 */
export function simulateThrough(
  targetDate: CalendarDate,
  from: CalendarDate = today(),
  db: Db = defaultDb(),
): JobResult[] {
  const results: JobResult[] = [];
  for (let date = from; date <= targetDate; date = addDays(date, 1)) {
    results.push(...runDailyBatch(date, db));
  }
  return results;
}
