/**
 * Database client.
 *
 * Backed by `node:sqlite`, which ships with Node 22 — the platform runs with
 * zero native dependencies and no database server. Every SQL statement in the
 * codebase goes through here, so swapping the engine (Postgres, libSQL) means
 * reimplementing this one file and the `Db` interface it exports, not touching
 * the 30-odd repositories above it.
 */

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type SqlParam = string | number | bigint | null | Uint8Array;
export type Row = Record<string, unknown>;

export type Db = {
  all<T = Row>(sql: string, params?: SqlParam[]): T[];
  get<T = Row>(sql: string, params?: SqlParam[]): T | undefined;
  run(sql: string, params?: SqlParam[]): { changes: number; lastInsertRowid: number | bigint };
  exec(sql: string): void;
  tx<T>(fn: () => T): T;
  close(): void;
  raw: DatabaseSync;
};

let singleton: Db | null = null;

export function databasePath(): string {
  return resolve(process.env.VRBO_DB_PATH ?? 'data/vrbo.db');
}

export function openDatabase(path: string = databasePath()): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const raw = new DatabaseSync(path);

  // Durability + correctness pragmas. `foreign_keys` is OFF by default in
  // SQLite and must be enabled per connection or the FK clauses are decorative.
  raw.exec('PRAGMA journal_mode = WAL');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec('PRAGMA busy_timeout = 5000');

  let txDepth = 0;

  const db: Db = {
    all<T>(sql: string, params: SqlParam[] = []): T[] {
      return raw.prepare(sql).all(...params) as T[];
    },
    get<T>(sql: string, params: SqlParam[] = []): T | undefined {
      return raw.prepare(sql).get(...params) as T | undefined;
    },
    run(sql: string, params: SqlParam[] = []) {
      const r = raw.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowid: r.lastInsertRowid };
    },
    exec(sql: string) {
      raw.exec(sql);
    },
    /**
     * Transactions nest via SAVEPOINT, so a repository can open one without
     * knowing whether a caller already did. Only the outermost commit is real.
     */
    tx<T>(fn: () => T): T {
      const name = `sp_${txDepth}`;
      raw.exec(txDepth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
      txDepth++;
      try {
        const out = fn();
        txDepth--;
        raw.exec(txDepth === 0 ? 'COMMIT' : `RELEASE ${name}`);
        return out;
      } catch (err) {
        txDepth--;
        raw.exec(txDepth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${name}`);
        throw err;
      }
    },
    close() {
      raw.close();
    },
    raw,
  };

  return db;
}

export function db(): Db {
  if (!singleton) singleton = openDatabase();
  return singleton;
}

/** Test helper — point the singleton at an in-memory database. */
export function useDatabase(instance: Db): void {
  singleton = instance;
}

export function closeDatabase(): void {
  singleton?.close();
  singleton = null;
}

// ---------------------------------------------------------------------------
// Codecs — SQL columns are snake_case scalars, domain types are camelCase
// with booleans, arrays and nested objects. The codec is the only place that
// knows the difference.
// ---------------------------------------------------------------------------

export type ColumnKind = 'bool' | 'json' | 'csv' | 'number' | 'text';

/** Declares the non-obvious columns for a table; everything else passes through. */
export type Codec = Record<string, ColumnKind>;

export function snakeToCamel(s: string): string {
  return s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

export function camelToSnake(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/** SQL row -> domain object. */
export function decode<T>(row: Row | undefined, codec: Codec = {}): T | undefined {
  if (!row) return undefined;
  const out: Row = {};
  for (const [col, value] of Object.entries(row)) {
    const key = snakeToCamel(col);
    out[key] = decodeValue(value, codec[col] ?? codec[key]);
  }
  return out as T;
}

export function decodeAll<T>(rows: Row[], codec: Codec = {}): T[] {
  return rows.map((r) => decode<T>(r, codec) as T);
}

function decodeValue(value: unknown, kind: ColumnKind | undefined): unknown {
  if (value === null || value === undefined) {
    // A null CSV/JSON array column is more useful to callers as an empty array.
    return kind === 'csv' || kind === 'json' ? null : null;
  }
  switch (kind) {
    case 'bool':
      return value === 1 || value === '1' || value === true;
    case 'json':
      return typeof value === 'string' ? JSON.parse(value) : value;
    case 'csv':
      return typeof value === 'string' && value.length > 0 ? value.split(',') : [];
    case 'number':
      return typeof value === 'bigint' ? Number(value) : value;
    default:
      return typeof value === 'bigint' ? Number(value) : value;
  }
}

/** Domain object -> SQL parameters, keyed by column name. */
export function encode(obj: Record<string, unknown>, codec: Codec = {}): Record<string, SqlParam> {
  const out: Record<string, SqlParam> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    const col = camelToSnake(key);
    out[col] = encodeValue(value, codec[col] ?? codec[key]);
  }
  return out;
}

export function encodeValue(value: unknown, kind?: ColumnKind): SqlParam {
  if (value === null || value === undefined) return null;
  if (kind === 'bool' || typeof value === 'boolean') return value ? 1 : 0;
  if (kind === 'csv') return Array.isArray(value) ? value.join(',') : String(value);
  if (kind === 'json') return JSON.stringify(value);
  if (Array.isArray(value) || (typeof value === 'object' && !(value instanceof Uint8Array))) {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') return value;
  return String(value);
}

/**
 * Build an INSERT from a domain object.
 * Returns the SQL and positional params so callers stay injection-safe.
 */
export function buildInsert(
  table: string,
  obj: Record<string, unknown>,
  codec: Codec = {},
  opts: { orReplace?: boolean } = {},
): { sql: string; params: SqlParam[] } {
  const data = encode(obj, codec);
  const cols = Object.keys(data);
  const verb = opts.orReplace ? 'INSERT OR REPLACE' : 'INSERT';
  return {
    sql: `${verb} INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
    params: cols.map((c) => data[c]),
  };
}

/** Build an UPDATE ... WHERE id = ? from a partial domain object. */
export function buildUpdate(
  table: string,
  id: string,
  patch: Record<string, unknown>,
  codec: Codec = {},
  idColumn = 'id',
): { sql: string; params: SqlParam[] } | null {
  const data = encode(patch, codec);
  const cols = Object.keys(data).filter((c) => c !== idColumn);
  if (cols.length === 0) return null;
  return {
    sql: `UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE ${idColumn} = ?`,
    params: [...cols.map((c) => data[c]), id],
  };
}

/** `IN (?, ?, ?)` helper — SQLite has no array binding. */
export function placeholders(n: number): string {
  return Array.from({ length: n }, () => '?').join(', ');
}
