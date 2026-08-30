'use client';

/**
 * Housekeeping board.
 *
 * A cleaning schedule is read by day, not by list — "what has to happen on
 * Thursday" is the question, so tasks group under date headings with the
 * exceptions surfaced above them.
 *
 * Two things are highlighted because they are what actually goes wrong:
 * same-day turnovers (a guest leaves at 10, the next arrives at 4) and
 * unassigned jobs inside the next 48 hours.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { api, qs } from '@/lib/api';
import { usePartnerResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { addDays, longDate, money, plural, titleCase, todayISO } from '@/lib/format';
import { Alert, Avatar, Empty, Field, Segmented, Sheet, Spinner } from '@/components/ui';
import { Check, Clock, Plus, Sparkle, Sync, Users, Warning, X } from '@/components/icons';

type ChecklistItem = { id: string; label: string; room: string | null; required: boolean; done: boolean };

type Task = {
  id: string;
  propertyId: string;
  bookingId: string | null;
  staffId: string | null;
  kind: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string;
  windowFrom: string | null;
  windowTo: string | null;
  durationMin: number;
  checklist: ChecklistItem[];
  notes: string | null;
  cost: number;
  isSameDay: boolean;
  blockedReason: string | null;
};

type TaskWithContext = {
  task: Task;
  property: { id: string; title: string; reference: string; city: string } | null;
  staff: { id: string; name: string; color: string; phone: string | null } | null;
  booking: { id: string; reference: string; checkOut: string; guestName: string | null } | null;
  nextArrival: { id: string; reference: string; checkIn: string } | null;
};

type Staff = {
  id: string;
  name: string;
  role: string;
  phone: string | null;
  color: string;
  propertyIds: string[];
  defaultRate: number;
  active: boolean;
};

type Board = {
  from: string;
  to: string;
  tasks: TaskWithContext[];
  staff: Staff[];
  counts: Record<string, number>;
  overdue: number;
  sameDay: number;
  unassigned: number;
};

const STATUS_BADGE: Record<string, string> = {
  unassigned: 'badge badge-warn',
  assigned: 'badge badge-info',
  in_progress: 'badge badge-info',
  blocked: 'badge badge-danger',
  done: 'badge badge-ok',
  verified: 'badge badge-ok',
  cancelled: 'badge',
};

export default function HousekeepingPage() {
  const { activeAccount } = useSession();
  const [days, setDays] = useState<'7' | '14' | '30'>('14');
  const [tab, setTab] = useState<'board' | 'team'>('board');
  const [openTask, setOpenTask] = useState<string | null>(null);

  const from = todayISO();
  const to = addDays(from, Number(days) - 1);

  const { data, loading, reload } = usePartnerResource<Board>(`/partner/housekeeping${qs({ from, to })}`);

  const generate = useAction(async () => {
    await api.post(withAccount('/partner/housekeeping/generate', activeAccount?.id), { from, to: addDays(from, 60) });
    await reload();
  });

  // Tasks grouped by day — the way a schedule is actually read.
  const byDay = useMemo(() => {
    const groups = new Map<string, TaskWithContext[]>();
    for (const row of data?.tasks ?? []) {
      const list = groups.get(row.task.dueDate) ?? [];
      list.push(row);
      groups.set(row.task.dueDate, list);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [data]);

  if (loading) return <Spinner label="Loading the schedule…" />;
  if (!data) return <Alert kind="error">Could not load housekeeping.</Alert>;

  return (
    <div className="stack stack-4">
      <div className="row-between">
        <h1 className="display t-2xl">Housekeeping</h1>
        <button className="btn btn-secondary btn-sm" onClick={() => generate.run()} disabled={generate.busy}>
          <Sync size={16} /> {generate.busy ? 'Generating…' : 'Generate turnovers'}
        </button>
      </div>

      {generate.error && <Alert kind="error">{generate.error.message}</Alert>}

      <Segmented
        options={[
          { value: 'board', label: 'Schedule' },
          { value: 'team', label: 'Cleaners', badge: data.staff.filter((s) => s.active).length },
        ]}
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
      />

      {tab === 'team' ? (
        <TeamTab staff={data.staff} accountId={activeAccount?.id} onChanged={reload} />
      ) : (
        <>
          {/* --- Exceptions first --- */}
          <div className="grid-stats">
            <Stat label="Jobs" value={String(data.tasks.length)} />
            <Stat label="Unassigned" value={String(data.unassigned)} tone={data.unassigned > 0 ? 'warn' : undefined} />
            <Stat label="Same-day" value={String(data.sameDay)} tone={data.sameDay > 0 ? 'warn' : undefined} />
            <Stat label="Overdue" value={String(data.overdue)} tone={data.overdue > 0 ? 'danger' : undefined} />
          </div>

          {data.sameDay > 0 && (
            <Alert kind="warn">
              <Clock size={18} />
              <span>
                {plural(data.sameDay, 'same-day turnover')} in this window. The guest leaves and the next
                arrives on the same date — these have no slack.
              </span>
            </Alert>
          )}

          <div style={{ width: 210 }}>
            <Segmented
              options={[
                { value: '7', label: '7 days' },
                { value: '14', label: '14 days' },
                { value: '30', label: '30 days' },
              ]}
              value={days}
              onChange={(v) => setDays(v as typeof days)}
            />
          </div>

          {byDay.length === 0 ? (
            <Empty
              icon={<Sparkle size={44} />}
              title="Nothing scheduled"
              body="Generate turnovers to create a cleaning job for every upcoming departure."
              action={
                <button className="btn btn-primary" onClick={() => generate.run()}>
                  Generate turnovers
                </button>
              }
            />
          ) : (
            <div className="stack stack-6">
              {byDay.map(([date, rows]) => (
                <section key={date} className="stack stack-2">
                  <div className="row-between">
                    <h2 className="t-md semibold">
                      {date === todayISO() ? 'Today' : longDate(date)}
                    </h2>
                    <span className="t-xs muted">{plural(rows.length, 'job')}</span>
                  </div>

                  {rows.map((row) => (
                    <button
                      key={row.task.id}
                      className="card card-pad stack stack-2"
                      style={{ textAlign: 'left', width: '100%' }}
                      onClick={() => setOpenTask(row.task.id)}
                    >
                      <div className="row-between" style={{ alignItems: 'flex-start' }}>
                        <span className="stack" style={{ gap: 2, minWidth: 0 }}>
                          <span className="semibold clamp-1">{row.property?.title ?? row.task.title}</span>
                          <span className="t-xs muted">
                            {row.property?.reference}
                            {row.task.windowFrom && ` · ${row.task.windowFrom}–${row.task.windowTo ?? ''}`}
                            {` · ${row.task.durationMin} min`}
                          </span>
                        </span>
                        <span className={STATUS_BADGE[row.task.status] ?? 'badge'}>
                          {titleCase(row.task.status)}
                        </span>
                      </div>

                      <div className="row-wrap t-xs">
                        {row.task.isSameDay && <span className="badge badge-danger">Same-day turnover</span>}
                        {row.task.priority === 'urgent' && <span className="badge badge-warn">Urgent</span>}
                        {row.nextArrival && (
                          <span className="muted">Next arrival {row.nextArrival.checkIn}</span>
                        )}
                        {row.task.cost > 0 && <span className="muted">{money(row.task.cost)}</span>}
                      </div>

                      <div className="row-between">
                        {row.staff ? (
                          <span className="row t-sm" style={{ gap: 'var(--sp-2)' }}>
                            <span
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: '50%',
                                background: row.staff.color,
                                display: 'inline-block',
                              }}
                            />
                            {row.staff.name}
                          </span>
                        ) : (
                          <span className="t-sm" style={{ color: 'var(--warn-700)', fontWeight: 600 }}>
                            Needs assigning
                          </span>
                        )}
                        <span className="t-xs muted">
                          {row.task.checklist.filter((i) => i.done).length}/{row.task.checklist.length} done
                        </span>
                      </div>
                    </button>
                  ))}
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {openTask && (
        <TaskSheet
          taskId={openTask}
          staff={data.staff}
          accountId={activeAccount?.id}
          onClose={() => setOpenTask(null)}
          onChanged={reload}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function TaskSheet({
  taskId,
  staff,
  accountId,
  onClose,
  onChanged,
}: {
  taskId: string;
  staff: Staff[];
  accountId: string | undefined;
  onClose(): void;
  onChanged(): Promise<void>;
}) {
  const { data, loading, reload } = usePartnerResource<TaskWithContext & { events: { id: string; at: string; action: string; actorName: string | null; detail: string | null }[] }>(
    `/partner/tasks/${taskId}`,
  );
  const [blockReason, setBlockReason] = useState('');
  const [showBlock, setShowBlock] = useState(false);

  const act = useAction(async (path: string, body?: unknown) => {
    await api.post(withAccount(path, accountId), body);
    await reload();
    await onChanged();
  });

  const task = data?.task;
  const outstanding = task?.checklist.filter((i) => i.required && !i.done).length ?? 0;

  return (
    <Sheet
      open
      onClose={onClose}
      title={data?.property?.title ?? 'Task'}
      footer={
        task && ['assigned', 'in_progress'].includes(task.status) ? (
          <>
            <button className="btn btn-ghost" onClick={() => setShowBlock(true)}>
              Blocked
            </button>
            <button
              className="btn btn-primary grow"
              onClick={() => act.run(`/partner/tasks/${taskId}/complete`)}
              disabled={act.busy || outstanding > 0}
              title={outstanding > 0 ? `${outstanding} required items outstanding` : undefined}
            >
              {outstanding > 0 ? `${outstanding} left` : 'Mark complete'}
            </button>
          </>
        ) : task?.status === 'done' ? (
          <button className="btn btn-primary btn-block" onClick={() => act.run(`/partner/tasks/${taskId}/verify`)} disabled={act.busy}>
            <Check size={18} /> Verify work
          </button>
        ) : undefined
      }
    >
      {loading || !task ? (
        <Spinner />
      ) : (
        <div className="stack stack-4">
          {act.error && <Alert kind="error">{act.error.message}</Alert>}

          {task.blockedReason && (
            <Alert kind="error">
              <Warning size={18} />
              <span>Blocked — {task.blockedReason}</span>
            </Alert>
          )}

          {task.isSameDay && data?.nextArrival && (
            <Alert kind="warn">
              <Clock size={18} />
              <span>
                Same-day turnover. The next guest arrives on {data.nextArrival.checkIn} — this must be
                finished by {task.windowTo ?? 'check-in'}.
              </span>
            </Alert>
          )}

          <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
            <Meta label="Due" value={longDate(task.dueDate)} />
            <Meta label="Window" value={task.windowFrom ? `${task.windowFrom}–${task.windowTo ?? ''}` : 'Any time'} />
            <Meta label="Duration" value={`${task.durationMin} min`} />
            <Meta label="Cost" value={task.cost > 0 ? money(task.cost) : '—'} />
          </div>

          {data?.booking && (
            <div className="panel t-sm">
              <span className="muted">Departing: </span>
              <Link href={`/host/reservations/${data.booking.id}`} style={{ color: 'var(--blue-700)', fontWeight: 600 }}>
                {data.booking.reference}
              </Link>
              {data.booking.guestName && <span className="muted"> · {data.booking.guestName}</span>}
            </div>
          )}

          {/* --- Assignment --- */}
          <Field label="Assigned to">
            <select
              className="select"
              value={task.staffId ?? ''}
              onChange={(e) => act.run(`/partner/tasks/${taskId}/assign`, { staffId: e.target.value || null })}
              disabled={act.busy}
            >
              <option value="">Unassigned</option>
              {staff
                .filter((s) => s.active)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {titleCase(s.role)}
                  </option>
                ))}
            </select>
          </Field>

          {data?.staff?.phone && (
            <a href={`tel:${data.staff.phone}`} className="btn btn-secondary btn-block">
              Call {data.staff.name}
            </a>
          )}

          {/* --- Checklist --- */}
          <div className="stack stack-2">
            <div className="row-between">
              <span className="uppercase muted">Checklist</span>
              <span className="t-xs muted">
                {task.checklist.filter((i) => i.done).length}/{task.checklist.length}
              </span>
            </div>

            {task.checklist.map((item) => (
              <label key={item.id} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={item.done}
                  disabled={act.busy || ['done', 'verified', 'cancelled'].includes(task.status)}
                  onChange={(e) =>
                    act.run(`/partner/tasks/${taskId}/items/${item.id}`, { done: e.target.checked })
                  }
                />
                <span className="t-sm" style={{ textDecoration: item.done ? 'line-through' : undefined, opacity: item.done ? 0.6 : 1 }}>
                  {item.label}
                  {item.room && <span className="muted"> · {item.room}</span>}
                  {item.required && !item.done && <span style={{ color: 'var(--danger-700)' }}> *</span>}
                </span>
              </label>
            ))}
          </div>

          {task.status === 'assigned' && (
            <button className="btn btn-secondary btn-block" onClick={() => act.run(`/partner/tasks/${taskId}/start`)} disabled={act.busy}>
              Start work
            </button>
          )}

          {/* --- History --- */}
          {data?.events && data.events.length > 0 && (
            <div className="stack stack-1">
              <span className="uppercase muted">History</span>
              {data.events.slice(0, 8).map((e) => (
                <div key={e.id} className="row-between t-xs">
                  <span className="dim">
                    {e.action.replace(/_/g, ' ')}
                    {e.detail && ` — ${e.detail}`}
                  </span>
                  <span className="muted">{e.actorName ?? 'system'}</span>
                </div>
              ))}
            </div>
          )}

          {showBlock && (
            <div className="stack stack-2">
              <Field label="What is blocking this?">
                <input className="input" value={blockReason} onChange={(e) => setBlockReason(e.target.value)} autoFocus />
              </Field>
              <div className="row">
                <button className="btn btn-ghost" onClick={() => setShowBlock(false)}>
                  Cancel
                </button>
                <button
                  className="btn btn-danger grow"
                  disabled={!blockReason.trim() || act.busy}
                  onClick={() => {
                    act.run(`/partner/tasks/${taskId}/block`, { reason: blockReason });
                    setShowBlock(false);
                  }}
                >
                  Mark blocked
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------

function TeamTab({
  staff,
  accountId,
  onChanged,
}: {
  staff: Staff[];
  accountId: string | undefined;
  onChanged(): Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', role: 'cleaner', phone: '', email: '', defaultRate: '' });

  const add = useAction(async () => {
    await api.post(withAccount('/partner/staff', accountId), {
      ...form,
      defaultRate: form.defaultRate ? Math.round(Number(form.defaultRate) * 100) : 0,
    });
    setOpen(false);
    setForm({ name: '', role: 'cleaner', phone: '', email: '', defaultRate: '' });
    await onChanged();
  });

  const remove = useAction(async (id: string) => {
    await api.delete(withAccount(`/partner/staff/${id}`, accountId));
    await onChanged();
  });

  return (
    <div className="stack stack-3">
      <div className="row-between">
        <h2 className="t-lg semibold">Cleaners &amp; contractors</h2>
        <button className="btn btn-primary btn-sm" onClick={() => setOpen(true)}>
          <Plus size={16} /> Add
        </button>
      </div>

      {add.error && <Alert kind="error">{add.error.message}</Alert>}

      {staff.length === 0 ? (
        <Empty icon={<Users size={40} />} title="No cleaners yet" body="Add someone before assigning work." />
      ) : (
        <div className="stack stack-2">
          {staff.map((person) => (
            <div key={person.id} className="card card-pad row" style={{ opacity: person.active ? 1 : 0.55 }}>
              <span
                style={{ width: 12, height: 40, borderRadius: 6, background: person.color, flexShrink: 0 }}
                aria-hidden
              />
              <Avatar name={person.name} size={40} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="semibold clamp-1">{person.name}</div>
                <div className="t-xs muted">
                  {titleCase(person.role)}
                  {person.phone && ` · ${person.phone}`}
                  {person.defaultRate > 0 && ` · ${money(person.defaultRate)}/job`}
                </div>
                <div className="t-xs muted">
                  {person.propertyIds.length === 0
                    ? 'All properties'
                    : `${plural(person.propertyIds.length, 'property', 'properties')}`}
                </div>
              </div>
              {person.active && (
                <button className="icon-btn" onClick={() => remove.run(person.id)} aria-label={`Deactivate ${person.name}`}>
                  <X size={18} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Add a cleaner"
        footer={
          <button className="btn btn-primary btn-block" onClick={() => add.run()} disabled={add.busy || !form.name.trim()}>
            Add to team
          </button>
        }
      >
        <div className="stack stack-4">
          <Field label="Name">
            <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Role">
            <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="cleaner">Cleaner</option>
              <option value="maintenance">Maintenance</option>
              <option value="inspector">Inspector</option>
              <option value="manager">Manager</option>
            </select>
          </Field>
          <Field label="Phone" hint="Tapped to call straight from a job.">
            <input className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Rate per job" hint="Applied automatically when they are assigned.">
            <input className="input" inputMode="decimal" value={form.defaultRate} onChange={(e) => setForm({ ...form, defaultRate: e.target.value })} placeholder="95" />
          </Field>
        </div>
      </Sheet>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'warn' | 'danger' }) {
  return (
    <div
      className="stat"
      style={
        tone
          ? { borderColor: tone === 'danger' ? 'var(--danger-500)' : 'var(--warn-500)' }
          : undefined
      }
    >
      <div className="stat-label">{label}</div>
      <div
        className="stat-value"
        style={tone ? { color: tone === 'danger' ? 'var(--danger-700)' : 'var(--warn-700)' } : undefined}
      >
        {value}
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="uppercase muted">{label}</div>
      <div className="semibold t-sm">{value}</div>
    </div>
  );
}
