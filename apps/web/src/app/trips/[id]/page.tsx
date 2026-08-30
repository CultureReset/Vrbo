'use client';

/**
 * Trip detail — the screen a guest opens standing outside the door.
 *
 * Everything needed on arrival is first: address, check-in window, host
 * contact. Money and policy sit below. Cancellation shows the exact refund
 * before it asks for confirmation, because a refund figure discovered after
 * the fact is the fastest route to a support ticket.
 */

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { dateRange, longDate, money, plural, statusBadgeClass, statusLabel, guestSummary } from '@/lib/format';
import { Alert, Avatar, Field, Sheet, Spinner } from '@/components/ui';
import { Chat, Check, Clock, MapPin, Shield, Star, Warning } from '@/components/icons';

type TripDetail = {
  booking: {
    id: string;
    reference: string;
    status: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    total: number;
    currency: string;
    guests: { adults: number; children: number; infants: number; pets: number };
    quote: { lines: { code: string; label: string; amount: number; detail: string | null }[]; total: number };
    cancellationReason: string | null;
  };
  property: { id: string; title: string; city: string; region: string; photo: string | null } | null;
  address: { address1: string; address2: string | null; city: string; region: string; postalCode: string } | null;
  houseRules: { checkInFrom: string; checkInTo: string; checkOutBy: string; additionalRules: string | null } | null;
  host: { displayName: string; supportEmail: string | null; supportPhone: string | null } | null;
  guests: { firstName: string; lastName: string; email: string | null; phone: string | null; isPrimary: boolean }[];
  payments: { paid: number; refunded: number; scheduled: number; balance: number; payments: { id: string; kind: string; status: string; amount: number; dueDate: string }[] } | null;
  refundPreview: { totalRefund: number; refundPct: number; explanation: string; guestForfeits: number } | null;
  canCancel: boolean;
  canReview: boolean;
};

export default function TripDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const search = useSearchParams();
  const isNew = search.get('new') === '1';

  const [data, setData] = useState<TripDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [review, setReview] = useState({ overall: 5, title: '', body: '' });

  const load = useCallback(async () => {
    try {
      setData(await api.get<TripDetail>(`/bookings/${id}`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this trip.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function cancel() {
    setBusy(true);
    try {
      await api.post(`/bookings/${id}/cancel`, { reason });
      setCancelOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not cancel this trip.');
    } finally {
      setBusy(false);
    }
  }

  async function submitReview() {
    setBusy(true);
    try {
      await api.post('/reviews', { bookingId: id, ...review });
      setReviewOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not submit your review.');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner label="Loading trip…" />;
  if (!data) {
    return (
      <div className="container">
        <Alert kind="error">{error ?? 'Trip not found.'}</Alert>
      </div>
    );
  }

  const { booking, property, address, houseRules, host, payments, refundPreview } = data;

  return (
    <div className="container stack stack-6" style={{ maxWidth: 780 }}>
      {isNew && booking.status !== 'cancelled' && (
        <Alert kind="ok">
          <Check size={18} />
          <span>
            {booking.status === 'pending'
              ? `Request sent. ${host?.displayName ?? 'The host'} has 24 hours to respond.`
              : `You're booked. Confirmation ${booking.reference} is on its way to your email.`}
          </span>
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}

      {/* --- Header --- */}
      <div className="stack stack-3">
        <Link href="/trips" className="t-sm muted">
          ← All trips
        </Link>
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div className="stack stack-1">
            <h1 className="display t-2xl">{property?.title ?? 'Your stay'}</h1>
            <div className="t-sm muted row" style={{ gap: 6 }}>
              <MapPin size={15} />
              {property?.city}, {property?.region}
            </div>
          </div>
          <span className={statusBadgeClass(booking.status)}>{statusLabel(booking.status)}</span>
        </div>
      </div>

      {property?.photo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={property.photo}
          alt=""
          style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 'var(--r-lg)' }}
        />
      )}

      {/* --- Arrival essentials --- */}
      <section className="card card-pad stack stack-4">
        <h2 className="t-lg semibold">Your stay</h2>

        <div className="grid grid-2" style={{ gap: 'var(--sp-4)' }}>
          <div>
            <div className="uppercase muted">Check-in</div>
            <div className="semibold">{longDate(booking.checkIn)}</div>
            {houseRules && <div className="t-sm muted">From {houseRules.checkInFrom}</div>}
          </div>
          <div>
            <div className="uppercase muted">Check-out</div>
            <div className="semibold">{longDate(booking.checkOut)}</div>
            {houseRules && <div className="t-sm muted">By {houseRules.checkOutBy}</div>}
          </div>
          <div>
            <div className="uppercase muted">Guests</div>
            <div className="semibold">{guestSummary(booking.guests)}</div>
          </div>
          <div>
            <div className="uppercase muted">Confirmation</div>
            <div className="semibold tabular">{booking.reference}</div>
          </div>
        </div>

        {address ? (
          <div className="panel stack stack-1">
            <span className="uppercase muted">Address</span>
            <span className="semibold">
              {address.address1}
              {address.address2 ? `, ${address.address2}` : ''}
            </span>
            <span className="t-sm dim">
              {address.city}, {address.region} {address.postalCode}
            </span>
          </div>
        ) : (
          <Alert kind="info">
            <Clock size={18} />
            <span>The exact address is released once the host confirms your booking.</span>
          </Alert>
        )}

        {houseRules?.additionalRules && (
          <div className="t-sm dim" style={{ fontStyle: 'italic' }}>
            {houseRules.additionalRules}
          </div>
        )}
      </section>

      {/* --- Host --- */}
      {host && (
        <section className="card card-pad row" style={{ gap: 'var(--sp-4)' }}>
          <Avatar name={host.displayName} size={44} />
          <div className="grow">
            <div className="semibold">{host.displayName}</div>
            <div className="t-sm muted">{host.supportEmail ?? 'Message through the platform'}</div>
          </div>
          <Link href="/inbox" className="btn btn-secondary btn-sm">
            <Chat size={16} /> Message
          </Link>
        </section>
      )}

      {/* --- Payments --- */}
      {payments && (
        <section className="card card-pad stack stack-3">
          <h2 className="t-lg semibold">Payment</h2>
          <div className="stack stack-1">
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
              <span>Total</span>
              <span className="tabular">{money(booking.total, booking.currency)}</span>
            </div>
          </div>

          <div className="divider" />

          <div className="stack stack-2">
            {payments.payments.map((p) => (
              <div key={p.id} className="row-between t-sm">
                <span className="dim">
                  {p.kind === 'deposit' ? 'Deposit' : p.kind === 'balance' ? 'Balance' : 'Payment'} · {p.dueDate}
                </span>
                <span className="row" style={{ gap: 'var(--sp-2)' }}>
                  <span className="tabular">{money(p.amount, booking.currency)}</span>
                  <span className={statusBadgeClass(p.status)}>{statusLabel(p.status)}</span>
                </span>
              </div>
            ))}
          </div>

          {payments.refunded > 0 && (
            <Alert kind="ok">
              <Check size={18} />
              <span>{money(payments.refunded, booking.currency)} has been refunded.</span>
            </Alert>
          )}
        </section>
      )}

      {/* --- Actions --- */}
      <div className="stack stack-3">
        {data.canReview && (
          <button className="btn btn-primary btn-block" onClick={() => setReviewOpen(true)}>
            <Star size={18} filled /> Write a review
          </button>
        )}

        {data.canCancel && refundPreview && (
          <>
            <div className="card card-pad stack stack-2" style={{ borderColor: 'var(--ink-200)' }}>
              <div className="row" style={{ gap: 'var(--sp-2)' }}>
                <Shield size={18} />
                <span className="semibold">If you cancel today</span>
              </div>
              <div className="t-sm dim">{refundPreview.explanation}</div>
              <div className="row-between">
                <span className="t-sm">Refund</span>
                <span className="tabular semibold">
                  {money(refundPreview.totalRefund, booking.currency)} ({refundPreview.refundPct}%)
                </span>
              </div>
            </div>
            <button className="btn btn-secondary btn-block" onClick={() => setCancelOpen(true)}>
              Cancel this trip
            </button>
          </>
        )}

        {booking.status === 'cancelled' && booking.cancellationReason && (
          <Alert kind="warn">
            <Warning size={18} />
            <span>Cancelled — {booking.cancellationReason}</span>
          </Alert>
        )}
      </div>

      {/* --- Cancel sheet --- */}
      <Sheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this trip?"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setCancelOpen(false)}>
              Keep it
            </button>
            <button className="btn btn-danger grow" onClick={cancel} disabled={busy}>
              {busy ? 'Cancelling…' : 'Cancel trip'}
            </button>
          </>
        }
      >
        <div className="stack stack-4">
          {refundPreview && (
            <div className="panel stack stack-2">
              <div className="row-between">
                <span>Refund to you</span>
                <span className="tabular semibold">{money(refundPreview.totalRefund, booking.currency)}</span>
              </div>
              <div className="row-between t-sm muted">
                <span>Not refunded</span>
                <span className="tabular">{money(refundPreview.guestForfeits, booking.currency)}</span>
              </div>
              <div className="t-xs muted">{refundPreview.explanation}</div>
            </div>
          )}
          <Field label="Reason (optional)" hint="Shared with the host.">
            <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Alert kind="warn">
            <Warning size={18} />
            <span>This cannot be undone. The dates are released for other guests immediately.</span>
          </Alert>
        </div>
      </Sheet>

      {/* --- Review sheet --- */}
      <Sheet
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title="Review your stay"
        footer={
          <button className="btn btn-primary btn-block" onClick={submitReview} disabled={busy || !review.body.trim()}>
            {busy ? 'Submitting…' : 'Submit review'}
          </button>
        }
      >
        <div className="stack stack-4">
          <Field label="Overall rating">
            <div className="row" style={{ gap: 'var(--sp-2)' }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setReview({ ...review, overall: n })}
                  aria-label={`${n} stars`}
                  style={{ color: n <= review.overall ? 'var(--accent-500)' : 'var(--ink-300)' }}
                >
                  <Star size={30} filled={n <= review.overall} />
                </button>
              ))}
            </div>
          </Field>
          <Field label="Title (optional)">
            <input className="input" value={review.title} onChange={(e) => setReview({ ...review, title: e.target.value })} />
          </Field>
          <Field label="Your review" hint="What should future guests know?">
            <textarea className="textarea" value={review.body} onChange={(e) => setReview({ ...review, body: e.target.value })} />
          </Field>
          <p className="t-xs muted">
            Reviews stay hidden until the host has written theirs, or 14 days pass — whichever comes first.
          </p>
        </div>
      </Sheet>
    </div>
  );
}
