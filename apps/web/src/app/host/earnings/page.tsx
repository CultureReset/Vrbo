'use client';

/**
 * Earnings.
 *
 * Answers the three questions a host actually has: what have I been paid, what
 * is coming next, and which bookings make it up. The next-payout figure is the
 * live preview from the payout engine, not a stored estimate.
 */

import { api } from '@/lib/api';
import { usePartnerResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { money, moneyCompact, plural, statusBadgeClass, statusLabel } from '@/lib/format';
import { Alert, Empty, Spinner } from '@/components/ui';
import { Check, Wallet } from '@/components/icons';

type Earnings = {
  overview: {
    paidToDate: number;
    scheduled: number;
    onHold: number;
    nextPayout: { net: number; bookings: number; periodStart: string; periodEnd: string } | null;
    recent: { id: string; reference: string; status: string; netAmount: number; grossAmount: number; commissionAmount: number; currency: string; scheduledFor: string; paidAt: string | null }[];
  };
  preview: {
    bookings: { id: string; reference: string; checkIn: string; nights: number }[];
    lines: { kind: string; label: string; amount: number }[];
    gross: number;
    commission: number;
    net: number;
  };
  byMonth: { month: string; gross: number; net: number; bookings: number }[];
};

export default function EarningsPage() {
  const { activeAccount } = useSession();
  const { data, loading, reload } = usePartnerResource<Earnings>('/partner/earnings');

  const run = useAction(async () => {
    await api.post(withAccount('/partner/payouts/run', activeAccount?.id));
    await reload();
  });

  if (loading) return <Spinner label="Loading earnings…" />;
  if (!data) return <Alert kind="error">Could not load earnings.</Alert>;

  const { overview, preview, byMonth } = data;
  const maxMonth = Math.max(...byMonth.map((m) => m.net), 1);

  return (
    <div className="stack stack-6">
      <h1 className="display t-2xl">Earnings</h1>

      {run.error && <Alert kind="error">{run.error.message}</Alert>}

      <div className="grid-stats">
        <Stat label="Paid to date" value={moneyCompact(overview.paidToDate)} />
        <Stat label="Scheduled" value={moneyCompact(overview.scheduled)} />
        <Stat label="On hold" value={moneyCompact(overview.onHold)} />
        <Stat label="Next payout" value={overview.nextPayout ? moneyCompact(overview.nextPayout.net) : '—'} />
      </div>

      {/* --- Next payout --- */}
      <section className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Next payout</h2>

        {preview.bookings.length === 0 ? (
          <p className="t-sm muted">
            Nothing is ready yet. Earnings are released the day after each guest checks in.
          </p>
        ) : (
          <>
            <div className="stack stack-1">
              <div className="price-line">
                <span className="label">Accommodation &amp; fees</span>
                <span className="tabular">{money(preview.gross)}</span>
              </div>
              <div className="price-line">
                <span className="label">Marketplace commission</span>
                <span className="tabular price-line-discount">−{money(preview.commission)}</span>
              </div>
              <div className="price-total">
                <span>You receive</span>
                <span className="tabular">{money(preview.net)}</span>
              </div>
            </div>

            <p className="t-sm muted">
              Covering {plural(preview.bookings.length, 'reservation')}.
            </p>

            <button className="btn btn-primary" onClick={() => run.run()} disabled={run.busy}>
              <Wallet size={18} /> {run.busy ? 'Processing…' : 'Release this payout now'}
            </button>
          </>
        )}
      </section>

      {/* --- Chart --- */}
      {byMonth.length > 1 && (
        <section className="card card-pad stack stack-3">
          <h2 className="t-lg semibold">Net earnings by month</h2>
          <div className="bars">
            {byMonth.slice(-12).map((m) => (
              <div key={m.month} className="bar-col" title={`${m.month}: ${money(m.net)}`}>
                <div className="bar" style={{ height: `${Math.max(3, (m.net / maxMonth) * 100)}%` }} />
                <span className="bar-label">{m.month.slice(5)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* --- Payout history --- */}
      <section className="stack stack-3">
        <h2 className="t-lg semibold">Payout history</h2>

        {overview.recent.length === 0 ? (
          <Empty icon={<Wallet size={40} />} title="No payouts yet" />
        ) : (
          <div className="card table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Scheduled</th>
                  <th className="hide-mobile">Gross</th>
                  <th className="hide-mobile">Commission</th>
                  <th>Net</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {overview.recent.map((payout) => (
                  <tr key={payout.id}>
                    <td className="tabular semibold">{payout.reference}</td>
                    <td className="t-sm">{payout.scheduledFor}</td>
                    <td className="tabular hide-mobile">{money(payout.grossAmount, payout.currency)}</td>
                    <td className="tabular hide-mobile">−{money(payout.commissionAmount, payout.currency)}</td>
                    <td className="tabular semibold">{money(payout.netAmount, payout.currency)}</td>
                    <td>
                      <span className={statusBadgeClass(payout.status)}>{statusLabel(payout.status)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Alert kind="info">
        <Check size={18} />
        <span>
          Taxes collected from guests are remitted to the jurisdiction and never appear in your payout. The
          marketplace service fee is charged to the guest, not deducted from you.
        </span>
      </Alert>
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
