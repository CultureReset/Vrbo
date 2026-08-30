# 10 — Housekeeping

The bridge between reservations and the people who actually clean.

Its entire job is turning *"a guest departs on the 14th"* into *"someone is
booked to clean on the 14th, before the 2pm arrival, and here is photographic
proof they did"*. Everything below follows from that sentence.

---

## The two ideas that do the work

### 1. Turnovers are generated, not typed in

Nobody enters a cleaning job by hand for a booking that already exists.
`generateTurnovers(accountId, { from, to })` walks upcoming departures and
creates the missing job for each one.

It is **idempotent**, and not by convention — by schema:

```sql
CREATE UNIQUE INDEX idx_tasks_booking_turnover
  ON tasks(booking_id, kind)
  WHERE booking_id IS NOT NULL AND kind = 'turnover';
```

A partial unique index means "at most one turnover per booking" is enforced by
the database, not by a `SELECT` that races. The application still pre-checks,
but only to avoid a wasted insert — correctness lives in the index. That is
what makes it safe to run as a nightly job (`0 3 * * *`), safe to expose as a
button, and safe to hammer.

```
$ curl -X POST /api/partner/housekeeping/generate
{ "created": 23, "skipped": 0,  "tasks": [...] }   # first run
{ "created": 0,  "skipped": 23, "tasks": [] }      # every run after
```

### 2. The deadline is the next arrival, not the checkout

A turnover due "on the 14th" is not one job — it is two very different jobs:

| | |
|---|---|
| Nobody arrives until the 17th | Clean any time in three days. Routine. |
| The next guest arrives **on the 14th** | Six hours, hard stop, and a guest standing in the driveway if it slips. |

So `createTurnoverFor` looks up the next arrival and, when it lands on the
checkout day, sets `is_same_day = 1` and `priority = 'urgent'`. The board
surfaces those first, and the phone view shows the arrival time in the job
header. Same-day turnovers are where housekeeping actually goes wrong; the
data model knows about them rather than leaving a coordinator to spot them.

---

## The task lifecycle

```
                    ┌──────────────┐
                    │  unassigned  │◀────────────┐
                    └──────┬───────┘             │
                           │ assign              │ (reopen)
                    ┌──────▼───────┐             │
             ┌─────▶│   assigned   │             │
             │      └──────┬───────┘             │
   (unblock) │             │ start / tick an     │
             │             │ item                │
             │      ┌──────▼───────┐             │
             ├──────│ in_progress  │             │
             │      └──────┬───────┘             │
      ┌──────┴─────┐       │ complete            │
      │  blocked   │       │ ⚠ refused while a   │
      └────────────┘       │   required item is  │
                           │   outstanding       │
                    ┌──────▼───────┐             │
                    │     done     │             │
                    └──────┬───────┘             │
                           │ verify              │
                    ┌──────▼───────┐      ┌──────┴─────┐
                    │   verified   │      │ cancelled  │
                    └──────────────┘      └────────────┘
                       (terminal)
```

`canTransition(from, to)` is the single source of truth; every service function
calls `move()` before writing. An illegal transition is a `422`, never a silent
no-op — a board that quietly refuses a tap is worse than one that says why.

**The checklist genuinely gates completion.** `complete()` throws if any item
with `required: true` is unticked, and names them:

```json
{
  "error": {
    "code": "unprocessable",
    "message": "2 required items are still outstanding.",
    "meta": { "outstanding": ["Strip and remake all beds", "Restock coffee"] }
  }
}
```

That check *is* the point of a checklist. Without it a checklist is decoration.

---

## Tables

### `staff`

Cleaners, maintenance, inspectors, managers. `user_id` is **nullable** on
purpose: most cleaners never log in. They exist as a schedulable resource with
a name, a phone number and a colour, and a coordinator assigns work to them.
If one later gets a login, linking the two is a single column update — the
board does not change.

| column | notes |
|---|---|
| `role` | `cleaner` / `maintenance` / `inspector` / `manager` |
| `property_ids` | CSV. **Empty means every property** — a floater. |
| `default_rate` | Minor units. Becomes the task's cost on assignment unless one was set. |
| `color` | Drives the avatar and the calendar chip. |
| `active` | Deactivated, never deleted — history must survive a departure. |

`deleteStaff` sets `active = 0`. A cleaner who left last year is still the
person who cleaned that property in March, and the audit trail has to keep
saying so.

### `task_templates`

The checklist a turnover starts from. Resolution is specific-beats-general:

```sql
ORDER BY property_id IS NULL   -- a property template sorts before the account one
```

So an account-wide "Standard turnover" applies everywhere, and a single
property can override it without touching the others. That is the whole
modularity story for checklists — no code, one row.

When no template matches, `defaultChecklist(bedrooms, bathrooms)` builds one
from the property itself: a bed-strip line per bedroom, a bathroom line per
bathroom, plus the fixed kitchen/floors/bins/photo items.

### `tasks`

| column | notes |
|---|---|
| `booking_id` | Null for ad-hoc work. Non-null + `kind='turnover'` is the unique pair. |
| `checklist` | JSON `ChecklistItem[]` — snapshotted, not a live template reference. |
| `photos` | JSON. Proof-of-clean, attached at completion. |
| `is_same_day` | Computed at generation from the next arrival. |
| `cost` | Minor units. Defaults to the assignee's rate. |
| `started_at` / `completed_at` / `verified_at` | Timestamps, not just a status. |
| `blocked_reason` | Free text. Cleared on reassignment. |

The checklist is **copied** onto the task, not referenced. Editing a template
must not rewrite the history of jobs already done against the old one.

### `task_events`

Append-only audit: who assigned, who started, which item was ticked and when,
who signed off. `recordTaskEvent` never throws — a failure to write history
must not roll back the work it was describing.

---

## API

All under `/api/partner`, all scoped by the caller's account **and** their
property scope. A coordinator assigned to two of an account's twelve listings
sees jobs for those two.

| method | path | purpose |
|---|---|---|
| `GET` | `/housekeeping` | The board: tasks + staff + exception counts |
| `GET` | `/housekeeping/my-jobs` | One cleaner's list — the phone view |
| `GET` | `/housekeeping/workload` | Jobs, minutes and cost per person |
| `POST` | `/housekeeping/generate` | Create missing turnovers (idempotent) |
| `GET POST PATCH DELETE` | `/tasks[/:id]` | Ad-hoc jobs |
| `POST` | `/tasks/:id/assign` | `{ staffId }` — `null` unassigns |
| `POST` | `/tasks/:id/start` | |
| `POST` | `/tasks/:id/items/:itemId` | `{ done }` — ticks one line |
| `POST` | `/tasks/:id/complete` | `{ notes, photos }` |
| `POST` | `/tasks/:id/verify` | Manager sign-off |
| `POST` | `/tasks/:id/block` | `{ reason }` |
| `POST` | `/tasks/:id/cancel` | |
| `GET POST PATCH DELETE` | `/staff[/:id]` | |
| `GET POST PATCH DELETE` | `/task-templates[/:id]` | |

`GET /housekeeping/my-jobs` defaults to the staff record linked to the caller,
so a cleaner with a login opens one URL and sees their own fortnight. It
returns `assigned`, `in_progress` and `blocked` only — finished work is not
a to-do list.

---

## The board (`/host/housekeeping`)

Read by day, not as a list: *"what has to happen on Thursday"* is the actual
question, so tasks group under date headings.

Three numbers sit above the schedule because they are the three ways it fails:

* **Unassigned** — a job with nobody on it
* **Same-day** — the turnovers with no slack
* **Overdue** — a due date that has passed with the job unfinished

Tapping a job opens a sheet with the checklist, the assignee picker, the
booking it came from, the next arrival, and the block / complete / verify
actions. The **Cleaners** tab is full CRUD over `staff`, including which
properties each person covers.

---

## Extending it

Everything commercial about housekeeping is data, not code:

| To change | Do this | No deploy needed |
|---|---|---|
| The checklist for one property | Add a `task_templates` row with that `property_id` | ✅ |
| The checklist everywhere | Edit the account-wide template | ✅ |
| Who can clean what | Edit `staff.property_ids` | ✅ |
| What a clean costs | `staff.default_rate`, or per-task `cost` | ✅ |
| When turnovers are generated | The `generate-turnovers` job schedule | ✅ |
| A new kind of job | Add to the `kind` CHECK + a template | migration |

The one thing that is code is the state machine, and deliberately so — the
rule that a job cannot be verified before it is done is not a customer setting.

---

## Tests

`packages/core/src/housekeeping/service.test.ts` — 14 tests, covering the
properties that make the module safe to run unattended:

* generation creates one job per departure, due on the checkout day
* running generation twice changes nothing (`created: 0`, task count unchanged)
* a back-to-back booking produces `isSameDay: true` and `priority: 'urgent'`
* completion is refused while a required item is outstanding, and allowed once
  they are ticked; an *optional* item never blocks
* ticking the first item on an assigned job starts it
* a cleaner cannot be assigned to a property they do not cover — and a cleaner
  with an empty property list covers everything
* every illegal transition is refused
* blocking records the reason; reassignment clears it
* the board never leaks another account's jobs
* `my-jobs` returns only that cleaner's work, soonest first
* workload totals cost per person
