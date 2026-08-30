#!/usr/bin/env node
/**
 * Database CLI — `node packages/db/src/cli.ts <command>`
 *
 *   migrate   apply pending migrations
 *   seed      load reference data, users, accounts and listings
 *   reset     drop everything, migrate, seed
 *   status    show applied migrations and row counts
 */

import { appliedMigrations, dropAll, loadMigrations, migrate } from './migrate.ts';
import { databasePath, openDatabase } from './client.ts';
import { seed } from './seed/index.ts';

const log = (m: string) => process.stdout.write(`${m}\n`);

function main(): void {
  const command = process.argv[2] ?? 'status';
  const db = openDatabase();
  log(`Database: ${databasePath()}`);

  switch (command) {
    case 'migrate': {
      const applied = migrate(db, { log });
      log(applied.length ? `${applied.length} migration(s) applied.` : 'Nothing to do.');
      break;
    }

    case 'seed': {
      const existing = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users');
      if (existing && existing.n > 0) {
        log('Database already contains users — run `reset` to start clean.');
        break;
      }
      seed(db, { log });
      log('Seed complete.');
      break;
    }

    case 'reset': {
      dropAll(db);
      log('Dropped all tables.');
      migrate(db, { log });
      seed(db, { log });
      log('Reset complete.');
      break;
    }

    case 'status': {
      const applied = appliedMigrations(db);
      const all = loadMigrations();
      log(`Migrations: ${applied.size}/${all.length} applied`);
      for (const m of all) log(`  ${applied.has(m.name) ? '✓' : '·'} ${m.name}`);
      if (applied.size > 0) {
        const tables = db.all<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        );
        log('\nRow counts:');
        for (const t of tables) {
          const c = db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM "${t.name}"`);
          log(`  ${t.name.padEnd(26)} ${String(c?.n ?? 0).padStart(7)}`);
        }
      }
      break;
    }

    default:
      log(`Unknown command "${command}". Use: migrate | seed | reset | status`);
      process.exitCode = 1;
  }

  db.close();
}

main();
