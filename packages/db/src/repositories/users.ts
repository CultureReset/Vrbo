/** Users and sessions. */

import type { PublicUser, Role, Session, User } from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId, newToken } from '@vrbo/shared/ids';
import { buildInsert, buildUpdate, db as defaultDb, decode, decodeAll, type Db } from '../client.ts';
import { userCodec } from '../codecs.ts';

const SELECT = 'SELECT * FROM users';

export function findUserById(id: string, db: Db = defaultDb()): User | undefined {
  return decode<User>(db.get(`${SELECT} WHERE id = ?`, [id]), userCodec);
}

export function findUserByEmail(email: string, db: Db = defaultDb()): User | undefined {
  return decode<User>(db.get(`${SELECT} WHERE email = ? COLLATE NOCASE`, [email]), userCodec);
}

export function listUsers(
  opts: { role?: Role; search?: string; limit?: number; offset?: number } = {},
  db: Db = defaultDb(),
): User[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (opts.role) {
    // roles is a CSV column; match the role as a whole comma-delimited token.
    where.push("(',' || roles || ',') LIKE ?");
    params.push(`%,${opts.role},%`);
  }
  if (opts.search) {
    where.push('(email LIKE ? OR first_name LIKE ? OR last_name LIKE ?)');
    const q = `%${opts.search}%`;
    params.push(q, q, q);
  }
  const sql = `${SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
  params.push(opts.limit ?? 50, opts.offset ?? 0);
  return decodeAll<User>(db.all(sql, params), userCodec);
}

export function countUsers(db: Db = defaultDb()): number {
  return db.get<{ n: number }>('SELECT COUNT(*) AS n FROM users')?.n ?? 0;
}

export type NewUser = {
  email: string;
  passwordHash: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  roles?: Role[];
  locale?: string;
  currency?: string;
};

export function createUser(input: NewUser, db: Db = defaultDb()): User {
  const ts = nowISO();
  const row = {
    id: newId('user'),
    email: input.email.toLowerCase(),
    passwordHash: input.passwordHash,
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone ?? null,
    avatarUrl: null,
    roles: input.roles ?? ['traveler'],
    locale: input.locale ?? 'en-US',
    currency: input.currency ?? 'USD',
    emailVerifiedAt: null,
    phoneVerifiedAt: null,
    identityVerifiedAt: null,
    status: 'active',
    lastLoginAt: null,
    createdAt: ts,
    updatedAt: ts,
  };
  const { sql, params } = buildInsert('users', row, userCodec);
  db.run(sql, params);
  return findUserById(row.id, db)!;
}

export function updateUser(id: string, patch: Partial<User>, db: Db = defaultDb()): User | undefined {
  const built = buildUpdate('users', id, { ...patch, updatedAt: nowISO() }, userCodec);
  if (built) db.run(built.sql, built.params);
  return findUserById(id, db);
}

/** Adds a role without disturbing the ones already held. */
export function grantRole(id: string, role: Role, db: Db = defaultDb()): User | undefined {
  const user = findUserById(id, db);
  if (!user) return undefined;
  if (user.roles.includes(role)) return user;
  return updateUser(id, { roles: [...user.roles, role] }, db);
}

export function touchLogin(id: string, db: Db = defaultDb()): void {
  db.run('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?', [nowISO(), nowISO(), id]);
}

/** Strips everything a stranger must not see. */
export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    firstName: u.firstName,
    lastInitial: u.lastName ? `${u.lastName[0]}.` : '',
    avatarUrl: u.avatarUrl,
    memberSince: u.createdAt,
    identityVerified: Boolean(u.identityVerifiedAt),
  };
}

// --- Sessions --------------------------------------------------------------

const SESSION_TTL_DAYS = 30;

export function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null } = {},
  db: Db = defaultDb(),
): Session {
  const token = newToken(32);
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_TTL_DAYS * 86_400_000);
  db.run(
    'INSERT INTO sessions (token, user_id, user_agent, ip, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [token, userId, meta.userAgent ?? null, meta.ip ?? null, created.toISOString(), expires.toISOString()],
  );
  return {
    token,
    userId,
    createdAt: created.toISOString(),
    expiresAt: expires.toISOString(),
    userAgent: meta.userAgent ?? null,
  };
}

/** Returns the user behind a token, or undefined if missing/expired. */
export function findUserBySessionToken(token: string, db: Db = defaultDb()): User | undefined {
  const row = db.get<{ user_id: string; expires_at: string }>(
    'SELECT user_id, expires_at FROM sessions WHERE token = ?',
    [token],
  );
  if (!row) return undefined;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    destroySession(token, db);
    return undefined;
  }
  return findUserById(row.user_id, db);
}

export function destroySession(token: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM sessions WHERE token = ?', [token]);
}

export function destroyUserSessions(userId: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

/** Housekeeping — safe to call on boot. */
export function purgeExpiredSessions(db: Db = defaultDb()): number {
  return db.run('DELETE FROM sessions WHERE expires_at < ?', [nowISO()]).changes;
}
