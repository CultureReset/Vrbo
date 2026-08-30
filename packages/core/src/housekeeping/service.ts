/**
 * Housekeeping.
 *
 * The bridge between reservations and the people who actually clean. Its whole
 * job is turning "a guest departs on the 14th" into "someone is booked to clean
 * on the 14th, before the 2pm arrival, and here is proof they did".
 *
 * Two ideas do most of the work:
 *
 *  1. **Turnovers are generated, not entered.** `generateTurnovers` walks
 *     upcoming departures and creates the missing jobs. It is idempotent — a
 *     unique index on (booking_id, kind) means running it twice changes
 *     nothing, so it is safe as a scheduled job and safe to trigger by hand.
 *
 *  2. **The deadline is the next arrival, not the checkout.** A same-day
 *     turnover — someone leaves at 10am and the next guest arrives at 4pm — is
 *     the job that goes wrong, so it is computed, flagged, and surfaced first.
 */

import type {
  Booking,
  CalendarDate,
  ChecklistItem,
  HousekeepingBoard,
  Staff,
  Task,
  TaskKind,
  TaskStatus,
  TaskWithContext,
} from '@vrbo/shared/types';
import { addDays, nowISO, today } from '@vrbo/shared/dates';
import { badRequest, forbidden, notFound, unprocessable } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  bookings as bookingRepo,
  housekeeping as repo,
  properties as propertyRepo,
} from '@vrbo/db/repositories';

/** Transitions the task board permits. Anything else is refused. */
const TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  unassigned: ['assigned', 'in_progress', 'cancelled'],
  assigned: ['in_progress', 'blocked', 'unassigned', 'cancelled'],
  in_progress: ['done', 'blocked', 'cancelled'],
  blocked: ['assigned', 'in_progress', 'cancelled'],
  done: ['verified', 'in_progress'],
  verified: [],
  cancelled: ['unassigned'],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

// ---------------------------------------------------------------------------
// Generating turnovers
// ---------------------------------------------------------------------------

export type GenerateResult = { created: number; skipped: number; tasks: Task[] };

/**
 * Creates the missing turnover job for every departure in the window.
 *
 * Idempotent by design: the unique index on (booking_id, kind) is the real
 * guarantee, and the pre-check just avoids the wasted insert.
 */
export function generateTurnovers(
  accountId: string,
  opts: { from?: CalendarDate; to?: CalendarDate } = {},
  db: Db = defaultDb(),
): GenerateResult {
  const from = opts.from ?? today();
  const to = opts.to ?? addDays(from, 60);

  const departures = bookingRepo.listBookings(
    {
      accountId,
      statuses: ['confirmed', 'checked_in', 'completed'],
      from,
      to: addDays(to, 1),
      limit: 500,
      order: 'check_in ASC',
    },
    db,
  );

  const result: GenerateResult = { created: 0, skipped: 0, tasks: [] };

  db.tx(() => {
    for (const booking of departures) {
      // The job happens on the checkout date, which must be inside the window.
      if (booking.checkOut < from || booking.checkOut > to) continue;

      if (repo.findTurnoverForBooking(booking.id, db)) {
        result.skipped++;
        continue;
      }

      const task = createTurnoverFor(booking, accountId, db);
      if (task) {
        result.created++;
        result.tasks.push(task);
      }
    }
  });

  return result;
}

/** Builds the turnover job for one departing reservation. */
function createTurnoverFor(booking: Booking, accountId: string, db: Db): Task | null {
  const property = propertyRepo.findPropertyById(booking.propertyId, db);
  if (!property) return null;

  const rules = propertyRepo.findHouseRules(booking.propertyId, db);
  const template = repo.templateFor(accountId, booking.propertyId, 'turnover', db);

  // The real deadline: the next reservation arriving at this property.
  const nextArrival = findNextArrival(booking.propertyId, booking.checkOut, db);
  const isSameDay = nextArrival?.checkIn === booking.checkOut;

  const guest = bookingRepo.primaryGuest(booking.id, db);

  return repo.createTask(
    {
      accountId,
      propertyId: booking.propertyId,
      bookingId: booking.id,
      templateId: template?.id ?? null,
      staffId: null,
      kind: 'turnover',
      title: `Turnover — ${property.title}`,
      status: 'unassigned',
      // A same-day turnover has no slack, so it outranks everything else.
      priority: isSameDay ? 'urgent' : 'normal',
      dueDate: booking.checkOut,
      windowFrom: rules?.checkOutBy ?? '10:00',
      windowTo: isSameDay ? (nextArrival ? findCheckInTime(nextArrival.propertyId, db) : '16:00') : '18:00',
      durationMin: template?.durationMin ?? 120,
      checklist: instantiate(template?.items ?? defaultChecklist(property.bedrooms, property.bathrooms)),
      notes: guest ? `Departing guest: ${guest.firstName} ${guest.lastName}` : null,
      photos: [],
      cost: 0,
      isSameDay,
      startedAt: null,
      completedAt: null,
      verifiedAt: null,
      verifiedBy: null,
      blockedReason: null,
    },
    db,
  );
}

function findNextArrival(propertyId: string, after: CalendarDate, db: Db): Booking | null {
  const upcoming = bookingRepo.listBookings(
    { propertyId, statuses: ['confirmed', 'checked_in'], from: after, limit: 5, order: 'check_in ASC' },
    db,
  );
  return upcoming.find((b) => b.checkIn >= after) ?? null;
}

function findCheckInTime(propertyId: string, db: Db): string {
  return propertyRepo.findHouseRules(propertyId, db)?.checkInFrom ?? '16:00';
}

/** Turns template items into live checklist items. */
function instantiate(items: { id: string; label: string; room: string | null; required: boolean }[]): ChecklistItem[] {
  return items.map((item) => ({ ...item, done: false, doneAt: null }));
}

/** Used when an account has not defined a template yet. */
function defaultChecklist(bedrooms: number, bathrooms: number): ChecklistItem[] {
  const items: { label: string; room: string | null; required: boolean }[] = [
    { label: 'Strip and remake all beds', room: null, required: true },
    { label: 'Wash, dry and put away all linens', room: null, required: true },
    { label: 'Clean and sanitise the kitchen', room: 'Kitchen', required: true },
    { label: 'Empty the fridge of guest food', room: 'Kitchen', required: true },
    { label: 'Run and empty the dishwasher', room: 'Kitchen', required: false },
    { label: 'Vacuum and mop all floors', room: null, required: true },
    { label: 'Take out all rubbish and recycling', room: null, required: true },
    { label: 'Restock consumables and toiletries', room: null, required: true },
    { label: 'Check for damage and report anything found', room: null, required: true },
    { label: 'Reset thermostat and lock up', room: null, required: true },
  ];

  for (let i = 1; i <= bathrooms; i++) {
    items.push({ label: `Deep clean bathroom ${i}`, room: `Bathroom ${i}`, required: true });
  }
  for (let i = 1; i <= bedrooms; i++) {
    items.push({ label: `Dust and reset bedroom ${i}`, room: `Bedroom ${i}`, required: true });
  }

  return items.map((item, i) => ({
    id: `chk_${i}`,
    label: item.label,
    room: item.room,
    required: item.required,
    done: false,
    doneAt: null,
  }));
}

// ---------------------------------------------------------------------------
// The board
// ---------------------------------------------------------------------------

/** Everything the housekeeping screen renders, in one call. */
export function board(
  accountId: string,
  opts: { from?: CalendarDate; to?: CalendarDate; staffId?: string; propertyIds?: string[]; statuses?: TaskStatus[] } = {},
  db: Db = defaultDb(),
): HousekeepingBoard {
  const from = opts.from ?? today();
  const to = opts.to ?? addDays(from, 13);

  const tasks = repo.listTasks(
    {
      accountId,
      from,
      to,
      staffId: opts.staffId,
      propertyIds: opts.propertyIds,
      statuses: opts.statuses,
      limit: 500,
    },
    db,
  );

  const staff = repo.listStaff(accountId, {}, db);
  const counts = repo.countTasksByStatus({ accountId, from, to }, db) as Record<TaskStatus, number>;

  const now = today();
  const open: TaskStatus[] = ['unassigned', 'assigned', 'in_progress', 'blocked'];

  return {
    from,
    to,
    tasks: tasks.map((task) => withContext(task, db)),
    staff,
    counts,
    overdue: tasks.filter((t) => t.dueDate < now && open.includes(t.status)).length,
    sameDay: tasks.filter((t) => t.isSameDay && open.includes(t.status)).length,
    unassigned: tasks.filter((t) => t.status === 'unassigned').length,
  };
}

/** Attaches the property, assignee, departing booking and next arrival. */
export function withContext(task: Task, db: Db = defaultDb()): TaskWithContext {
  const property = propertyRepo.findPropertyById(task.propertyId, db);
  const staff = task.staffId ? repo.findStaff(task.staffId, db) : undefined;
  const booking = task.bookingId ? bookingRepo.findBookingById(task.bookingId, db) : undefined;
  const guest = booking ? bookingRepo.primaryGuest(booking.id, db) : undefined;
  const next = findNextArrival(task.propertyId, task.dueDate, db);

  return {
    task,
    property: property
      ? {
          id: property.id,
          title: property.title,
          reference: property.reference,
          city: property.city,
          region: property.region,
        }
      : null,
    staff: staff ? { id: staff.id, name: staff.name, color: staff.color, phone: staff.phone } : null,
    booking: booking
      ? {
          id: booking.id,
          reference: booking.reference,
          checkOut: booking.checkOut,
          guestName: guest ? `${guest.firstName} ${guest.lastName}` : null,
        }
      : null,
    nextArrival: next ? { id: next.id, reference: next.reference, checkIn: next.checkIn } : null,
  };
}

/** One cleaner's own job list — what a phone-only worker sees. */
export function myJobs(
  staffId: string,
  opts: { from?: CalendarDate; to?: CalendarDate } = {},
  db: Db = defaultDb(),
): TaskWithContext[] {
  const from = opts.from ?? today();
  return repo
    .listTasks(
      { staffId, from, to: opts.to ?? addDays(from, 13), statuses: ['assigned', 'in_progress', 'blocked'] },
      db,
    )
    .map((task) => withContext(task, db));
}

// ---------------------------------------------------------------------------
// Working a task
// ---------------------------------------------------------------------------

function mustFind(id: string, db: Db): Task {
  const task = repo.findTask(id, db);
  if (!task) throw notFound('Task');
  return task;
}

function move(task: Task, to: TaskStatus): void {
  if (!canTransition(task.status, to)) {
    throw unprocessable(`A ${task.status} task cannot become ${to}.`, { from: task.status, to });
  }
}

export function assign(
  taskId: string,
  staffId: string | null,
  actor: { id: string; name: string },
  db: Db = defaultDb(),
): Task {
  return db.tx(() => {
    const task = mustFind(taskId, db);

    if (staffId === null) {
      move(task, 'unassigned');
      const updated = repo.updateTask(taskId, { staffId: null, status: 'unassigned' }, db)!;
      repo.recordTaskEvent({ taskId, actorId: actor.id, actorName: actor.name, action: 'unassigned' }, db);
      return updated;
    }

    const staff = repo.findStaff(staffId, db);
    if (!staff) throw notFound('Staff member');
    if (staff.accountId !== task.accountId) throw forbidden('That person is on another account.');
    if (!repo.staffCoversProperty(staff, task.propertyId)) {
      throw badRequest(`${staff.name} is not assigned to this property.`, {
        staffId: 'Not available for this property.',
      });
    }

    if (task.status === 'unassigned' || task.status === 'blocked') move(task, 'assigned');

    const updated = repo.updateTask(
      taskId,
      {
        staffId,
        status: task.status === 'in_progress' ? 'in_progress' : 'assigned',
        // Cost defaults to the assignee's rate unless one was set explicitly.
        cost: task.cost > 0 ? task.cost : staff.defaultRate,
        blockedReason: null,
      },
      db,
    )!;

    repo.recordTaskEvent(
      { taskId, actorId: actor.id, actorName: actor.name, action: 'assigned', detail: staff.name },
      db,
    );
    return updated;
  });
}

export function start(taskId: string, actor: { id: string; name: string }, db: Db = defaultDb()): Task {
  const task = mustFind(taskId, db);
  move(task, 'in_progress');
  const updated = repo.updateTask(taskId, { status: 'in_progress', startedAt: nowISO() }, db)!;
  repo.recordTaskEvent({ taskId, actorId: actor.id, actorName: actor.name, action: 'started' }, db);
  return updated;
}

/** Ticks or un-ticks one checklist item. */
export function toggleItem(
  taskId: string,
  itemId: string,
  done: boolean,
  actor: { id: string; name: string },
  db: Db = defaultDb(),
): Task {
  const task = mustFind(taskId, db);
  const checklist = task.checklist.map((item) =>
    item.id === itemId ? { ...item, done, doneAt: done ? nowISO() : null } : item,
  );

  // Ticking the first item implicitly starts the job.
  const shouldStart = done && task.status === 'assigned';
  const updated = repo.updateTask(
    taskId,
    {
      checklist,
      ...(shouldStart ? { status: 'in_progress' as TaskStatus, startedAt: nowISO() } : {}),
    },
    db,
  )!;

  repo.recordTaskEvent(
    {
      taskId,
      actorId: actor.id,
      actorName: actor.name,
      action: done ? 'item_checked' : 'item_unchecked',
      detail: task.checklist.find((i) => i.id === itemId)?.label ?? itemId,
    },
    db,
  );
  return updated;
}

/**
 * Marks the job finished. **Refuses while a required item is outstanding** —
 * that check is the entire point of a checklist.
 */
export function complete(
  taskId: string,
  actor: { id: string; name: string },
  opts: { notes?: string | null; photos?: { url: string; caption: string | null }[] } = {},
  db: Db = defaultDb(),
): Task {
  const task = mustFind(taskId, db);
  move(task, 'done');

  const outstanding = task.checklist.filter((item) => item.required && !item.done);
  if (outstanding.length > 0) {
    throw unprocessable(
      `${outstanding.length} required ${outstanding.length === 1 ? 'item is' : 'items are'} still outstanding.`,
      { outstanding: outstanding.map((i) => i.label) },
    );
  }

  const updated = repo.updateTask(
    taskId,
    {
      status: 'done',
      completedAt: nowISO(),
      notes: opts.notes ?? task.notes,
      photos: opts.photos ?? task.photos,
    },
    db,
  )!;

  repo.recordTaskEvent({ taskId, actorId: actor.id, actorName: actor.name, action: 'completed' }, db);
  return updated;
}

/** A manager signing off the work. */
export function verify(taskId: string, actor: { id: string; name: string }, db: Db = defaultDb()): Task {
  const task = mustFind(taskId, db);
  move(task, 'verified');
  const updated = repo.updateTask(
    taskId,
    { status: 'verified', verifiedAt: nowISO(), verifiedBy: actor.id },
    db,
  )!;
  repo.recordTaskEvent({ taskId, actorId: actor.id, actorName: actor.name, action: 'verified' }, db);
  return updated;
}

/** Something stopped the work — a broken boiler, no key, a guest still there. */
export function block(
  taskId: string,
  reason: string,
  actor: { id: string; name: string },
  db: Db = defaultDb(),
): Task {
  const task = mustFind(taskId, db);
  move(task, 'blocked');
  const updated = repo.updateTask(taskId, { status: 'blocked', blockedReason: reason }, db)!;
  repo.recordTaskEvent(
    { taskId, actorId: actor.id, actorName: actor.name, action: 'blocked', detail: reason },
    db,
  );
  return updated;
}

export function cancel(taskId: string, actor: { id: string; name: string }, db: Db = defaultDb()): Task {
  const task = mustFind(taskId, db);
  move(task, 'cancelled');
  const updated = repo.updateTask(taskId, { status: 'cancelled' }, db)!;
  repo.recordTaskEvent({ taskId, actorId: actor.id, actorName: actor.name, action: 'cancelled' }, db);
  return updated;
}

// ---------------------------------------------------------------------------
// Ad-hoc tasks
// ---------------------------------------------------------------------------

export type AdHocInput = {
  accountId: string;
  propertyId: string;
  title: string;
  kind?: TaskKind;
  dueDate: CalendarDate;
  staffId?: string | null;
  priority?: Task['priority'];
  durationMin?: number;
  windowFrom?: string | null;
  windowTo?: string | null;
  notes?: string | null;
  cost?: number;
  checklist?: { label: string; room?: string | null; required?: boolean }[];
};

export function createAdHoc(input: AdHocInput, db: Db = defaultDb()): Task {
  const property = propertyRepo.findPropertyById(input.propertyId, db);
  if (!property) throw notFound('Property');
  if (property.accountId !== input.accountId) throw forbidden('That property is on another account.');

  const staff = input.staffId ? repo.findStaff(input.staffId, db) : undefined;

  return repo.createTask(
    {
      accountId: input.accountId,
      propertyId: input.propertyId,
      bookingId: null,
      templateId: null,
      staffId: input.staffId ?? null,
      kind: input.kind ?? 'custom',
      title: input.title,
      status: input.staffId ? 'assigned' : 'unassigned',
      priority: input.priority ?? 'normal',
      dueDate: input.dueDate,
      windowFrom: input.windowFrom ?? null,
      windowTo: input.windowTo ?? null,
      durationMin: input.durationMin ?? 60,
      checklist: (input.checklist ?? []).map((item, i) => ({
        id: `chk_${i}`,
        label: item.label,
        room: item.room ?? null,
        required: item.required ?? true,
        done: false,
        doneAt: null,
      })),
      notes: input.notes ?? null,
      photos: [],
      cost: input.cost ?? staff?.defaultRate ?? 0,
      isSameDay: false,
      startedAt: null,
      completedAt: null,
      verifiedAt: null,
      verifiedBy: null,
      blockedReason: null,
    },
    db,
  );
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export type StaffWorkload = {
  staff: Staff;
  assigned: number;
  completed: number;
  minutes: number;
  cost: number;
};

/** Who is doing how much, so a schedule can be balanced. */
export function workload(
  accountId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db = defaultDb(),
): StaffWorkload[] {
  const staff = repo.listStaff(accountId, {}, db);

  return staff
    .map((person) => {
      const tasks = repo.listTasks({ accountId, staffId: person.id, from, to, limit: 500 }, db);
      const finished = tasks.filter((t) => t.status === 'done' || t.status === 'verified');
      return {
        staff: person,
        assigned: tasks.length,
        completed: finished.length,
        minutes: tasks.reduce((sum, t) => sum + t.durationMin, 0),
        cost: tasks.reduce((sum, t) => sum + t.cost, 0),
      };
    })
    .sort((a, b) => b.assigned - a.assigned);
}

export const listStaff = repo.listStaff;
export const createStaff = repo.createStaff;
export const updateStaff = repo.updateStaff;
export const deleteStaff = repo.deleteStaff;
export const listTemplates = repo.listTemplates;
export const createTemplate = repo.createTemplate;
export const updateTemplate = repo.updateTemplate;
export const deleteTemplate = repo.deleteTemplate;
export const findTask = repo.findTask;
export const listTasks = repo.listTasks;
export const listTaskEvents = repo.listTaskEvents;
export const updateTask = repo.updateTask;
export const totalCost = repo.totalCost;
