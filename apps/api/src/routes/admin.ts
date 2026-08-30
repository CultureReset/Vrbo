/** Marketplace operator console. Every route requires the `admin` role. */

import { notFound } from '@vrbo/shared/errors';
import { today } from '@vrbo/shared/dates';
import { db } from '@vrbo/db/client';
import {
  accounts as accountRepo,
  bookings as bookingRepo,
  misc as miscRepo,
  properties as propertyRepo,
  users as userRepo,
} from '@vrbo/db/repositories';
import { analytics, jobs, listModules, getConfig, configure, payoutService } from '@vrbo/core';
import { Router } from '../http/router.ts';
import { requireAdmin, safeUser } from '../http/auth.ts';
import { list, optionalInt, optionalStr, str } from '../http/params.ts';

export const adminRoutes = new Router();

adminRoutes.get('/stats', (ctx) => {
  requireAdmin(ctx);
  return analytics.platformStats(db());
});

adminRoutes.get('/users', (ctx) => {
  requireAdmin(ctx);
  const page = optionalInt(ctx.query.get('page'), 1) ?? 1;
  const pageSize = optionalInt(ctx.query.get('pageSize'), 50) ?? 50;

  return {
    items: userRepo
      .listUsers(
        {
          role: (optionalStr(ctx.query.get('role')) as 'host') ?? undefined,
          search: optionalStr(ctx.query.get('q')),
          limit: pageSize,
          offset: (page - 1) * pageSize,
        },
        db(),
      )
      .map(safeUser),
    total: userRepo.countUsers(db()),
    page,
    pageSize,
  };
});

adminRoutes.patch('/users/:id', (ctx) => {
  requireAdmin(ctx);
  const user = userRepo.findUserById(ctx.params.id, db());
  if (!user) throw notFound('User');

  const status = optionalStr(ctx.body.status) as 'active' | 'suspended' | undefined;
  const roles = ctx.body.roles !== undefined ? (list(ctx.body.roles) as ('admin' | 'host')[]) : undefined;
  const updated = userRepo.updateUser(ctx.params.id, { status, roles }, db());

  // Suspending must take effect immediately, not at token expiry.
  if (status === 'suspended') userRepo.destroyUserSessions(ctx.params.id, db());

  miscRepo.recordAudit(
    {
      actorId: ctx.user!.id,
      actorRole: 'admin',
      action: 'admin.user_updated',
      entityType: 'user',
      entityId: ctx.params.id,
      changes: miscRepo.diff(user as unknown as Record<string, unknown>, { status, roles }),
      ip: ctx.ip,
    },
    db(),
  );

  return safeUser(updated!);
});

adminRoutes.get('/accounts', (ctx) => {
  requireAdmin(ctx);
  return accountRepo.listAccounts({ limit: 200 }, db()).map((account) => ({
    account,
    listings: propertyRepo.listPropertiesByAccount(account.id, {}, db()).length,
    members: accountRepo.listMembers(account.id, db()).length,
    bookings: bookingRepo.countBookings({ accountId: account.id }, db()),
    revenue: bookingRepo.bookingTotals(
      { accountId: account.id, statuses: ['confirmed', 'checked_in', 'completed'] },
      db(),
    ),
  }));
});

adminRoutes.patch('/accounts/:id', (ctx) => {
  requireAdmin(ctx);
  return accountRepo.updateAccount(
    ctx.params.id,
    {
      status: optionalStr(ctx.body.status) as 'active' | undefined,
      commissionPct: ctx.body.commissionPct !== undefined ? Number(ctx.body.commissionPct) : undefined,
    },
    db(),
  );
});

adminRoutes.get('/properties', (ctx) => {
  requireAdmin(ctx);
  const status = optionalStr(ctx.query.get('status'));
  const rows = db().all<{ id: string }>(
    status
      ? 'SELECT id FROM properties WHERE status = ? ORDER BY created_at DESC LIMIT 200'
      : 'SELECT id FROM properties ORDER BY created_at DESC LIMIT 200',
    status ? [status] : [],
  );

  return rows.map((r) => {
    const property = propertyRepo.findPropertyById(r.id, db())!;
    return {
      property,
      account: accountRepo.findAccountById(property.accountId, db()),
      photo: propertyRepo.listPhotos(property.id, db())[0]?.url ?? null,
    };
  });
});

/** Approve or reject a listing sitting in review. */
adminRoutes.post('/properties/:id/status', (ctx) => {
  requireAdmin(ctx);
  const status = str(ctx.body.status, 'status') as 'published';
  const updated = propertyRepo.setPropertyStatus(ctx.params.id, status, db());

  miscRepo.recordAudit(
    {
      actorId: ctx.user!.id,
      actorRole: 'admin',
      action: `listing.${status}`,
      entityType: 'property',
      entityId: ctx.params.id,
      ip: ctx.ip,
    },
    db(),
  );

  return updated;
});

adminRoutes.get('/bookings', (ctx) => {
  requireAdmin(ctx);
  const page = optionalInt(ctx.query.get('page'), 1) ?? 1;
  const pageSize = optionalInt(ctx.query.get('pageSize'), 50) ?? 50;
  const statuses = list(ctx.query.get('status')) as ('confirmed' | 'pending')[];

  const query = {
    statuses: statuses.length ? statuses : undefined,
    search: optionalStr(ctx.query.get('q')),
    limit: pageSize,
    offset: (page - 1) * pageSize,
    order: 'created_at DESC' as const,
  };

  return {
    items: bookingRepo.listBookings(query, db()).map((booking) => ({
      booking,
      property: propertyRepo.findPropertyById(booking.propertyId, db()),
      account: accountRepo.findAccountById(booking.accountId, db()),
    })),
    total: bookingRepo.countBookings(query, db()),
    page,
    pageSize,
  };
});

adminRoutes.get('/audit', (ctx) => {
  requireAdmin(ctx);
  return miscRepo.listAudit(
    {
      entityType: optionalStr(ctx.query.get('entityType')),
      entityId: optionalStr(ctx.query.get('entityId')),
      actorId: optionalStr(ctx.query.get('actorId')),
      limit: optionalInt(ctx.query.get('limit'), 100),
    },
    db(),
  );
});

// --- Platform configuration ------------------------------------------------

/** Which module implementation is serving each extension point. */
adminRoutes.get('/modules', (ctx) => {
  requireAdmin(ctx);
  return { modules: listModules(), config: getConfig() };
});

/**
 * Live-tunes the commercial configuration. Changes are in-memory: they take
 * effect immediately and reset on restart, which is what you want for a
 * console that operators experiment in.
 */
adminRoutes.patch('/config', (ctx) => {
  requireAdmin(ctx);
  const numeric = [
    'serviceFeePct',
    'serviceFeeCap',
    'defaultCommissionPct',
    'depositThresholdDays',
    'depositPct',
    'balanceDueDaysBeforeCheckIn',
    'pendingRequestTtlHours',
    'payoutReleaseDaysAfterCheckIn',
  ] as const;

  const patch: Record<string, unknown> = {};
  for (const key of numeric) {
    if (ctx.body[key] !== undefined) patch[key] = Number(ctx.body[key]);
  }
  if (ctx.body.discountStrategy !== undefined) patch.discountStrategy = ctx.body.discountStrategy;

  return configure(patch);
});

// --- Jobs ------------------------------------------------------------------

adminRoutes.get('/jobs', (ctx) => {
  requireAdmin(ctx);
  return jobs.listJobs();
});

adminRoutes.post('/jobs/:name/run', (ctx) => {
  requireAdmin(ctx);
  return jobs.runJob(ctx.params.name, optionalStr(ctx.body.asOf) ?? today(), db());
});

adminRoutes.post('/jobs/daily', (ctx) => {
  requireAdmin(ctx);
  return jobs.runDailyBatch(optionalStr(ctx.body.asOf) ?? today(), db());
});

adminRoutes.post('/payouts/run-all', (ctx) => {
  requireAdmin(ctx);
  return payoutService.runAllPayouts(today(), db());
});
