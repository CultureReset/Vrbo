#!/usr/bin/env node
/**
 * Core CLI — `node packages/core/src/cli.ts <command>`
 *
 *   seed:demo        create demo reservations, reviews and payouts
 *   jobs             list scheduled jobs
 *   job <name>       run one job now
 *   daily [date]     run the whole daily batch
 *   modules          show which module implementation is active
 *   stats            marketplace-wide numbers
 */

import './bootstrap.ts';
import { db } from '@vrbo/db/client';
import { format } from '@vrbo/shared/money';
import { today } from '@vrbo/shared/dates';
import { seedDemo } from './seed-demo.ts';
import { listJobs, runDailyBatch, runJob } from './jobs/scheduler.ts';
import { listModules } from './modules/registry.ts';
import { platformStats } from './analytics/service.ts';

const log = (m: string) => process.stdout.write(`${m}\n`);
const usd = (n: number) => format({ amount: n, currency: 'USD' });

function main(): void {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case 'seed:demo': {
      const existing = db().get<{ n: number }>('SELECT COUNT(*) AS n FROM bookings');
      if (existing && existing.n > 0) {
        log('Bookings already exist — run `npm run db:reset` to start clean.');
        break;
      }
      const result = seedDemo(db(), { log });
      log(
        `\nDone. ${result.bookings} bookings (${result.completed} completed, ${result.upcoming} upcoming, ` +
          `${result.pending} pending, ${result.cancelled} cancelled), ${result.reviews} reviews, ${result.payouts} payouts.`,
      );
      break;
    }

    case 'jobs': {
      log('Scheduled jobs:\n');
      for (const j of listJobs()) {
        log(`  ${j.name.padEnd(26)} ${j.schedule.padEnd(14)} ${j.description}`);
      }
      break;
    }

    case 'job': {
      if (!args[0]) {
        log('Usage: job <name>');
        process.exitCode = 1;
        break;
      }
      log(JSON.stringify(runJob(args[0], args[1] ?? today(), db()), null, 2));
      break;
    }

    case 'daily': {
      for (const r of runDailyBatch(args[0] ?? today(), db())) {
        log(`  ${r.job.padEnd(26)} ran=${String(r.ran).padStart(4)}  ${r.detail ? JSON.stringify(r.detail) : ''}`);
      }
      break;
    }

    case 'modules': {
      log('Active modules:\n');
      for (const m of listModules()) log(`  ${m.name.padEnd(18)} ${m.implementation}`);
      break;
    }

    case 'stats': {
      const s = platformStats(db());
      log(`Users              ${s.users}`);
      log(`Partner accounts   ${s.accounts}`);
      log(`Published listings ${s.publishedListings}`);
      log(`Bookings           ${s.bookings.total} (${s.bookings.pending} pending, ${s.bookings.confirmed} active, ${s.bookings.cancelled} cancelled)`);
      log(`Gross booking value ${usd(s.grossBookingValue)}`);
      log(`Commission earned   ${usd(s.commissionEarned)}`);
      log(`Average nightly     ${usd(s.averageNightly)}`);
      log('\nTop destinations:');
      for (const d of s.topDestinations) log(`  ${d.city}, ${d.region} — ${d.listings}`);
      break;
    }

    default:
      log('Usage: seed:demo | jobs | job <name> | daily [date] | modules | stats');
      process.exitCode = 1;
  }
}

main();
