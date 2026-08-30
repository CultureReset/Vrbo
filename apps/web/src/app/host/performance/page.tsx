'use client';

/**
 * Performance.
 *
 * RevPAN (revenue per available night) is the headline rather than raw
 * revenue, because it is the only figure that compares a studio to a six-bed
 * house, or a busy month to a quiet one, without misleading.
 */

import Link from 'next/link';
import { usePartnerResource } from '@/lib/hooks';
import { money, moneyCompact, plural } from '@/lib/format';
import { Alert, Empty, Spinner } from '@/components/ui';
import { Chart } from '@/components/icons';

type Dashboard = {
  dashboard: {
    window: { from: string; to: string };
    totals: { revenue: number; hostPayout: number; bookings: number; nightsBooked: number; occupancyPct: number; averageNightly: number };
    byProperty: {
      propertyId: string;
      title: string;
      reference: string;
      nightsAvailable: number;
      nightsBooked: number;
      nightsBlocked: number;
      occupancyPct: number;
      revenue: number;
      bookings: number;
      averageNightly: number;
      revPAN: number;
      ratingAvg: number | null;
      ratingCount: number;
    }[];
  };
  pacing: {
    thisYear: { revenue: number; bookings: number; nights: number };
    lastYear: { revenue: number; bookings: number; nights: number };
    revenueChangePct: number | null;
  };
};

export default function PerformancePage() {
  const { data, loading } = usePartnerResource<Dashboard>('/partner/dashboard');

  if (loading) return <Spinner label="Crunching numbers…" />;
  if (!data) return <Alert kind="error">Could not load performance data.</Alert>;

  const { dashboard, pacing } = data;
  const props = dashboard.byProperty;

  if (props.length === 0) {
    return <Empty icon={<Chart size={44} />} title="No data yet" body="Performance appears once you have bookings." />;
  }

  const bestRevPAN = Math.max(...props.map((p) => p.revPAN), 1);

  return (
    <div className="stack stack-6">
      <div>
        <h1 className="display t-2xl">Performance</h1>
        <p className="t-sm muted">
          {dashboard.window.from} to {dashboard.window.to}
        </p>
      </div>

      <div className="grid-stats">
        <Stat label="Revenue" value={moneyCompact(dashboard.totals.revenue)} />
        <Stat label="Your payout" value={moneyCompact(dashboard.totals.hostPayout)} />
        <Stat label="Nights sold" value={String(dashboard.totals.nightsBooked)} />
        <Stat label="Occupancy" value={`${dashboard.totals.occupancyPct}%`} />
      </div>

      {/* --- Year on year --- */}
      <section className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Pace against last year</h2>
        <div className="grid grid-2" style={{ gap: 'var(--sp-4)' }}>
          <div>
            <div className="uppercase muted">This period</div>
            <div className="t-xl strong tabular">{money(pacing.thisYear.revenue)}</div>
            <div className="t-sm muted">
              {plural(pacing.thisYear.bookings, 'booking')} · {plural(pacing.thisYear.nights, 'night')}
            </div>
          </div>
          <div>
            <div className="uppercase muted">Same period last year</div>
            <div className="t-xl strong tabular">{money(pacing.lastYear.revenue)}</div>
            <div className="t-sm muted">
              {plural(pacing.lastYear.bookings, 'booking')} · {plural(pacing.lastYear.nights, 'night')}
            </div>
          </div>
        </div>
        {pacing.revenueChangePct !== null && (
          <Alert kind={pacing.revenueChangePct >= 0 ? 'ok' : 'warn'}>
            <span>
              Revenue is {pacing.revenueChangePct >= 0 ? 'up' : 'down'}{' '}
              <strong>{Math.abs(pacing.revenueChangePct)}%</strong> year on year.
            </span>
          </Alert>
        )}
      </section>

      {/* --- RevPAN comparison --- */}
      <section className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Revenue per available night</h2>
        <p className="t-sm muted">
          Revenue divided by the nights each listing was actually sellable. Nights you blocked for yourself
          are excluded, so time off does not look like failure to sell.
        </p>

        <div className="stack stack-3">
          {props.map((p) => (
            <div key={p.propertyId} className="stack stack-1">
              <div className="row-between t-sm">
                <Link href={`/host/listings/${p.propertyId}`} className="semibold clamp-1" style={{ color: 'var(--blue-700)' }}>
                  {p.title}
                </Link>
                <span className="tabular semibold">{money(p.revPAN)}</span>
              </div>
              <div className="progress">
                <div className="progress-fill" style={{ width: `${(p.revPAN / bestRevPAN) * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* --- Detail table --- */}
      <section className="stack stack-3">
        <h2 className="t-lg semibold">By listing</h2>
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Listing</th>
                <th>Sellable</th>
                <th>Sold</th>
                <th>Blocked</th>
                <th>Occupancy</th>
                <th>Avg night</th>
                <th>RevPAN</th>
                <th>Revenue</th>
                <th className="hide-mobile">Rating</th>
              </tr>
            </thead>
            <tbody>
              {props.map((p) => (
                <tr key={p.propertyId}>
                  <td>
                    <Link href={`/host/listings/${p.propertyId}`} className="semibold" style={{ color: 'var(--blue-700)' }}>
                      {p.title}
                    </Link>
                    <div className="t-xs muted">{p.reference}</div>
                  </td>
                  <td className="tabular">{p.nightsAvailable}</td>
                  <td className="tabular">{p.nightsBooked}</td>
                  <td className="tabular">{p.nightsBlocked}</td>
                  <td className="tabular">{p.occupancyPct}%</td>
                  <td className="tabular">{money(p.averageNightly)}</td>
                  <td className="tabular semibold">{money(p.revPAN)}</td>
                  <td className="tabular">{moneyCompact(p.revenue)}</td>
                  <td className="hide-mobile">
                    {p.ratingAvg ? `${p.ratingAvg.toFixed(1)} (${p.ratingCount})` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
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
