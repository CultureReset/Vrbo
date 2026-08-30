/**
 * Password hashing — scrypt from the Node standard library.
 *
 * Stored format: `scrypt$N$r$p$<salt-b64url>$<hash-b64url>`. The parameters
 * travel with the hash, so raising the cost later does not invalidate existing
 * credentials: `needsRehash` tells the login path when to transparently
 * upgrade a user's stored hash on their next successful sign-in.
 */

import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

/** Current cost. N must be a power of two; 2^15 is ~100ms on a modern core. */
const PARAMS = { N: 1 << 15, r: 8, p: 1 };
const KEYLEN = 32;
const SALT_BYTES = 16;
/** scrypt needs roughly 128 * N * r bytes; the default 32MB cap is too low. */
const maxmemFor = (N: number, r: number) => 256 * N * r;

function serialize(salt: Buffer, hash: Buffer, N: number, r: number, p: number): string {
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

type Parsed = { N: number; r: number; p: number; salt: Buffer; hash: Buffer };

function parse(stored: string): Parsed | null {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, n, r, p, salt, hash] = parts;
  const parsed = {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    salt: Buffer.from(salt, 'base64url'),
    hash: Buffer.from(hash, 'base64url'),
  };
  if (!Number.isInteger(parsed.N) || !Number.isInteger(parsed.r) || !Number.isInteger(parsed.p)) {
    return null;
  }
  return parsed;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const hash = await scryptAsync(password, salt, KEYLEN, {
    ...PARAMS,
    maxmem: maxmemFor(PARAMS.N, PARAMS.r),
  });
  return serialize(salt, hash, PARAMS.N, PARAMS.r, PARAMS.p);
}

/** Synchronous variant — for the seed script and tests only. */
export function hashPasswordSync(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSync(password, salt, KEYLEN, {
    ...PARAMS,
    maxmem: maxmemFor(PARAMS.N, PARAMS.r),
  });
  return serialize(salt, hash, PARAMS.N, PARAMS.r, PARAMS.p);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  const candidate = await scryptAsync(password, parsed.salt, parsed.hash.length, {
    N: parsed.N,
    r: parsed.r,
    p: parsed.p,
    maxmem: maxmemFor(parsed.N, parsed.r),
  });
  // Constant-time: a length mismatch alone must not short-circuit the compare.
  if (candidate.length !== parsed.hash.length) return false;
  return timingSafeEqual(candidate, parsed.hash);
}

/** True when the stored hash used weaker parameters than the current policy. */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  if (!parsed) return true;
  return parsed.N < PARAMS.N || parsed.r < PARAMS.r || parsed.p < PARAMS.p;
}
