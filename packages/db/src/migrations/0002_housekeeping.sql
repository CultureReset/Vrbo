-- ============================================================================
-- 0002_housekeeping — cleaners, tasks and checklists
--
-- The operational half of a PMS. A reservation departing is a cleaning job;
-- this is what turns one into the other, assigns it to someone, and proves it
-- was finished before the next guest arrives.
-- ============================================================================

-- Someone who does the work. Deliberately NOT a platform user: most cleaners
-- never sign in, they get a job list by phone. `user_id` is optional and links
-- them to an account member when they do have a login.
CREATE TABLE staff (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id      TEXT REFERENCES users(id),
  name         TEXT NOT NULL,
  email        TEXT,
  phone        TEXT,
  role         TEXT NOT NULL DEFAULT 'cleaner'
                 CHECK (role IN ('cleaner','maintenance','inspector','manager')),
  -- CSV of property ids. Empty means available for every property.
  property_ids TEXT NOT NULL DEFAULT '',
  -- Minor units per completed job, used to cost a schedule.
  default_rate INTEGER NOT NULL DEFAULT 0,
  color        TEXT NOT NULL DEFAULT '#2f6fa8',
  active       INTEGER NOT NULL DEFAULT 1,
  notes        TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX idx_staff_account ON staff(account_id, active);

-- A reusable checklist template, e.g. "Standard turnover", "Deep clean".
CREATE TABLE task_templates (
  id           TEXT PRIMARY KEY,
  account_id   TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- NULL means the template applies to every property on the account.
  property_id  TEXT REFERENCES properties(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'turnover'
                 CHECK (kind IN ('turnover','deep_clean','inspection','maintenance','restock','custom')),
  -- JSON array of { id, label, room, required }.
  items        TEXT NOT NULL DEFAULT '[]',
  -- Planned duration, so a scheduler can spot an impossible same-day turnover.
  duration_min INTEGER NOT NULL DEFAULT 120,
  active       INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX idx_task_templates_account ON task_templates(account_id, active);

-- The job itself.
CREATE TABLE tasks (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  property_id   TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  -- The departing reservation that created this job, when there is one.
  booking_id    TEXT REFERENCES bookings(id) ON DELETE SET NULL,
  template_id   TEXT REFERENCES task_templates(id),
  staff_id      TEXT REFERENCES staff(id),

  kind          TEXT NOT NULL DEFAULT 'turnover'
                  CHECK (kind IN ('turnover','deep_clean','inspection','maintenance','restock','custom')),
  title         TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'unassigned'
                  CHECK (status IN ('unassigned','assigned','in_progress','blocked','done','verified','cancelled')),
  priority      TEXT NOT NULL DEFAULT 'normal'
                  CHECK (priority IN ('low','normal','high','urgent')),

  -- The civil date the work must happen on.
  due_date      TEXT NOT NULL,
  -- Optional window within that day, e.g. between checkout and the next arrival.
  window_from   TEXT,
  window_to     TEXT,
  duration_min  INTEGER NOT NULL DEFAULT 120,

  -- JSON array of { id, label, room, required, done, doneAt }.
  checklist     TEXT NOT NULL DEFAULT '[]',
  notes         TEXT,
  -- JSON array of { url, caption } — proof of completion.
  photos        TEXT NOT NULL DEFAULT '[]',

  -- Costing. `cost` is what this job is billed at.
  cost          INTEGER NOT NULL DEFAULT 0,
  -- True when the turnover is same-day: checkout and check-in on one date.
  is_same_day   INTEGER NOT NULL DEFAULT 0,

  started_at    TEXT,
  completed_at  TEXT,
  verified_at   TEXT,
  verified_by   TEXT REFERENCES users(id),
  blocked_reason TEXT,

  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_tasks_account_due ON tasks(account_id, due_date, status);
CREATE INDEX idx_tasks_property_due ON tasks(property_id, due_date);
CREATE INDEX idx_tasks_staff_due ON tasks(staff_id, due_date, status);
-- One auto-generated turnover per departing booking. A partial index so
-- manually created tasks against the same booking are still allowed.
CREATE UNIQUE INDEX idx_tasks_booking_turnover
  ON tasks(booking_id, kind) WHERE booking_id IS NOT NULL AND kind = 'turnover';

-- Append-only activity on a task, so a dispute has a record.
CREATE TABLE task_events (
  id        TEXT PRIMARY KEY,
  task_id   TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  at        TEXT NOT NULL,
  actor_id  TEXT,
  actor_name TEXT,
  action    TEXT NOT NULL,
  detail    TEXT
);
CREATE INDEX idx_task_events_task ON task_events(task_id, at);
