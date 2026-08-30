/** Staff, task templates, tasks and their activity log. */

import type {
  CalendarDate,
  Staff,
  Task,
  TaskEvent,
  TaskStatus,
  TaskTemplate,
} from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId } from '@vrbo/shared/ids';
import {
  buildInsert,
  buildUpdate,
  db as defaultDb,
  decode,
  decodeAll,
  placeholders,
  type Db,
} from '../client.ts';
import { staffCodec, taskCodec, taskEventCodec, taskTemplateCodec } from '../codecs.ts';

// --- Staff -----------------------------------------------------------------

export function listStaff(
  accountId: string,
  opts: { activeOnly?: boolean } = {},
  db: Db = defaultDb(),
): Staff[] {
  const where = ['account_id = ?'];
  if (opts.activeOnly !== false) where.push('active = 1');
  return decodeAll<Staff>(
    db.all(`SELECT * FROM staff WHERE ${where.join(' AND ')} ORDER BY name`, [accountId]),
    staffCodec,
  );
}

export function findStaff(id: string, db: Db = defaultDb()): Staff | undefined {
  return decode<Staff>(db.get('SELECT * FROM staff WHERE id = ?', [id]), staffCodec);
}

export type NewStaff = {
  accountId: string;
  name: string;
  role?: Staff['role'];
  email?: string | null;
  phone?: string | null;
  propertyIds?: string[];
  defaultRate?: number;
  color?: string;
  notes?: string | null;
};

export function createStaff(input: NewStaff, db: Db = defaultDb()): Staff {
  const ts = nowISO();
  const row = {
    id: newId('staff'),
    accountId: input.accountId,
    userId: null,
    name: input.name,
    email: input.email ?? null,
    phone: input.phone ?? null,
    role: input.role ?? 'cleaner',
    propertyIds: input.propertyIds ?? [],
    defaultRate: input.defaultRate ?? 0,
    color: input.color ?? '#2f6fa8',
    active: true,
    notes: input.notes ?? null,
    createdAt: ts,
    updatedAt: ts,
  };
  const { sql, params } = buildInsert('staff', row, staffCodec);
  db.run(sql, params);
  return findStaff(row.id, db)!;
}

export function updateStaff(id: string, patch: Partial<Staff>, db: Db = defaultDb()): Staff | undefined {
  const built = buildUpdate('staff', id, { ...patch, updatedAt: nowISO() }, staffCodec);
  if (built) db.run(built.sql, built.params);
  return findStaff(id, db);
}

export function deleteStaff(id: string, db: Db = defaultDb()): void {
  // Deactivate rather than delete: tasks reference them historically.
  db.run('UPDATE staff SET active = 0, updated_at = ? WHERE id = ?', [nowISO(), id]);
}

/** Whether this person may be assigned work at this property. */
export function staffCoversProperty(staff: Staff, propertyId: string): boolean {
  return staff.propertyIds.length === 0 || staff.propertyIds.includes(propertyId);
}

// --- Templates -------------------------------------------------------------

export function listTemplates(accountId: string, db: Db = defaultDb()): TaskTemplate[] {
  return decodeAll<TaskTemplate>(
    db.all('SELECT * FROM task_templates WHERE account_id = ? ORDER BY name', [accountId]),
    taskTemplateCodec,
  );
}

export function findTemplate(id: string, db: Db = defaultDb()): TaskTemplate | undefined {
  return decode<TaskTemplate>(
    db.get('SELECT * FROM task_templates WHERE id = ?', [id]),
    taskTemplateCodec,
  );
}

/**
 * The template to use for a property: the most specific active one wins, so a
 * property-specific template overrides the account-wide default.
 */
export function templateFor(
  accountId: string,
  propertyId: string,
  kind: TaskTemplate['kind'],
  db: Db = defaultDb(),
): TaskTemplate | undefined {
  return decode<TaskTemplate>(
    db.get(
      `SELECT * FROM task_templates
        WHERE account_id = ? AND kind = ? AND active = 1
          AND (property_id = ? OR property_id IS NULL)
        ORDER BY property_id IS NULL
        LIMIT 1`,
      [accountId, kind, propertyId],
    ),
    taskTemplateCodec,
  );
}

export function createTemplate(
  input: Omit<TaskTemplate, 'id' | 'createdAt' | 'updatedAt'>,
  db: Db = defaultDb(),
): TaskTemplate {
  const ts = nowISO();
  const row = { id: newId('template'), ...input, createdAt: ts, updatedAt: ts };
  const { sql, params } = buildInsert('task_templates', row, taskTemplateCodec);
  db.run(sql, params);
  return findTemplate(row.id, db)!;
}

export function updateTemplate(id: string, patch: Partial<TaskTemplate>, db: Db = defaultDb()): void {
  const built = buildUpdate('task_templates', id, { ...patch, updatedAt: nowISO() }, taskTemplateCodec);
  if (built) db.run(built.sql, built.params);
}

export function deleteTemplate(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM task_templates WHERE id = ?', [id]);
}

// --- Tasks -----------------------------------------------------------------

export function findTask(id: string, db: Db = defaultDb()): Task | undefined {
  return decode<Task>(db.get('SELECT * FROM tasks WHERE id = ?', [id]), taskCodec);
}

export function findTurnoverForBooking(bookingId: string, db: Db = defaultDb()): Task | undefined {
  return decode<Task>(
    db.get("SELECT * FROM tasks WHERE booking_id = ? AND kind = 'turnover'", [bookingId]),
    taskCodec,
  );
}

export type TaskQuery = {
  accountId?: string;
  propertyId?: string;
  propertyIds?: string[];
  staffId?: string;
  statuses?: TaskStatus[];
  kinds?: Task['kind'][];
  from?: CalendarDate;
  to?: CalendarDate;
  unassignedOnly?: boolean;
  limit?: number;
  offset?: number;
};

function buildWhere(q: TaskQuery): { clause: string; params: (string | number)[] } {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (q.accountId) {
    where.push('account_id = ?');
    params.push(q.accountId);
  }
  if (q.propertyId) {
    where.push('property_id = ?');
    params.push(q.propertyId);
  }
  if (q.propertyIds && q.propertyIds.length > 0) {
    where.push(`property_id IN (${placeholders(q.propertyIds.length)})`);
    params.push(...q.propertyIds);
  }
  if (q.staffId) {
    where.push('staff_id = ?');
    params.push(q.staffId);
  }
  if (q.unassignedOnly) where.push('staff_id IS NULL');
  if (q.statuses && q.statuses.length > 0) {
    where.push(`status IN (${placeholders(q.statuses.length)})`);
    params.push(...q.statuses);
  }
  if (q.kinds && q.kinds.length > 0) {
    where.push(`kind IN (${placeholders(q.kinds.length)})`);
    params.push(...q.kinds);
  }
  if (q.from) {
    where.push('due_date >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('due_date <= ?');
    params.push(q.to);
  }

  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export function listTasks(q: TaskQuery = {}, db: Db = defaultDb()): Task[] {
  const { clause, params } = buildWhere(q);
  return decodeAll<Task>(
    db.all(
      `SELECT * FROM tasks ${clause}
        ORDER BY due_date, CASE priority
          WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
          window_from
        LIMIT ? OFFSET ?`,
      [...params, q.limit ?? 200, q.offset ?? 0],
    ),
    taskCodec,
  );
}

export function countTasks(q: TaskQuery = {}, db: Db = defaultDb()): number {
  const { clause, params } = buildWhere(q);
  return db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM tasks ${clause}`, params)?.n ?? 0;
}

export function countTasksByStatus(
  q: TaskQuery = {},
  db: Db = defaultDb(),
): Record<string, number> {
  const { clause, params } = buildWhere(q);
  const rows = db.all<{ status: string; n: number }>(
    `SELECT status, COUNT(*) AS n FROM tasks ${clause} GROUP BY status`,
    params,
  );
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export type NewTask = Omit<Task, 'id' | 'createdAt' | 'updatedAt'>;

export function createTask(input: NewTask, db: Db = defaultDb()): Task {
  const ts = nowISO();
  const row = { id: newId('task'), ...input, createdAt: ts, updatedAt: ts };
  const { sql, params } = buildInsert('tasks', row, taskCodec);
  db.run(sql, params);
  return findTask(row.id, db)!;
}

export function updateTask(id: string, patch: Partial<Task>, db: Db = defaultDb()): Task | undefined {
  const built = buildUpdate('tasks', id, { ...patch, updatedAt: nowISO() }, taskCodec);
  if (built) db.run(built.sql, built.params);
  return findTask(id, db);
}

export function deleteTask(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM tasks WHERE id = ?', [id]);
}

/** Cost of the scheduled work in a window — what a manager budgets against. */
export function totalCost(q: TaskQuery = {}, db: Db = defaultDb()): number {
  const { clause, params } = buildWhere(q);
  return db.get<{ n: number | null }>(`SELECT SUM(cost) AS n FROM tasks ${clause}`, params)?.n ?? 0;
}

// --- Events ----------------------------------------------------------------

export function recordTaskEvent(
  input: { taskId: string; actorId?: string | null; actorName?: string | null; action: string; detail?: string | null },
  db: Db = defaultDb(),
): void {
  try {
    const { sql, params } = buildInsert(
      'task_events',
      {
        id: newId('taskEvent'),
        taskId: input.taskId,
        at: nowISO(),
        actorId: input.actorId ?? null,
        actorName: input.actorName ?? null,
        action: input.action,
        detail: input.detail ?? null,
      },
      taskEventCodec,
    );
    db.run(sql, params);
  } catch {
    // Activity logging must never roll back the operation it records.
  }
}

export function listTaskEvents(taskId: string, db: Db = defaultDb()): TaskEvent[] {
  return decodeAll<TaskEvent>(
    db.all('SELECT * FROM task_events WHERE task_id = ? ORDER BY at DESC', [taskId]),
    taskEventCodec,
  );
}
