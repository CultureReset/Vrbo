/**
 * Test harness.
 *
 * Builds a fully migrated, fully seeded database in memory. Each call is
 * completely isolated, so tests never share state and can run in parallel.
 */

import { openDatabase, useDatabase, type Db } from './client.ts';
import { migrate } from './migrate.ts';
import { seed, type SeedResult } from './seed/index.ts';

export type TestContext = {
  db: Db;
  ids: SeedResult;
  /** Convenience: the id of a seeded property by its fixture key. */
  property(key: string): string;
  user(key: string): string;
  account(key: string): string;
  close(): void;
};

/**
 * `install: true` also points the global `db()` singleton at this database,
 * which is what lets code using the default parameter see the test data.
 */
export function createTestDatabase(opts: { install?: boolean } = {}): TestContext {
  const db = openDatabase(':memory:');
  migrate(db);
  const ids = seed(db);

  if (opts.install !== false) useDatabase(db);

  return {
    db,
    ids,
    property: (key: string) => {
      const id = ids.properties[key];
      if (!id) throw new Error(`No seeded property "${key}". Known: ${Object.keys(ids.properties).join(', ')}`);
      return id;
    },
    user: (key: string) => {
      const id = ids.users[key];
      if (!id) throw new Error(`No seeded user "${key}". Known: ${Object.keys(ids.users).join(', ')}`);
      return id;
    },
    account: (key: string) => {
      const id = ids.accounts[key];
      if (!id) throw new Error(`No seeded account "${key}".`);
      return id;
    },
    close: () => db.close(),
  };
}
