/** Sign up, sign in, sign out, and "who am I". */

import { badRequest, unauthorized } from '@vrbo/shared/errors';
import { hashPassword, needsRehash, verifyPassword } from '@vrbo/shared/passwords';
import { db } from '@vrbo/db/client';
import { accounts as accountRepo, misc as miscRepo, users as userRepo } from '@vrbo/db/repositories';
import { Router, created } from '../http/router.ts';
import { SESSION_COOKIE, requireUser, safeUser } from '../http/auth.ts';
import { optionalStr, str } from '../http/params.ts';

export const authRoutes = new Router();

/** Session lifetime in seconds, matching the row the repository writes. */
const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

authRoutes.post('/signup', async (ctx) => {
  const email = str(ctx.body.email, 'email').toLowerCase();
  const password = str(ctx.body.password, 'password');
  const firstName = str(ctx.body.firstName, 'firstName');
  const lastName = str(ctx.body.lastName, 'lastName');

  if (!EMAIL.test(email)) {
    throw badRequest('Enter a valid email address.', { email: 'That does not look like an email address.' });
  }
  if (password.length < 8) {
    throw badRequest('Choose a longer password.', { password: 'Use at least 8 characters.' });
  }
  if (userRepo.findUserByEmail(email, db())) {
    throw badRequest('An account with that email already exists.', { email: 'Already registered.' });
  }

  const user = userRepo.createUser(
    {
      email,
      passwordHash: await hashPassword(password),
      firstName,
      lastName,
      phone: optionalStr(ctx.body.phone) ?? null,
      roles: ['traveler'],
    },
    db(),
  );

  const session = userRepo.createSession(
    user.id,
    { userAgent: ctx.req.headers['user-agent'] ?? null, ip: ctx.ip },
    db(),
  );
  ctx.setCookie(SESSION_COOKIE, session.token, { maxAge: COOKIE_MAX_AGE });

  miscRepo.recordAudit(
    { actorId: user.id, actorRole: 'traveler', action: 'user.signup', entityType: 'user', entityId: user.id, ip: ctx.ip },
    db(),
  );

  return created({ user: safeUser(user), token: session.token });
});

authRoutes.post('/login', async (ctx) => {
  const email = str(ctx.body.email, 'email').toLowerCase();
  const password = str(ctx.body.password, 'password');

  const user = userRepo.findUserByEmail(email, db());

  // Same message and roughly the same work either way, so the response does
  // not reveal whether an address is registered.
  if (!user || !user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    throw unauthorized('That email and password do not match.');
  }
  if (user.status !== 'active') {
    throw unauthorized('This account has been suspended.');
  }

  // Transparently upgrade a hash written under weaker parameters.
  if (needsRehash(user.passwordHash)) {
    userRepo.updateUser(user.id, { passwordHash: await hashPassword(password) }, db());
  }

  const session = userRepo.createSession(
    user.id,
    { userAgent: ctx.req.headers['user-agent'] ?? null, ip: ctx.ip },
    db(),
  );
  userRepo.touchLogin(user.id, db());
  ctx.setCookie(SESSION_COOKIE, session.token, { maxAge: COOKIE_MAX_AGE });

  return { user: safeUser(user), token: session.token };
});

authRoutes.post('/logout', (ctx) => {
  if (ctx.sessionToken) userRepo.destroySession(ctx.sessionToken, db());
  ctx.clearCookie(SESSION_COOKIE);
  return { ok: true };
});

/**
 * The session bootstrap the web app calls on every load: who the caller is,
 * which partner accounts they can act on, and their unread badge counts.
 */
authRoutes.get('/me', (ctx) => {
  if (!ctx.user) return { user: null, accounts: [], unread: { traveler: 0, host: 0 } };
  const user = ctx.user;

  const memberships = accountRepo.listMembershipsForUser(user.id, db());
  const accounts = memberships
    .map((m) => {
      const account = accountRepo.findAccountById(m.accountId, db());
      if (!account) return null;
      return {
        id: account.id,
        displayName: account.displayName,
        type: account.type,
        status: account.status,
        onboardingStatus: account.onboardingStatus,
        onboardingStep: account.onboardingStep,
        role: m.role,
        scopedPropertyIds: m.propertyIds,
      };
    })
    .filter(Boolean);

  const travelerUnread =
    db().get<{ n: number | null }>('SELECT SUM(traveler_unread) AS n FROM conversations WHERE traveler_id = ?', [
      user.id,
    ])?.n ?? 0;

  const hostUnread = accounts.length
    ? db().get<{ n: number | null }>(
        `SELECT SUM(host_unread) AS n FROM conversations WHERE account_id IN (${accounts.map(() => '?').join(',')})`,
        accounts.map((a) => a!.id),
      )?.n ?? 0
    : 0;

  return { user: safeUser(user), accounts, unread: { traveler: travelerUnread, host: hostUnread } };
});

authRoutes.patch('/me', (ctx) => {
  const user = requireUser(ctx);
  const updated = userRepo.updateUser(
    user.id,
    {
      firstName: optionalStr(ctx.body.firstName) ?? user.firstName,
      lastName: optionalStr(ctx.body.lastName) ?? user.lastName,
      phone: optionalStr(ctx.body.phone) ?? user.phone,
      avatarUrl: optionalStr(ctx.body.avatarUrl) ?? user.avatarUrl,
      locale: optionalStr(ctx.body.locale) ?? user.locale,
      currency: (optionalStr(ctx.body.currency) as typeof user.currency) ?? user.currency,
    },
    db(),
  );
  return { user: safeUser(updated!) };
});

authRoutes.post('/password', async (ctx) => {
  const user = requireUser(ctx);
  const current = str(ctx.body.currentPassword, 'currentPassword');
  const next = str(ctx.body.newPassword, 'newPassword');

  if (!user.passwordHash || !(await verifyPassword(current, user.passwordHash))) {
    throw badRequest('Your current password is not correct.', { currentPassword: 'Incorrect password.' });
  }
  if (next.length < 8) {
    throw badRequest('Choose a longer password.', { newPassword: 'Use at least 8 characters.' });
  }

  userRepo.updateUser(user.id, { passwordHash: await hashPassword(next) }, db());
  // Every other device is signed out; the current session is re-issued.
  userRepo.destroyUserSessions(user.id, db());
  const session = userRepo.createSession(user.id, { userAgent: ctx.req.headers['user-agent'] ?? null, ip: ctx.ip }, db());
  ctx.setCookie(SESSION_COOKIE, session.token, { maxAge: COOKIE_MAX_AGE });

  return { ok: true, token: session.token };
});
