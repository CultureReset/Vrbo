/**
 * Migration runner.
 *
 * Applies every `NNNN_name.sql` in ./migrations in filename order, once, inside
 * a transaction, and records it in `schema_migrations`. Adding a feature means
 * dropping in a new numbered file — never editing an applied one.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './client.ts';
import { nowISO } from '@vrbo/shared/dates';

const MIGRATIONS_DIR = join(import.meta.dirname, 'migrations');

export type Migration = { name: string; sql: string };

export function loadMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
}

function ensureMigrationTable(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);
}

export function appliedMigrations(db: Db): Set<string> {
  ensureMigrationTable(db);
  const rows = db.all<{ name: string }>('SELECT name FROM schema_migrations');
  return new Set(rows.map((r) => r.name));
}

export function migrate(db: Db, opts: { log?: (msg: string) => void } = {}): string[] {
  const log = opts.log ?? (() => {});
  const applied = appliedMigrations(db);
  const pending = loadMigrations().filter((m) => !applied.has(m.name));

  if (pending.length === 0) {
    log('Schema up to date.');
    return [];
  }

  for (const m of pending) {
    // Each migration is its own transaction: a failure leaves earlier
    // migrations applied and this one fully rolled back.
    db.tx(() => {
      db.exec(m.sql);
      db.run('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)', [m.name, nowISO()]);
    });
    log(`Applied ${m.name}`);
  }
  return pending.map((m) => m.name);
}

/** Drop every table. Used by `db:reset` and by the test harness. */
export function dropAll(db: Db): void {
  db.exec('PRAGMA foreign_keys = OFF');
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  db.tx(() => {
    for (const t of tables) db.exec(`DROP TABLE IF EXISTS "${t.name}"`);
  });
  db.exec('PRAGMA foreign_keys = ON');
}
