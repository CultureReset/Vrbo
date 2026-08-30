/**
 * Housekeeping routes.
 *
 * Mounted under `/api/partner`, so every one resolves a partner account and a
 * property scope before doing anything — a coordinator assigned to two of an
 * account's listings sees cleaning jobs for those two only.
 */

import { notFound } from '@vrbo/shared/errors';
import { addDays, today } from '@vrbo/shared/dates';
import { db } from '@vrbo/db/client';
import { housekeeping as repo } from '@vrbo/db/repositories';
import { housekeeping } from '@vrbo/core';
import { Router, created } from '../http/router.ts';
import { assertPropertyAccess, requirePartner } from '../http/auth.ts';
import { bool, date, int, list, optionalDate, optionalInt, optionalStr, pick, str } from '../http/params.ts';

export const housekeepingRoutes = new Router();

/** The actor recorded on every task event. */
function actorOf(partner: ReturnType<typeof requirePartner>) {
  return { id: partner.user.id, name: `${partner.user.firstName} ${partner.user.lastName}`.trim() };
}

// --- Board -----------------------------------------------------------------

housekeepingRoutes.get('/housekeeping', (ctx) => {
  const partner = requirePartner(ctx);
  const from = optionalDate(ctx.query.get('from')) ?? today();

  return housekeeping.board(
    partner.accountId,
    {
      from,
      to: optionalDate(ctx.query.get('to')) ?? addDays(from, 13),
      staffId: optionalStr(ctx.query.get('staffId')),
      propertyIds: partner.scopedPropertyIds.length ? partner.scopedPropertyIds : undefined,
      statuses: list(ctx.query.get('status')) as ('unassigned' | 'assigned')[],
    },
    db(),
  );
});

/** One cleaner's own job list — what a phone-only worker opens. */
housekeepingRoutes.get('/housekeeping/my-jobs', (ctx) => {
  const partner = requirePartner(ctx);
  const staffId = optionalStr(ctx.query.get('staffId'));

  // Default to the staff record linked to the caller, when there is one.
  const mine =
    staffId ??
    repo.listStaff(partner.accountId, {}, db()).find((s) => s.userId === partner.user.id)?.id;

  if (!mine) return [];
  return housekeeping.myJobs(mine, { from: optionalDate(ctx.query.get('from')) }, db());
});

housekeepingRoutes.get('/housekeeping/workload', (ctx) => {
  const partner = requirePartner(ctx);
  const from = optionalDate(ctx.query.get('from')) ?? today();
  return housekeeping.workload(partner.accountId, from, optionalDate(ctx.query.get('to')) ?? addDays(from, 30), db());
});

/**
 * Creates the missing turnover jobs for upcoming departures. Idempotent, so
 * the button can be pressed as often as anyone likes.
 */
housekeepingRoutes.post('/housekeeping/generate', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.generateTurnovers(
    partner.accountId,
    { from: optionalDate(ctx.body.from), to: optionalDate(ctx.body.to) },
    db(),
  );
});

// --- Tasks -----------------------------------------------------------------

housekeepingRoutes.get('/tasks/:id', (ctx) => {
  const partner = requirePartner(ctx);
  const task = repo.findTask(ctx.params.id, db());
  if (!task) throw notFound('Task');
  assertPropertyAccess(partner, task.propertyId);

  return {
    ...housekeeping.withContext(task, db()),
    events: repo.listTaskEvents(task.id, db()),
  };
});

housekeepingRoutes.post('/tasks', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const propertyId = str(ctx.body.propertyId, 'propertyId');
  assertPropertyAccess(partner, propertyId);

  return created(
    housekeeping.createAdHoc(
      {
        accountId: partner.accountId,
        propertyId,
        title: str(ctx.body.title, 'title'),
        kind: (optionalStr(ctx.body.kind) as 'custom') ?? 'custom',
        dueDate: date(ctx.body.dueDate, 'dueDate'),
        staffId: optionalStr(ctx.body.staffId) ?? null,
        priority: (optionalStr(ctx.body.priority) as 'normal') ?? 'normal',
        durationMin: optionalInt(ctx.body.durationMin, 60),
        windowFrom: optionalStr(ctx.body.windowFrom) ?? null,
        windowTo: optionalStr(ctx.body.windowTo) ?? null,
        notes: optionalStr(ctx.body.notes) ?? null,
        cost: optionalInt(ctx.body.cost),
        checklist: (ctx.body.checklist ?? []) as { label: string }[],
      },
      db(),
    ),
  );
});

housekeepingRoutes.patch('/tasks/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const task = repo.findTask(ctx.params.id, db());
  if (!task) throw notFound('Task');
  assertPropertyAccess(partner, task.propertyId);

  return repo.updateTask(
    ctx.params.id,
    pick(ctx.body, ['title', 'dueDate', 'windowFrom', 'windowTo', 'durationMin', 'priority', 'notes', 'cost']),
    db(),
  );
});

housekeepingRoutes.delete('/tasks/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const task = repo.findTask(ctx.params.id, db());
  if (!task) throw notFound('Task');
  assertPropertyAccess(partner, task.propertyId);
  repo.deleteTask(ctx.params.id, db());
  return { ok: true };
});

// --- Working a task --------------------------------------------------------

housekeepingRoutes.post('/tasks/:id/assign', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.assign(ctx.params.id, optionalStr(ctx.body.staffId) ?? null, actorOf(partner), db());
});

housekeepingRoutes.post('/tasks/:id/start', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.start(ctx.params.id, actorOf(partner), db());
});

housekeepingRoutes.post('/tasks/:id/items/:itemId', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.toggleItem(
    ctx.params.id,
    ctx.params.itemId,
    bool(ctx.body.done) ?? true,
    actorOf(partner),
    db(),
  );
});

housekeepingRoutes.post('/tasks/:id/complete', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.complete(
    ctx.params.id,
    actorOf(partner),
    {
      notes: optionalStr(ctx.body.notes) ?? null,
      photos: (ctx.body.photos ?? []) as { url: string; caption: string | null }[],
    },
    db(),
  );
});

housekeepingRoutes.post('/tasks/:id/verify', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.verify(ctx.params.id, actorOf(partner), db());
});

housekeepingRoutes.post('/tasks/:id/block', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.block(ctx.params.id, str(ctx.body.reason, 'reason'), actorOf(partner), db());
});

housekeepingRoutes.post('/tasks/:id/cancel', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return housekeeping.cancel(ctx.params.id, actorOf(partner), db());
});

// --- Staff -----------------------------------------------------------------

housekeepingRoutes.get('/staff', (ctx) => {
  const partner = requirePartner(ctx);
  return repo.listStaff(partner.accountId, { activeOnly: false }, db());
});

housekeepingRoutes.post('/staff', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  return created(
    repo.createStaff(
      {
        accountId: partner.accountId,
        name: str(ctx.body.name, 'name'),
        role: (optionalStr(ctx.body.role) as 'cleaner') ?? 'cleaner',
        email: optionalStr(ctx.body.email) ?? null,
        phone: optionalStr(ctx.body.phone) ?? null,
        propertyIds: list(ctx.body.propertyIds),
        defaultRate: optionalInt(ctx.body.defaultRate, 0),
        color: optionalStr(ctx.body.color),
        notes: optionalStr(ctx.body.notes) ?? null,
      },
      db(),
    ),
  );
});

housekeepingRoutes.patch('/staff/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const staff = repo.findStaff(ctx.params.id, db());
  if (!staff || staff.accountId !== partner.accountId) throw notFound('Staff member');

  return repo.updateStaff(
    ctx.params.id,
    {
      ...pick(ctx.body, ['name', 'email', 'phone', 'role', 'defaultRate', 'color', 'active', 'notes']),
      ...(ctx.body.propertyIds !== undefined ? { propertyIds: list(ctx.body.propertyIds) } : {}),
    },
    db(),
  );
});

housekeepingRoutes.delete('/staff/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const staff = repo.findStaff(ctx.params.id, db());
  if (!staff || staff.accountId !== partner.accountId) throw notFound('Staff member');
  repo.deleteStaff(ctx.params.id, db());
  return { ok: true };
});

// --- Templates -------------------------------------------------------------

housekeepingRoutes.get('/task-templates', (ctx) => {
  const partner = requirePartner(ctx);
  return repo.listTemplates(partner.accountId, db());
});

housekeepingRoutes.post('/task-templates', (ctx) => {
  const partner = requirePartner(ctx, { write: true });

  return created(
    repo.createTemplate(
      {
        accountId: partner.accountId,
        propertyId: optionalStr(ctx.body.propertyId) ?? null,
        name: str(ctx.body.name, 'name'),
        kind: (optionalStr(ctx.body.kind) as 'turnover') ?? 'turnover',
        items: ((ctx.body.items ?? []) as { label: string; room?: string; required?: boolean }[]).map(
          (item, i) => ({
            id: `chk_${i}`,
            label: item.label,
            room: item.room ?? null,
            required: item.required ?? true,
          }),
        ),
        durationMin: int(ctx.body.durationMin ?? 120, 'durationMin', { min: 15, max: 960 }),
        active: bool(ctx.body.active) ?? true,
      },
      db(),
    ),
  );
});

housekeepingRoutes.patch('/task-templates/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const template = repo.findTemplate(ctx.params.id, db());
  if (!template || template.accountId !== partner.accountId) throw notFound('Template');

  repo.updateTemplate(ctx.params.id, pick(ctx.body, ['name', 'durationMin', 'active', 'items']), db());
  return repo.findTemplate(ctx.params.id, db());
});

housekeepingRoutes.delete('/task-templates/:id', (ctx) => {
  const partner = requirePartner(ctx, { write: true });
  const template = repo.findTemplate(ctx.params.id, db());
  if (!template || template.accountId !== partner.accountId) throw notFound('Template');
  repo.deleteTemplate(ctx.params.id, db());
  return { ok: true };
});
