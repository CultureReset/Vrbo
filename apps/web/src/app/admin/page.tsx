'use client';

/**
 * Marketplace operator console.
 *
 * The part that makes this genuinely useful is the modules tab: it shows which
 * implementation is serving each extension point and lets an operator retune
 * the commercial configuration live — service fee, commission, deposit policy,
 * discount strategy — and immediately see the effect on new quotes.
 */

import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useResource, useAction } from '@/lib/hooks';
import { useSession } from '@/components/session';
import { money, moneyCompact, statusBadgeClass, statusLabel, timeAgo, titleCase } from '@/lib/format';
import { Alert, Empty, Field, Segmented, Spinner } from '@/components/ui';
import { Chart, Shield, Sync, Warning } from '@/components/icons';

type Stats = {
  users: number;
  accounts: number;
  publishedListings: number;
  bookings: { total: number; pending: number; confirmed: number; cancelled: number };
  grossBookingValue: number;
  commissionEarned: number;
  averageNightly: number;
  topDestinations: { city: string; region: string; listings: number }[];
};

type ModulesResponse = {
  modules: { name: string; implementation: string }[];
  config: Record<string, string | number>;
};

type AccountRow = {
  account: { id: string; displayName: string; type: string; status: string; commissionPct: number; onboardingStatus: string };
  listings: number;
  members: number;
  bookings: number;
  revenue: { count: number; grossRevenue: number; netPayout: number };
};

type AuditRow = { id: string; at: string; action: string; entityType: string; entityId: string; actorRole: string };

type JobRow = { name: string; description: string; schedule: string };

export default function AdminPage() {
  const { user, loading } = useSession();
  const [tab, setTab] = useState<'overview' | 'accounts' | 'modules' | 'jobs' | 'audit'>('overview');

  if (loading) return <Spinner />;

  if (!user?.roles.includes('admin')) {
    return (
      <div className="container">
        <Empty
          icon={<Shield size={44} />}
          title="Admins only"
          body="This console is restricted to marketplace operators."
          action={
            <Link href="/" className="btn btn-primary">
              Back to the site
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="container stack stack-4">
      <h1 className="display t-2xl">Marketplace console</h1>

      <Segmented
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'accounts', label: 'Accounts' },
          { value: 'modules', label: 'Modules' },
          { value: 'jobs', label: 'Jobs' },
          { value: 'audit', label: 'Audit' },
        ]}
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
      />

      {tab === 'overview' && <Overview />}
      {tab === 'accounts' && <Accounts />}
      {tab === 'modules' && <Modules />}
      {tab === 'jobs' && <Jobs />}
      {tab === 'audit' && <AuditLog />}
    </div>
  );
}

function Overview() {
  const { data, loading } = useResource<Stats>('/admin/stats');
  if (loading) return <Spinner />;
  if (!data) return <Alert kind="error">Could not load stats.</Alert>;

  return (
    <div className="stack stack-6">
      <div className="grid-stats">
        <Stat label="Gross booking value" value={moneyCompact(data.grossBookingValue)} />
        <Stat label="Commission earned" value={moneyCompact(data.commissionEarned)} />
        <Stat label="Published listings" value={String(data.publishedListings)} />
        <Stat label="Avg nightly" value={money(data.averageNightly)} />
      </div>

      <div className="grid-stats">
        <Stat label="Users" value={String(data.users)} />
        <Stat label="Partner accounts" value={String(data.accounts)} />
        <Stat label="Bookings" value={String(data.bookings.total)} />
        <Stat label="Pending requests" value={String(data.bookings.pending)} />
      </div>

      <section className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Top destinations</h2>
        {data.topDestinations.map((d) => (
          <div key={`${d.city}-${d.region}`} className="row-between t-sm">
            <span>
              {d.city}, <span className="muted">{d.region}</span>
            </span>
            <span className="tabular semibold">{d.listings}</span>
          </div>
        ))}
      </section>
    </div>
  );
}

function Accounts() {
  const { data, loading } = useResource<AccountRow[]>('/admin/accounts');
  if (loading) return <Spinner />;
  if (!data) return <Alert kind="error">Could not load accounts.</Alert>;

  return (
    <div className="card table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Account</th>
            <th>Type</th>
            <th>Listings</th>
            <th>Team</th>
            <th>Bookings</th>
            <th>Revenue</th>
            <th>Commission</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.account.id}>
              <td className="semibold">{row.account.displayName}</td>
              <td className="t-sm">{titleCase(row.account.type)}</td>
              <td className="tabular">{row.listings}</td>
              <td className="tabular">{row.members}</td>
              <td className="tabular">{row.bookings}</td>
              <td className="tabular">{moneyCompact(row.revenue.grossRevenue)}</td>
              <td className="tabular">{row.account.commissionPct}%</td>
              <td>
                <span className={statusBadgeClass(row.account.status)}>{statusLabel(row.account.status)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Modules() {
  const { data, loading, reload } = useResource<ModulesResponse>('/admin/modules');
  const [draft, setDraft] = useState<Record<string, string>>({});

  const save = useAction(async () => {
    await api.patch('/admin/config', draft);
    setDraft({});
    await reload();
  });

  if (loading) return <Spinner />;
  if (!data) return <Alert kind="error">Could not load module registry.</Alert>;

  const numericKeys = [
    ['serviceFeePct', 'Guest service fee (%)'],
    ['defaultCommissionPct', 'Default host commission (%)'],
    ['depositThresholdDays', 'Split payment beyond (days out)'],
    ['depositPct', 'Deposit share (%)'],
    ['balanceDueDaysBeforeCheckIn', 'Balance due (days before arrival)'],
    ['pendingRequestTtlHours', 'Request expiry (hours)'],
    ['payoutReleaseDaysAfterCheckIn', 'Payout release (days after check-in)'],
  ] as const;

  return (
    <div className="stack stack-6">
      <section className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Active modules</h2>
        <p className="t-sm muted">
          Each extension point is served by one registered implementation. Swapping one is a single
          <code style={{ padding: '0 4px' }}>registerModule()</code> call in the core package.
        </p>
        {data.modules.map((m) => (
          <div key={m.name} className="row-between panel">
            <span className="semibold t-sm">{m.name}</span>
            <span className="t-sm muted tabular">{m.implementation}</span>
          </div>
        ))}
      </section>

      <section className="card card-pad stack stack-4">
        <h2 className="t-lg semibold">Commercial configuration</h2>
        <Alert kind="warn">
          <Warning size={18} />
          <span>
            Changes take effect immediately for new quotes and reset when the API restarts. Existing bookings
            keep their frozen quote.
          </span>
        </Alert>

        <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
          {numericKeys.map(([key, label]) => (
            <Field key={key} label={label}>
              <input
                className="input"
                type="number"
                step="0.5"
                value={draft[key] ?? String(data.config[key] ?? '')}
                onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
              />
            </Field>
          ))}

          <Field label="Discount strategy" hint="Whether multiple discounts stack or only the best applies.">
            <select
              className="select"
              value={draft.discountStrategy ?? String(data.config.discountStrategy)}
              onChange={(e) => setDraft({ ...draft, discountStrategy: e.target.value })}
            >
              <option value="best_single">Best single discount</option>
              <option value="stacked">Stack all applicable</option>
            </select>
          </Field>
        </div>

        <button className="btn btn-primary" onClick={() => save.run()} disabled={save.busy || Object.keys(draft).length === 0}>
          {save.busy ? 'Applying…' : 'Apply configuration'}
        </button>
        {save.error && <Alert kind="error">{save.error.message}</Alert>}
      </section>
    </div>
  );
}

function Jobs() {
  const { data, loading } = useResource<JobRow[]>('/admin/jobs');
  const [result, setResult] = useState<string | null>(null);

  const run = useAction(async (name: string) => {
    const res = await api.post<{ job: string; ran: number }>(`/admin/jobs/${name}/run`);
    setResult(`${res.job}: ${res.ran} affected`);
  });

  const runAll = useAction(async () => {
    const res = await api.post<{ job: string; ran: number }[]>('/admin/jobs/daily');
    setResult(res.map((r) => `${r.job}: ${r.ran}`).join(' · '));
  });

  if (loading) return <Spinner />;

  return (
    <div className="stack stack-4">
      <div className="row-between">
        <h2 className="t-lg semibold">Scheduled jobs</h2>
        <button className="btn btn-primary btn-sm" onClick={() => runAll.run()} disabled={runAll.busy}>
          <Sync size={16} /> Run daily batch
        </button>
      </div>

      {result && <Alert kind="ok">{result}</Alert>}

      <div className="stack stack-2">
        {(data ?? []).map((job) => (
          <div key={job.name} className="card card-pad row-between">
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="semibold t-sm">{job.name}</div>
              <div className="t-xs muted">{job.description}</div>
              <div className="t-xs muted tabular">{job.schedule}</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => run.run(job.name)} disabled={run.busy}>
              Run
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function AuditLog() {
  const { data, loading } = useResource<AuditRow[]>('/admin/audit?limit=100');
  if (loading) return <Spinner />;

  if (!data || data.length === 0) {
    return <Empty icon={<Chart size={40} />} title="No audit events yet" />;
  }

  return (
    <div className="card table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Action</th>
            <th>Entity</th>
            <th>Actor</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.id}>
              <td className="t-sm muted">{timeAgo(row.at)}</td>
              <td className="t-sm semibold">{row.action}</td>
              <td className="t-xs muted tabular">
                {row.entityType}/{row.entityId.slice(0, 12)}…
              </td>
              <td className="t-sm">{row.actorRole}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}
