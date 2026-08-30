'use client';

/**
 * Checkout.
 *
 * One screen, not a wizard. Every field a guest must supply fits above the
 * fold on a phone, with the price summary collapsed into a tappable strip so
 * the confirm button stays reachable without scrolling.
 *
 * The quote is re-fetched here rather than carried through the URL: a price
 * shown at checkout must be one the server will honour, not one the client
 * remembers.
 */

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError, qs } from '@/lib/api';
import { dateRange, money, nightsBetween, plural } from '@/lib/format';
import { useSession } from '@/components/session';
import { Alert, Field, Sheet, Spinner } from '@/components/ui';
import { ChevronDown, Shield, Warning, Check, Clock } from '@/components/icons';

type Quote = {
  nights: number;
  currency: string;
  lines: { code: string; label: string; kind: string; amount: number; detail: string | null }[];
  total: number;
  securityDeposit: number;
  averageNightly: number;
  schedule: { kind: string; dueDate: string; amount: number; label: string }[];
  cancellation: { label: string; description: string } | null;
  errors: { code: string; message: string }[];
};

type Detail = {
  property: {
    id: string;
    title: string;
    city: string;
    region: string;
    instantBook: boolean;
    currency: string;
  };
  photos: { url: string }[];
  host: { displayName: string };
  houseRules: { checkInFrom: string; checkOutBy: string } | null;
};

export default function CheckoutPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const search = useSearchParams();
  const { user, loading: sessionLoading, refresh } = useSession();

  const checkIn = search.get('checkIn') ?? '';
  const checkOut = search.get('checkOut') ?? '';
  const guests = {
    adults: Number(search.get('adults') ?? 2),
    children: Number(search.get('children') ?? 0),
    infants: Number(search.get('infants') ?? 0),
    pets: Number(search.get('pets') ?? 0),
  };

  const [detail, setDetail] = useState<Detail | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBreakdown, setShowBreakdown] = useState(false);

  const [form, setForm] = useState({ firstName: '', lastName: '', email: '', phone: '', message: '' });

  useEffect(() => {
    if (user) {
      setForm((f) => ({
        ...f,
        firstName: f.firstName || user.firstName,
        lastName: f.lastName || user.lastName,
        email: f.email || user.email,
        phone: f.phone || user.phone || '',
      }));
    }
  }, [user]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, q] = await Promise.all([
        api.get<Detail>(`/properties/${id}`),
        api.get<Quote>(`/properties/${id}/quote${qs({ checkIn, checkOut, ...guests })}`),
      ]);
      setDetail(d);
      setQuote(q);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this stay.');
    } finally {
      setLoading(false);
    }
    // The guest object is rebuilt each render; its values are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, checkIn, checkOut, guests.adults, guests.children, guests.infants, guests.pets]);

  useEffect(() => {
    if (checkIn && checkOut) void load();
    else setLoading(false);
  }, [load, checkIn, checkOut]);

  // Signed-out visitors are sent to sign in and returned here afterwards.
  useEffect(() => {
    if (!sessionLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(`/book/${id}${window.location.search}`)}`);
    }
  }, [sessionLoading, user, router, id]);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.post<{ booking: { id: string } }>('/bookings', {
        propertyId: id,
        checkIn,
        checkOut,
        ...guests,
        ...form,
      });
      await refresh();
      router.push(`/trips/${res.booking.id}?new=1`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete your booking.');
      setSubmitting(false);
    }
  }

  if (loading || sessionLoading) return <Spinner label="Loading your booking…" />;

  if (!checkIn || !checkOut) {
    return (
      <div className="container">
        <Alert kind="warn">
          <Warning size={18} />
          <span>
            No dates selected. <Link href={`/stays/${id}`} style={{ textDecoration: 'underline' }}>Pick your dates</Link> first.
          </span>
        </Alert>
      </div>
    );
  }

  if (!detail || !quote) {
    return (
      <div className="container">
        <Alert kind="error">{error ?? 'This stay could not be loaded.'}</Alert>
      </div>
    );
  }

  const blocked = quote.errors.length > 0;
  const nights = nightsBetween(checkIn, checkOut);
  const dueNow = quote.schedule[0]?.amount ?? quote.total;

  return (
    <div className="container" style={{ maxWidth: 900, paddingBottom: 120 }}>
      <div className="stack stack-6">
        <div className="stack stack-2">
          <Link href={`/stays/${id}`} className="t-sm muted">
            ← Back to listing
          </Link>
          <h1 className="display t-2xl">{detail.property.instantBook ? 'Confirm and pay' : 'Request to book'}</h1>
        </div>

        {error && <Alert kind="error">{error}</Alert>}

        {blocked && (
          <Alert kind="warn">
            <Warning size={18} />
            <span>{quote.errors[0].message}</span>
          </Alert>
        )}

        {/* --- Trip summary card ---------------------------------------- */}
        <div className="card card-pad row" style={{ gap: 'var(--sp-4)', alignItems: 'flex-start' }}>
          {detail.photos[0] && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={detail.photos[0].url}
              alt=""
              style={{ width: 84, height: 84, borderRadius: 'var(--r-md)', objectFit: 'cover', flexShrink: 0 }}
            />
          )}
          <div className="grow stack stack-1">
            <div className="semibold clamp-2">{detail.property.title}</div>
            <div className="t-sm muted">
              {detail.property.city}, {detail.property.region} · Hosted by {detail.host.displayName}
            </div>
            <div className="t-sm">
              {dateRange(checkIn, checkOut)} · {plural(nights, 'night')} · {plural(guests.adults + guests.children, 'guest')}
            </div>
          </div>
        </div>

        <div className="grid" style={{ gridTemplateColumns: '1fr', gap: 'var(--sp-6)' }}>
          <form className="stack stack-6" onSubmit={confirm}>
            {/* --- Guest details --- */}
            <section className="stack stack-4">
              <h2 className="t-lg semibold">Who&apos;s the lead guest?</h2>
              <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
                <Field label="First name">
                  <input className="input" required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                </Field>
                <Field label="Last name">
                  <input className="input" required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                </Field>
              </div>
              <Field label="Email" hint="Your confirmation and check-in details go here.">
                <input className="input" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </Field>
              <Field label="Phone">
                <input className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Field>
            </section>

            {/* --- Message --- */}
            <section className="stack stack-3">
              <h2 className="t-lg semibold">
                Message the host {detail.property.instantBook && <span className="muted t-sm">(optional)</span>}
              </h2>
              <textarea
                className="textarea"
                placeholder="Tell the host about your trip — who's coming, roughly when you'll arrive, anything they should know."
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                required={!detail.property.instantBook}
              />
            </section>

            {/* --- Payment (simulated) --- */}
            <section className="stack stack-3">
              <h2 className="t-lg semibold">Payment</h2>
              <div className="panel row" style={{ gap: 'var(--sp-3)' }}>
                <Shield size={20} />
                <div className="t-sm dim">
                  This is a demonstration platform — no card is charged. A payment record is created and the
                  schedule below is applied exactly as it would be in production.
                </div>
              </div>

              <div className="card card-pad stack stack-2">
                <span className="uppercase muted">Payment schedule</span>
                {quote.schedule.map((entry) => (
                  <div key={entry.kind + entry.dueDate} className="row-between">
                    <span className="stack" style={{ gap: 0 }}>
                      <span className="t-sm semibold">{entry.label}</span>
                      <span className="t-xs muted">{entry.dueDate}</span>
                    </span>
                    <span className="tabular semibold">{money(entry.amount, quote.currency)}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* --- Policy --- */}
            {quote.cancellation && (
              <section className="stack stack-2">
                <h2 className="t-lg semibold">Cancellation — {quote.cancellation.label}</h2>
                <p className="t-sm dim">{quote.cancellation.description}</p>
              </section>
            )}

            {detail.houseRules && (
              <section className="row t-sm dim" style={{ gap: 'var(--sp-4)' }}>
                <span className="row" style={{ gap: 6 }}>
                  <Clock size={16} /> Check-in from {detail.houseRules.checkInFrom}
                </span>
                <span className="row" style={{ gap: 6 }}>
                  <Clock size={16} /> Check-out by {detail.houseRules.checkOutBy}
                </span>
              </section>
            )}

            <button className="btn btn-accent btn-block btn-lg hide-mobile" disabled={submitting || blocked}>
              {submitting ? 'Confirming…' : detail.property.instantBook ? `Confirm and pay ${money(dueNow, quote.currency)}` : 'Send booking request'}
            </button>

            {/* Sticky action on phones — always in thumb reach. */}
            <div className="booking-bar hide-desktop">
              <button
                type="button"
                className="grow stack"
                style={{ gap: 0, textAlign: 'left', minWidth: 0 }}
                onClick={() => setShowBreakdown(true)}
              >
                <span className="t-md strong">{money(quote.total, quote.currency)}</span>
                <span className="t-xs" style={{ textDecoration: 'underline', color: 'var(--ink-600)' }}>
                  {plural(nights, 'night')} · view breakdown
                </span>
              </button>
              <button className="btn btn-accent" disabled={submitting || blocked} style={{ minWidth: 140 }}>
                {submitting ? '…' : detail.property.instantBook ? 'Confirm' : 'Request'}
              </button>
            </div>
          </form>

          {/* --- Price summary (desktop) --- */}
          <aside className="card card-pad stack stack-3 hide-mobile">
            <h2 className="t-lg semibold">Price details</h2>
            <PriceLines quote={quote} />
          </aside>
        </div>

        {/* Collapsible summary above the sticky bar on phones. */}
        <button
          className="card card-pad row-between hide-desktop"
          onClick={() => setShowBreakdown(true)}
          style={{ width: '100%' }}
        >
          <span className="stack" style={{ gap: 0, textAlign: 'left' }}>
            <span className="t-xs uppercase muted">Total</span>
            <span className="t-lg strong">{money(quote.total, quote.currency)}</span>
          </span>
          <span className="row t-sm" style={{ color: 'var(--blue-700)' }}>
            Breakdown <ChevronDown size={16} />
          </span>
        </button>
      </div>

      <Sheet open={showBreakdown} onClose={() => setShowBreakdown(false)} title="Price details">
        <PriceLines quote={quote} />
      </Sheet>
    </div>
  );
}

function PriceLines({ quote }: { quote: Quote }) {
  return (
    <div className="stack stack-3">
      <div>
        {quote.lines.map((line) => (
          <div key={line.code + line.label} className="price-line">
            <span>
              <span className={line.amount < 0 ? 'price-line-discount' : 'label'}>{line.label}</span>
              {line.detail && <div className="price-line-detail">{line.detail}</div>}
            </span>
            <span className={`tabular ${line.amount < 0 ? 'price-line-discount' : ''}`}>
              {money(line.amount, quote.currency)}
            </span>
          </div>
        ))}
        <div className="price-total">
          <span>Total ({quote.currency})</span>
          <span className="tabular">{money(quote.total, quote.currency)}</span>
        </div>
      </div>

      {quote.securityDeposit > 0 && (
        <Alert kind="info">
          <Shield size={18} />
          <span>
            Refundable {money(quote.securityDeposit, quote.currency)} damage hold, authorised before arrival
            and released after checkout. Not included in the total.
          </span>
        </Alert>
      )}

      <div className="row t-sm dim" style={{ gap: 'var(--sp-2)' }}>
        <Check size={16} />
        <span>Your dates are held while you complete this page.</span>
      </div>
    </div>
  );
}
