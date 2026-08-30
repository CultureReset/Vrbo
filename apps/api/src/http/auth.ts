/**
 * Authentication and authorisation helpers.
 *
 * Sessions are opaque tokens in an HttpOnly cookie, with a Bearer header
 * accepted as well so the API is usable from a native app or curl. There is no
 * JWT: revoking a session must be immediate, and a stateless token cannot be.
 */

import type { AccountMember, Role, User } from '@vrbo/shared/types';
import { forbidden, unauthorized } from '@vrbo/shared/errors';
import { db } from '@vrbo/db/client';
import { accounts as accountRepo, users as userRepo } from '@vrbo/db/repositories';
import type { RequestContext } from './router.ts';

export const SESSION_COOKIE = 'vrbo_session';

/** Resolves the caller from the cookie or Authorization header, if any. */
export function resolveUser(token: string | null): User | null {
  if (!token) return null;
  return userRepo.findUserBySessionToken(token, db()) ?? null;
}

export function tokenFrom(cookies: Record<string, string>, authorization: string | undefined): string | null {
  const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : null;
  return bearer || cookies[SESSION_COOKIE] || null;
}

/** The caller, or a 401. */
export function requireUser(ctx: RequestContext): User {
  if (!ctx.user) throw unauthorized();
  if (ctx.user.status !== 'active') throw forbidden('This account has been suspended.');
  return ctx.user;
}

export function requireRole(ctx: RequestContext, role: Role): User {
  const user = requireUser(ctx);
  if (!user.roles.includes(role)) throw forbidden(`This action requires the ${role} role.`);
  return user;
}

export function requireAdmin(ctx: RequestContext): User {
  return requireRole(ctx, 'admin');
}

export type PartnerContext = {
  user: User;
  membership: AccountMember;
  accountId: string;
  /** Empty means every property on the account. */
  scopedPropertyIds: string[];
  canWrite: boolean;
  canManageFinances: boolean;
};

/**
 * Resolves which partner account the caller is acting on.
 *
 * A user may belong to several accounts; `?accountId=` picks one, otherwise
 * their first membership is used. Admins may act on any account by naming it.
 */
export function requirePartner(ctx: RequestContext, opts: { write?: boolean } = {}): PartnerContext {
  const user = requireUser(ctx);
  const requested = ctx.query.get('accountId') ?? (ctx.body.accountId as string | undefined) ?? null;

  const memberships = accountRepo.listMembershipsForUser(user.id, db());

  let membership = requested
    ? memberships.find((m) => m.accountId === requested)
    : memberships[0];

  // An admin acting on a named account gets an implicit owner membership.
  if (!membership && user.roles.includes('admin') && requested) {
    membership = {
      id: 'admin-override',
      accountId: requested,
      userId: user.id,
      role: 'owner',
      propertyIds: [],
      invitedAt: user.createdAt,
      acceptedAt: user.createdAt,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  if (!membership) {
    throw forbidden('You are not a member of a partner account yet.');
  }

  const canWrite = accountRepo.memberCanWrite(membership);
  if (opts.write && !canWrite) {
    throw forbidden(`Your role (${membership.role}) cannot make changes.`);
  }

  return {
    user,
    membership,
    accountId: membership.accountId,
    scopedPropertyIds: membership.propertyIds,
    canWrite,
    canManageFinances: accountRepo.memberCanManageFinances(membership),
  };
}

/** Refuses access to a property outside the caller's scope. */
export function assertPropertyAccess(partner: PartnerContext, propertyId: string): void {
  if (!accountRepo.memberCanAccessProperty(partner.membership, propertyId)) {
    throw forbidden('You do not have access to that property.');
  }
  // Belt and braces: the property must also belong to the account in scope.
  const row = db().get<{ account_id: string }>('SELECT account_id FROM properties WHERE id = ?', [propertyId]);
  if (!row) throw forbidden('You do not have access to that property.');
  if (row.account_id !== partner.accountId && !partner.user.roles.includes('admin')) {
    throw forbidden('That property belongs to another account.');
  }
}

/** Strips the password hash before a user object crosses the wire. */
export function safeUser(user: User): Omit<User, 'passwordHash'> {
  const { passwordHash: _ignored, ...rest } = user;
  return rest;
}
