/**
 * Housekeeping tests.
 *
 * The three properties worth pinning down are the ones that make the module
 * safe to run unattended: generation is idempotent, the checklist genuinely
 * gates completion, and a job cannot skip a state.
 */

import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase, type TestContext } from '@vrbo/db/testing';
import { bookings as bookingRepo, housekeeping as repo } from '@vrbo/db/repositories';
import { addDays, today } from '@vrbo/shared/dates';
import { isAppError } from '@vrbo/shared/errors';
import '../bootstrap.ts';
import { buildQuote } from '../pricing/quote.ts';
import { createBooking } from '../booking/service.ts';
import {
  assign,
  block,
  board,
  canTransition,
  cancel,
  complete,
  createAdHoc,
  generateTurnovers,
  myJobs,
  start,
  toggleItem,
  verify,
  workload,
} from './service.ts';

let ctx: TestContext;
let accountId: string;
let propertyId: string;

/** A real user id — `tasks.verified_by` is a foreign key into users. */
let actor: { id: string; name: string };
const guests = { adults: 2, children: 0, infants: 0, pets: 0 };

before(() => {
  ctx = createTestDatabase();
  // An instant-book listing, so a reservation is confirmed the moment it exists.
  propertyId = ctx.property('destin_condo');
  accountId = ctx.db.get<{ account_id: string }>('SELECT account_id FROM properties WHERE id = ?', [
    propertyId,
  ])!.account_id;
  actor = { id: ctx.user('host_desert'), name: 'Test Manager' };
});
after(() => ctx.close());

/** A window the property's own rules actually accept — see booking tests. */
function findWindow(offset: number, nights: number) {
  let want = nights;
  for (let i = 0; i < 200; i++) {
    const checkIn = addDays(today(), offset + i);
    const quote = buildQuote({ propertyId, checkIn, checkOut: addDays(checkIn, want), guests }, {}, ctx.db);
    if (quote.errors.length === 0) return { checkIn, checkOut: addDays(checkIn, want) };
    const min = quote.errors.find((e) => e.code === 'min_nights');
    if (min) want = Math.max(want, Number((min.meta as { required?: number })?.required ?? want));
  }
  throw new Error('No bookable window.');
}

/** A confirmed reservation, which is what a turnover is generated from. */
function confirmedBooking(offset: number) {
  const { checkIn, checkOut } = findWindow(offset, 3);
  const { booking } = createBooking(
    { propertyId, travelerId: ctx.user('trav_jordan'), checkIn, checkOut, guests },
    ctx.db,
  );
  return bookingRepo.findBookingById(booking.id, ctx.db)!;
}

// --- Generation ------------------------------------------------------------

test('generateTurnovers creates one job per departure', () => {
  const booking = confirmedBooking(30);
  const result = generateTurnovers(accountId, { from: today(), to: addDays(today(), 365) }, ctx.db);

  assert.ok(result.created > 0, 'expected at least one turnover');
  const task = repo.findTurnoverForBooking(booking.id, ctx.db);
  assert.ok(task, 'the confirmed booking got a turnover');
  assert.equal(task.kind, 'turnover');
  assert.equal(task.dueDate, booking.checkOut, 'the job is due on the checkout day');
  assert.ok(task.checklist.length > 0, 'a checklist was applied');
});

test('generateTurnovers is idempotent', () => {
  const first = generateTurnovers(accountId, { from: today(), to: addDays(today(), 365) }, ctx.db);
  const before = ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tasks')!.n;

  const second = generateTurnovers(accountId, { from: today(), to: addDays(today(), 365) }, ctx.db);
  const after = ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM tasks')!.n;

  assert.equal(second.created, 0, 'a second run creates nothing');
  assert.ok(second.skipped >= first.created);
  assert.equal(after, before, 'the task count is unchanged');
});

test('a same-day turnover is flagged and prioritised', () => {
  // Book back-to-back: the second stay starts the day the first ends.
  const { checkIn, checkOut } = findWindow(120, 3);
  const first = createBooking(
    { propertyId, travelerId: ctx.user('trav_jordan'), checkIn, checkOut, guests },
    ctx.db,
  );

  createBooking(
    {
      propertyId,
      travelerId: ctx.user('trav_sam'),
      checkIn: checkOut,
      checkOut: addDays(checkOut, 3),
      guests,
    },
    ctx.db,
  );

  generateTurnovers(accountId, { from: today(), to: addDays(today(), 365) }, ctx.db);

  const task = repo.findTurnoverForBooking(first.booking.id, ctx.db)!;
  assert.equal(task.isSameDay, true, 'the next arrival lands on the checkout day');
  assert.equal(task.priority, 'urgent');
});

// --- Working a task --------------------------------------------------------

test('the checklist gates completion', () => {
  const task = createAdHoc(
    {
      accountId,
      propertyId,
      title: 'Deep clean',
      kind: 'deep_clean',
      dueDate: addDays(today(), 5),
      checklist: [{ label: 'Strip the beds' }, { label: 'Restock coffee' }],
    },
    ctx.db,
  );

  start(task.id, actor, ctx.db);

  assert.throws(
    () => complete(task.id, actor, {}, ctx.db),
    (err: unknown) => isAppError(err) && err.status === 422,
    'completing with required items outstanding is refused',
  );

  for (const item of task.checklist) toggleItem(task.id, item.id, true, actor, ctx.db);

  const done = complete(task.id, actor, { notes: 'All good.' }, ctx.db);
  assert.equal(done.status, 'done');
  assert.ok(done.completedAt);

  const signed = verify(done.id, actor, ctx.db);
  assert.equal(signed.status, 'verified');
});

test('an optional item does not block completion', () => {
  const task = createAdHoc(
    {
      accountId,
      propertyId,
      title: 'Linen swap',
      dueDate: addDays(today(), 6),
      checklist: [{ label: 'Beds', required: true }, { label: 'Window ledges', required: false }],
    },
    ctx.db,
  );

  start(task.id, actor, ctx.db);
  const beds = task.checklist.find((i) => i.required)!;
  toggleItem(task.id, beds.id, true, actor, ctx.db);

  const done = complete(task.id, actor, {}, ctx.db);
  assert.equal(done.status, 'done');
});

test('ticking the first item starts an assigned job', () => {
  const staff = repo.createStaff(
    { accountId, name: 'Ada Cleaner', role: 'cleaner', propertyIds: [propertyId], defaultRate: 8000 },
    ctx.db,
  );
  const task = createAdHoc(
    {
      accountId,
      propertyId,
      title: 'Mid-stay tidy',
      dueDate: addDays(today(), 7),
      checklist: [{ label: 'Towels' }],
    },
    ctx.db,
  );

  const assigned = assign(task.id, staff.id, actor, ctx.db);
  assert.equal(assigned.status, 'assigned');
  assert.equal(assigned.cost, 8000, 'the cost defaults to the assignee rate');

  const ticked = toggleItem(task.id, task.checklist[0].id, true, actor, ctx.db);
  assert.equal(ticked.status, 'in_progress');
  assert.ok(ticked.startedAt);
});

test('a cleaner cannot be assigned to a property they do not cover', () => {
  const other = repo.createStaff(
    { accountId, name: 'Ben Elsewhere', role: 'cleaner', propertyIds: ['prp_nonexistent'] },
    ctx.db,
  );
  const task = createAdHoc(
    { accountId, propertyId, title: 'Restock', dueDate: addDays(today(), 8), checklist: [] },
    ctx.db,
  );

  assert.throws(
    () => assign(task.id, other.id, actor, ctx.db),
    (err: unknown) => isAppError(err) && err.status === 400,
  );
});

test('a cleaner with no property list covers everything', () => {
  const floater = repo.createStaff({ accountId, name: 'Cara Floater', role: 'cleaner', propertyIds: [] }, ctx.db);
  const task = createAdHoc(
    { accountId, propertyId, title: 'Gate check', dueDate: addDays(today(), 9), checklist: [] },
    ctx.db,
  );

  assert.equal(assign(task.id, floater.id, actor, ctx.db).status, 'assigned');
});

// --- The state machine -----------------------------------------------------

test('illegal transitions are refused', () => {
  assert.equal(canTransition('unassigned', 'assigned'), true);
  assert.equal(canTransition('unassigned', 'done'), false, 'a job cannot finish before it starts');
  assert.equal(canTransition('verified', 'in_progress'), false, 'signed-off work is final');
  assert.equal(canTransition('done', 'verified'), true);
  assert.equal(canTransition('blocked', 'in_progress'), true);

  const task = createAdHoc(
    { accountId, propertyId, title: 'Bins', dueDate: addDays(today(), 10), checklist: [] },
    ctx.db,
  );

  assert.throws(
    () => verify(task.id, actor, ctx.db),
    (err: unknown) => isAppError(err) && err.status === 422,
    'an unassigned job cannot be verified',
  );
});

test('blocking records the reason and unblocking clears it', () => {
  const staff = repo.createStaff({ accountId, name: 'Dee Blocker', role: 'cleaner', propertyIds: [] }, ctx.db);
  const task = createAdHoc(
    { accountId, propertyId, title: 'Boiler check', dueDate: addDays(today(), 11), checklist: [] },
    ctx.db,
  );

  assign(task.id, staff.id, actor, ctx.db);
  const blocked = block(task.id, 'No key in the lockbox', actor, ctx.db);
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.blockedReason, 'No key in the lockbox');

  const reassigned = assign(task.id, staff.id, actor, ctx.db);
  assert.equal(reassigned.status, 'assigned');
  assert.equal(reassigned.blockedReason, null, 'reassignment clears the block');
});

test('cancelling leaves an audit trail', () => {
  const task = createAdHoc(
    { accountId, propertyId, title: 'Dropped job', dueDate: addDays(today(), 12), checklist: [] },
    ctx.db,
  );

  assert.equal(cancel(task.id, actor, ctx.db).status, 'cancelled');

  const events = repo.listTaskEvents(task.id, ctx.db);
  assert.ok(events.some((e) => e.action === 'cancelled'));
});

// --- Reading the board -----------------------------------------------------

test('the board scopes to the account and reports exceptions', () => {
  const view = board(accountId, { from: today(), to: addDays(today(), 365) }, ctx.db);

  assert.ok(view.tasks.length > 0);
  assert.ok(view.staff.length > 0);
  assert.equal(
    view.tasks.every((row) => row.task.accountId === accountId),
    true,
    'no other account leaks in',
  );
  assert.equal(
    view.unassigned,
    view.tasks.filter((row) => row.task.status === 'unassigned').length,
  );
  assert.ok(view.tasks[0].property, 'each row carries its property');
});

test('my-jobs returns only that cleaner’s work, soonest first', () => {
  const staff = repo.createStaff({ accountId, name: 'Eve Solo', role: 'cleaner', propertyIds: [] }, ctx.db);

  for (const offset of [8, 2, 12]) {
    const task = createAdHoc(
      { accountId, propertyId, title: `Job +${offset}`, dueDate: addDays(today(), offset), checklist: [] },
      ctx.db,
    );
    assign(task.id, staff.id, actor, ctx.db);
  }

  const jobs = myJobs(staff.id, { from: today() }, ctx.db);
  assert.equal(jobs.length, 3);
  assert.equal(
    jobs.every((row) => row.task.staffId === staff.id),
    true,
  );

  const dates = jobs.map((row) => row.task.dueDate);
  assert.deepEqual([...dates].sort(), dates, 'sorted by due date');
});

test('workload totals cost per cleaner', () => {
  const staff = repo.createStaff(
    { accountId, name: 'Fay Costed', role: 'cleaner', propertyIds: [], defaultRate: 5000 },
    ctx.db,
  );

  for (let i = 0; i < 3; i++) {
    const task = createAdHoc(
      { accountId, propertyId, title: `Costed ${i}`, dueDate: addDays(today(), 200 + i), checklist: [] },
      ctx.db,
    );
    assign(task.id, staff.id, actor, ctx.db);
  }

  const rows = workload(accountId, today(), addDays(today(), 365), ctx.db);
  const mine = rows.find((r) => r.staff.id === staff.id)!;

  assert.equal(mine.assigned, 3);
  assert.equal(mine.cost, 15000, '3 × the default rate');
});
