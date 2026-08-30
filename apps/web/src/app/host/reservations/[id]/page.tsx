'use client';

/**
 * Reservation detail — where a host actually works a booking.
 *
 * Every action the host can take on a reservation lives here: accept, decline,
 * cancel, move the dates, add a charge, message the guest. Each shows its
 * consequence before it commits, because these are the operations that cost
 * money when they go wrong.
 */

import { use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { usePartnerResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { dateRange, guestSummary, longDate, money, plural, statusBadgeClass, statusLabel, timeAgo } from '@/lib/format';
import { Alert, Avatar, Field, Sheet, Spinner } from '@/components/ui';
import { Calendar, Chat, Check, Clock, Wallet, Warning, X } from '@/components/icons';
import { DateRangePicker } from '@/components/date-picker';

type Detail = {
  booking: {
    id: string;
    reference: string;
    status: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    total: number;
    hostPayout: number;
    commission: number;
    paidToDate: number;
    refundedToDate: number;
    currency: string;
    source: string;
    guests: { adults: number; children: number; infants: number; pets: number };
    guestMessage: string | null;
    createdAt: string;
    expiresAt: string | null;
    cancellationReason: string | null;
    quote: { lines: { code: string; label: string; amount: number; detail: string | null }[] };
  };
  property: { id: string; title: string; reference: string } | null;
  guests: { firstName: string; lastName: string; email: string | null; phone: string | null; isPrimary: boolean }[];
  traveler: { firstName: string; lastInitial: string; avatarUrl: string | null; memberSince: string; identityVerified: boolean } | null;
  payments: { paid: number; refunded: number; scheduled: number; balance: number; payments: { id: string; kind: string; status: string; amount: number; dueDate: string }[] };
  conversation: { id: string } | null;
  audit: { id: string; at: string; action: string; actorRole: string }[];
};

export default function ReservationDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { activeAccount } = useSession();
  const { data, loading, reload } = usePartnerResource<Detail>(`/partner/reservations/${id}`);

  const [sheet, setSheet] = useState<null | 'cancel' | 'dates' | 'charge'>(null);
  const [reason, setReason] = useState('');
  const [newDates, setNewDates] = useState({ checkIn: '', checkOut: '' });
  const [charge, setCharge] = useState({ amount: '', label: '' });

  const act = useAction(async (path: string, body?: unknown) => {
    await api.post(withAccount(path, activeAccount?.id), body);
    setSheet(null);
    await reload();
  });

  if (loading) return <Spinner label="Loading reservation…" />;
  if (!data) return <Alert kind="error">Reservation not found.</Alert>;

  const { booking, property, guests, traveler, payments, conversation, audit } = data;
  const primary = guests.find((g) => g.isPrimary) ?? guests[0];
  const isPending = booking.status === 'pending';
  const isActive = ['confirmed', 'checked_in'].includes(booking.status);

  return (
    <div className="stack stack-6">
      <div className="stack stack-2">
        <Link href="/host/reservations" className="t-sm muted">
          ← All reservations
        </Link>
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div>
            <h1 className="display t-2xl">{primary ? `${primary.firstName} ${primary.lastName}` : 'Reservation'}</h1>
            <p className="t-sm muted tabular">
              {booking.reference} · booked {timeAgo(booking.createdAt)} · via {booking.source}
            </p>
          </div>
          <span className={statusBadgeClass(booking.status)}>{statusLabel(booking.status)}</span>
        </div>
      </div>

      {act.error && (
        <Alert kind="error">
          <Warning size={18} />
          <span>{act.error.message}</span>
        </Alert>
      )}

      {isPending && booking.expiresAt && (
        <Alert kind="warn">
          <Clock size={18} />
          <span>This request expires {timeAgo(booking.expiresAt)} if you don&apos;t respond.</span>
        </Alert>
      )}

      {/* --- Primary actions --- */}
      {isPending && (
        <div className="row" style={{ gap: 'var(--sp-2)' }}>
          <button
            className="btn btn-primary grow"
            onClick={() => act.run(`/partner/reservations/${id}/confirm`)}
            disabled={act.busy}
          >
            <Check size={18} /> Accept request
          </button>
          <button
            className="btn btn-secondary"
            onClick={() => act.run(`/partner/reservations/${id}/decline`, { reason: 'Not available' })}
            disabled={act.busy}
          >
            <X size={18} /> Decline
          </button>
        </div>
      )}

      {/* --- Stay --- */}
      <section className="card card-pad stack stack-4">
        <div className="row-between">
          <h2 className="t-lg semibold">Stay</h2>
          {property && (
            <Link href={`/host/listings/${property.id}`} className="t-sm semibold" style={{ color: 'var(--blue-700)' }}>
              {property.reference}
            </Link>
          )}
        </div>

        <div className="grid grid-2" style={{ gap: 'var(--sp-4)' }}>
          <div>
            <div className="uppercase muted">Check-in</div>
            <div className="semibold">{longDate(booking.checkIn)}</div>
          </div>
          <div>
            <div className="uppercase muted">Check-out</div>
            <div className="semibold">{longDate(booking.checkOut)}</div>
          </div>
          <div>
            <div className="uppercase muted">Length</div>
            <div className="semibold">{plural(booking.nights, 'night')}</div>
          </div>
          <div>
            <div className="uppercase muted">Guests</div>
            <div className="semibold">{guestSummary(booking.guests)}</div>
          </div>
        </div>

        <div className="t-sm muted">{property?.title}</div>

        {isActive && (
          <div className="row-wrap">
            <button className="btn btn-secondary btn-sm" onClick={() => { setNewDates({ checkIn: booking.checkIn, checkOut: booking.checkOut }); setSheet('dates'); }}>
              <Calendar size={16} /> Change dates
            </button>
            <button className="btn btn-secondary btn-sm" onClick={() => setSheet('charge')}>
              <Wallet size={16} /> Add a charge
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setSheet('cancel')}>
              Cancel reservation
            </button>
          </div>
        )}
      </section>

      {/* --- Guest --- */}
      <section className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Guest</h2>
        <div className="row">
          <Avatar src={traveler?.avatarUrl} name={primary ? `${primary.firstName} ${primary.lastName}` : 'Guest'} size={44} />
          <div className="grow">
            <div className="semibold">
              {primary?.firstName} {primary?.lastName}
              {traveler?.identityVerified && <span className="badge badge-ok" style={{ marginLeft: 8 }}>Verified</span>}
            </div>
            <div className="t-sm muted">{primary?.email}</div>
            {primary?.phone && <div className="t-sm muted">{primary.phone}</div>}
          </div>
          {conversation && (
            <Link href={`/host/inbox/${conversation.id}`} className="btn btn-secondary btn-sm">
              <Chat size={16} /> Message
            </Link>
          )}
        </div>

        {booking.guestMessage && (
          <p className="panel t-sm dim" style={{ fontStyle: 'italic' }}>
            “{booking.guestMessage}”
          </p>
        )}
      </section>

      {/* --- Money --- */}
      <section className="card card-pad stack stack-3">
        <h2 className="t-lg semibold">Payout</h2>

        <div className="grid-stats">
          <MiniStat label="Guest pays" value={money(booking.total, booking.currency)} />
          <MiniStat label="Commission" value={`−${money(booking.commission, booking.currency)}`} />
          <MiniStat label="You earn" value={money(booking.hostPayout, booking.currency)} />
          <MiniStat label="Collected" value={money(payments.paid - payments.refunded, booking.currency)} />
        </div>

        <details>
          <summary className="t-sm semibold" style={{ cursor: 'pointer', padding: 'var(--sp-2) 0' }}>
            Full guest breakdown
          </summary>
          <div style={{ marginTop: 'var(--sp-2)' }}>
            {booking.quote.lines.map((line) => (
              <div key={line.code + line.label} className="price-line">
                <span>
                  <span className={line.amount < 0 ? 'price-line-discount' : 'label'}>{line.label}</span>
                  {line.detail && <div className="price-line-detail">{line.detail}</div>}
                </span>
                <span className={`tabular ${line.amount < 0 ? 'price-line-discount' : ''}`}>
                  {money(line.amount, booking.currency)}
                </span>
              </div>
            ))}
            <div className="price-total">
              <span>Guest total</span>
              <span className="tabular">{money(booking.total, booking.currency)}</span>
            </div>
          </div>
        </details>

        <div className="divider" />

        <div className="stack stack-2">
          <span className="uppercase muted">Payments</span>
          {payments.payments.map((p) => (
            <div key={p.id} className="row-between t-sm">
              <span className="dim">
                {p.kind === 'deposit' ? 'Deposit' : p.kind === 'balance' ? 'Balance' : 'Payment'} · due {p.dueDate}
              </span>
              <span className="row" style={{ gap: 'var(--sp-2)' }}>
                <span className="tabular">{money(p.amount, booking.currency)}</span>
                <span className={statusBadgeClass(p.status)}>{statusLabel(p.status)}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* --- History --- */}
      {audit.length > 0 && (
        <section className="card card-pad stack stack-2">
          <h2 className="t-lg semibold">History</h2>
          {audit.map((entry) => (
            <div key={entry.id} className="row-between t-sm">
              <span className="dim">{entry.action.replace(/[._]/g, ' ')}</span>
              <span className="t-xs muted">
                {entry.actorRole} · {timeAgo(entry.at)}
              </span>
            </div>
          ))}
        </section>
      )}

      {/* --- Sheets --- */}
      <Sheet
        open={sheet === 'cancel'}
        onClose={() => setSheet(null)}
        title="Cancel this reservation?"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setSheet(null)}>
              Keep it
            </button>
            <button
              className="btn btn-danger grow"
              onClick={() => act.run(`/partner/reservations/${id}/cancel`, { reason })}
              disabled={act.busy}
            >
              Cancel reservation
            </button>
          </>
        }
      >
        <div className="stack stack-4">
          <Alert kind="warn">
            <Warning size={18} />
            <span>
              Host cancellations refund the guest in full, regardless of the listing&apos;s policy, and release
              the nights immediately.
            </span>
          </Alert>
          <Field label="Reason" hint="Shared with the guest.">
            <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </Sheet>

      <Sheet
        open={sheet === 'dates'}
        onClose={() => setSheet(null)}
        title="Change dates"
        footer={
          <button
            className="btn btn-primary btn-block"
            disabled={act.busy || !newDates.checkIn || !newDates.checkOut}
            onClick={() => act.run(`/partner/reservations/${id}/dates`, newDates)}
          >
            {act.busy ? 'Moving…' : 'Move reservation'}
          </button>
        }
      >
        <div className="stack stack-3">
          <Alert kind="info">
            <span>The stay is re-priced at current rates and the old nights are released.</span>
          </Alert>
          <DateRangePicker
            checkIn={newDates.checkIn}
            checkOut={newDates.checkOut}
            onChange={(checkIn, checkOut) => setNewDates({ checkIn, checkOut })}
          />
        </div>
      </Sheet>

      <Sheet
        open={sheet === 'charge'}
        onClose={() => setSheet(null)}
        title="Add a charge"
        footer={
          <button
            className="btn btn-primary btn-block"
            disabled={act.busy || !charge.amount || !charge.label}
            onClick={() =>
              act.run(`/partner/reservations/${id}/charge`, {
                amount: Math.round(Number(charge.amount) * 100),
                label: charge.label,
              })
            }
          >
            Charge guest
          </button>
        }
      >
        <div className="stack stack-4">
          <Field label="Amount" hint="In the reservation currency.">
            <input className="input" inputMode="decimal" value={charge.amount} onChange={(e) => setCharge({ ...charge, amount: e.target.value })} placeholder="150.00" />
          </Field>
          <Field label="What is this for?" hint="Shown to the guest on their receipt.">
            <input className="input" value={charge.label} onChange={(e) => setCharge({ ...charge, label: e.target.value })} placeholder="Damage to the coffee table" />
          </Field>
        </div>
      </Sheet>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat" style={{ padding: 'var(--sp-3)' }}>
      <div className="stat-label">{label}</div>
      <div className="stat-value" style={{ fontSize: 'var(--text-lg)' }}>
        {value}
      </div>
    </div>
  );
}
