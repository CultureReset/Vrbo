'use client';

/**
 * Host dashboard — "today".
 *
 * Ordered by urgency, not by information architecture: requests awaiting a
 * decision come first (they expire), then arrivals, then the numbers. A host
 * checking this on a phone between other jobs should be able to act on
 * everything that needs them without scrolling.
 */

import Link from 'next/link';
import { usePartnerResource } from '@/lib/hooks';
import { api } from '@/lib/api';
import { useSession, withAccount } from '@/components/session';
import { dateRange, money, moneyCompact, plural, statusBadgeClass, statusLabel, timeAgo } from '@/lib/format';
import { Alert, Empty, Spinner } from '@/components/ui';
import { Calendar, Check, Chat, Clock, Sparkle, Suitcase, Warning, X } from '@/components/icons';
import { useState } from 'react';

type Dashboard = {
  dashboard: {
    totals: { revenue: number; hostPayout: number; bookings: number; nightsBooked: number; occupancyPct: number; averageNightly: number };
    byProperty: { propertyId: string; title: string; reference: string; occupancyPct: number; revenue: number; bookings: number; ratingAvg: number | null; revPAN: number }[];
    byMonth: { month: string; gross: number; net: number; bookings: number }[];
    arrivingSoon: number;
    pendingRequests: number;
    unreadMessages: number;
  };
  pacing: {
    thisYear: { revenue: number; bookings: number; nights: number };
    lastYear: { revenue: number; bookings: number; nights: number };
    revenueChangePct: number | null;
  };
  arrivals: {
    booking: { id: string; reference: string; checkIn: string; checkOut: string; nights: number; status: string; guests: { adults: number; children: number; infants: number; pets: number } };
    property: { id: string; title: string } | null;
    guest: { firstName: string; lastName: string } | null;
  }[];
  requests: {
    booking: { id: string; reference: string; checkIn: string; checkOut: string; nights: number; total: number; currency: string; guestMessage: string | null; createdAt: string; expiresAt: string | null };
    property: { id: string; title: string } | null;
  }[];
  onboarding: { percent: number; canPublish: boolean; nextStep: string | null; steps: { step: string; label: string; complete: boolean }[] };
};

export default function HostDashboard() {
  const { activeAccount } = useSession();
  const { data, loading, reload } = usePartnerResource<Dashboard>('/partner/dashboard');
  const [busyId, setBusyId] = useState<string | null>(null);

  if (loading) return <Spinner label="Loading dashboard…" />;
  if (!data) return <Alert kind="error">Could not load your dashboard.</Alert>;

  const { dashboard, pacing, arrivals, requests, onboarding } = data;

  async function decide(bookingId: string, action: 'confirm' | 'decline') {
    setBusyId(bookingId);
    try {
      await api.post(withAccount(`/partner/reservations/${bookingId}/${action}`, activeAccount?.id));
      await reload();
    } finally {
      setBusyId(null);
    }
  }

  const maxMonth = Math.max(...dashboard.byMonth.map((m) => m.gross), 1);

  return (
    <div className="stack stack-6">
      <div className="row-between">
        <div>
          <h1 className="display t-2xl">{activeAccount?.displayName}</h1>
          <p className="t-sm muted">Here&apos;s what needs you today.</p>
        </div>
        <Link href="/host/calendar" className="btn btn-secondary btn-sm hide-mobile">
          <Calendar size={16} /> Open calendar
        </Link>
      </div>

      {/* --- Onboarding nudge, only while incomplete ------------------- */}
      {onboarding.percent < 100 && (
        <div className="card card-pad stack stack-3" style={{ borderColor: 'var(--blue-100)', background: 'var(--blue-050)' }}>
          <div className="row-between">
            <span className="semibold row" style={{ gap: 'var(--sp-2)' }}>
              <Sparkle size={18} /> Finish setting up your listing
            </span>
            <span className="t-sm semibold tabular">{onboarding.percent}%</span>
          </div>
          <div className="progress">
            <div className="progress-fill" style={{ width: `${onboarding.percent}%` }} />
          </div>
          <Link href="/host/onboarding" className="btn btn-primary btn-sm" style={{ width: 'fit-content' }}>
            Continue setup
          </Link>
        </div>
      )}

      {/* --- Booking requests: time-sensitive, so they lead ------------ */}
      {requests.length > 0 && (
        <section className="stack stack-3">
          <h2 className="t-lg semibold row" style={{ gap: 'var(--sp-2)' }}>
            <Clock size={18} />
            {plural(requests.length, 'request')} awaiting your decision
          </h2>

          {requests.map(({ booking, property }) => (
            <div key={booking.id} className="card card-pad stack stack-3">
              <div className="row-between" style={{ alignItems: 'flex-start' }}>
                <div className="stack stack-1">
                  <span className="semibold">{property?.title ?? 'Listing'}</span>
                  <span className="t-sm dim">
                    {dateRange(booking.checkIn, booking.checkOut)} · {plural(booking.nights, 'night')} ·{' '}
                    {money(booking.total, booking.currency)}
                  </span>
                  <span className="t-xs muted">
                    {booking.reference} · requested {timeAgo(booking.createdAt)}
                  </span>
                </div>
                <span className="badge badge-warn">Pending</span>
              </div>

              {booking.guestMessage && (
                <p className="panel t-sm dim" style={{ fontStyle: 'italic' }}>
                  “{booking.guestMessage}”
                </p>
              )}

              <div className="row" style={{ gap: 'var(--sp-2)' }}>
                <button
                  className="btn btn-primary grow"
                  onClick={() => decide(booking.id, 'confirm')}
                  disabled={busyId === booking.id}
                >
                  <Check size={16} /> Accept
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => decide(booking.id, 'decline')}
                  disabled={busyId === booking.id}
                >
                  <X size={16} /> Decline
                </button>
                <Link href={`/host/reservations/${booking.id}`} className="btn btn-ghost btn-sm">
                  Details
                </Link>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* --- Headline numbers ----------------------------------------- */}
      <section className="grid-stats">
        <Stat label="Revenue (12 mo)" value={moneyCompact(dashboard.totals.revenue)} delta={pacing.revenueChangePct} />
        <Stat label="Occupancy" value={`${dashboard.totals.occupancyPct}%`} />
        <Stat label="Bookings" value={String(dashboard.totals.bookings)} />
        <Stat label="Avg nightly" value={money(dashboard.totals.averageNightly)} />
      </section>

      {/* --- Arrivals -------------------------------------------------- */}
      <section className="stack stack-3">
        <div className="row-between">
          <h2 className="t-lg semibold">Arriving in the next 7 days</h2>
          <Link href="/host/reservations" className="t-sm semibold" style={{ color: 'var(--blue-700)' }}>
            All reservations
          </Link>
        </div>

        {arrivals.length === 0 ? (
          <Empty icon={<Suitcase size={40} />} title="No arrivals this week" />
        ) : (
          <div className="stack stack-2">
            {arrivals.map(({ booking, property, guest }) => (
              <Link key={booking.id} href={`/host/reservations/${booking.id}`} className="card card-pad row-between">
                <div className="stack stack-1" style={{ minWidth: 0 }}>
                  <span className="semibold clamp-1">
                    {guest ? `${guest.firstName} ${guest.lastName}` : 'Guest'}
                  </span>
                  <span className="t-sm muted clamp-1">{property?.title}</span>
                  <span className="t-xs dim">
                    {dateRange(booking.checkIn, booking.checkOut)} · {plural(booking.nights, 'night')} ·{' '}
                    {plural(booking.guests.adults + booking.guests.children, 'guest')}
                  </span>
                </div>
                <span className={statusBadgeClass(booking.status)}>{statusLabel(booking.status)}</span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* --- Revenue by month ------------------------------------------ */}
      {dashboard.byMonth.length > 1 && (
        <section className="card card-pad stack stack-3">
          <div className="row-between">
            <h2 className="t-lg semibold">Booked revenue by month</h2>
            <Link href="/host/earnings" className="t-sm semibold" style={{ color: 'var(--blue-700)' }}>
              Earnings
            </Link>
          </div>
          <div className="bars">
            {dashboard.byMonth.slice(-12).map((m) => (
              <div key={m.month} className="bar-col" title={`${m.month}: ${money(m.gross)}`}>
                <div className="bar" style={{ height: `${Math.max(3, (m.gross / maxMonth) * 100)}%` }} />
                <span className="bar-label">{m.month.slice(5)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* --- Per-property ---------------------------------------------- */}
      <section className="stack stack-3">
        <h2 className="t-lg semibold">Your listings</h2>
        <div className="card table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Listing</th>
                <th>Occupancy</th>
                <th>Revenue</th>
                <th className="hide-mobile">RevPAN</th>
                <th className="hide-mobile">Rating</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.byProperty.map((p) => (
                <tr key={p.propertyId}>
                  <td>
                    <Link href={`/host/listings/${p.propertyId}`} className="semibold" style={{ color: 'var(--blue-700)' }}>
                      {p.title}
                    </Link>
                    <div className="t-xs muted">{p.reference}</div>
                  </td>
                  <td className="tabular">{p.occupancyPct}%</td>
                  <td className="tabular">{moneyCompact(p.revenue)}</td>
                  <td className="tabular hide-mobile">{money(p.revPAN)}</td>
                  <td className="hide-mobile">{p.ratingAvg ? p.ratingAvg.toFixed(1) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {dashboard.unreadMessages > 0 && (
        <Link href="/host/inbox">
          <Alert kind="info">
            <Chat size={18} />
            <span>
              You have {plural(dashboard.unreadMessages, 'unread message')} from guests.
            </span>
          </Alert>
        </Link>
      )}
    </div>
  );
}

function Stat({ label, value, delta }: { label: string; value: string; delta?: number | null }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {delta !== undefined && delta !== null && (
        <div className="stat-delta" data-dir={delta >= 0 ? 'up' : 'down'}>
          {delta >= 0 ? '▲' : '▼'} {Math.abs(delta)}% vs last year
        </div>
      )}
    </div>
  );
}
