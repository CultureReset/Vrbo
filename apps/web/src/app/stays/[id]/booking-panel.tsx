'use client';

/**
 * The booking control.
 *
 * Renders twice from one piece of state: a sticky bottom bar below 1024px, and
 * a sticky side card above it. The bar shows only price and a single action,
 * because that is all that fits at 390px without shrinking the tap target —
 * everything else happens in the sheet it opens.
 *
 * The quote is fetched from the same engine the server bills with, so what is
 * shown here is exactly what will be charged.
 */

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, qs } from '@/lib/api';
import { addDays, dateRange, money, nightsBetween, plural, todayISO } from '@/lib/format';
import { DateRangePicker } from '@/components/date-picker';
import { Alert, Rating, Sheet, Stepper } from '@/components/ui';
import { Calendar, Shield, Users, Warning } from '@/components/icons';
import { useSession } from '@/components/session';

type QuoteLine = { code: string; label: string; kind: string; amount: number; detail: string | null };

type Quote = {
  nights: number;
  currency: string;
  lines: QuoteLine[];
  subtotal: number;
  discountTotal: number;
  feeTotal: number;
  taxTotal: number;
  serviceFee: number;
  total: number;
  securityDeposit: number;
  averageNightly: number;
  schedule: { kind: string; dueDate: string; amount: number; label: string }[];
  errors: { code: string; message: string }[];
};

export function BookingPanel({
  propertyId,
  currency,
  baseRate,
  maxGuests,
  instantBook,
  minNights,
  petsAllowed,
  ratingAvg,
  ratingCount,
  initialCheckIn,
  initialCheckOut,
  initialAdults,
}: {
  propertyId: string;
  currency: string;
  baseRate: number;
  maxGuests: number;
  instantBook: boolean;
  minNights: number;
  petsAllowed: boolean;
  ratingAvg: number | null;
  ratingCount: number;
  initialCheckIn: string;
  initialCheckOut: string;
  initialAdults: number;
}) {
  const router = useRouter();
  const { user } = useSession();

  const [checkIn, setCheckIn] = useState(initialCheckIn);
  const [checkOut, setCheckOut] = useState(initialCheckOut);
  const [guests, setGuests] = useState({ adults: initialAdults, children: 0, infants: 0, pets: 0 });
  const [quote, setQuote] = useState<Quote | null>(null);
  const [loading, setLoading] = useState(false);
  const [sheet, setSheet] = useState<null | 'dates' | 'guests' | 'breakdown'>(null);
  const [unavailable, setUnavailable] = useState<string[]>([]);

  // Load the blocked nights once so the picker can grey them out.
  useEffect(() => {
    let cancelled = false;
    api
      .get<{ unavailable: string[] }>(`/properties/${propertyId}/availability`)
      .then((res) => !cancelled && setUnavailable(res.unavailable))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [propertyId]);

  const fetchQuote = useCallback(async () => {
    if (!checkIn || !checkOut) {
      setQuote(null);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get<Quote>(
        `/properties/${propertyId}/quote${qs({ checkIn, checkOut, ...guests })}`,
      );
      setQuote(res);
    } catch {
      setQuote(null);
    } finally {
      setLoading(false);
    }
  }, [propertyId, checkIn, checkOut, guests]);

  useEffect(() => {
    void fetchQuote();
  }, [fetchQuote]);

  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const bookable = Boolean(quote && quote.errors.length === 0);
  const guestCount = guests.adults + guests.children;

  function proceed() {
    if (!checkIn || !checkOut) {
      setSheet('dates');
      return;
    }
    const target = `/book/${propertyId}${qs({ checkIn, checkOut, ...guests })}`;
    if (!user) {
      router.push(`/login?next=${encodeURIComponent(target)}`);
      return;
    }
    router.push(target);
  }

  const priceLabel = quote?.averageNightly ?? baseRate;

  return (
    <>
      {/* ---------- Desktop side card ---------- */}
      <aside className="booking-panel">
        <div className="card card-pad stack stack-4">
          <div className="row-between" style={{ alignItems: 'flex-end' }}>
            <div>
              <span className="t-xl strong">{money(priceLabel, currency)}</span>
              <span className="muted"> night</span>
            </div>
            <Rating value={ratingAvg} count={ratingCount} />
          </div>

          <div className="card" style={{ overflow: 'visible' }}>
            <button
              className="row-between"
              style={{ width: '100%', padding: 'var(--sp-3)', borderBottom: '1px solid var(--ink-100)' }}
              onClick={() => setSheet('dates')}
            >
              <span className="stack" style={{ gap: 0, textAlign: 'left' }}>
                <span className="t-xs uppercase muted">Dates</span>
                <span className="t-sm semibold">
                  {checkIn && checkOut ? dateRange(checkIn, checkOut) : 'Add dates'}
                </span>
              </span>
              <Calendar size={18} />
            </button>
            <button
              className="row-between"
              style={{ width: '100%', padding: 'var(--sp-3)' }}
              onClick={() => setSheet('guests')}
            >
              <span className="stack" style={{ gap: 0, textAlign: 'left' }}>
                <span className="t-xs uppercase muted">Guests</span>
                <span className="t-sm semibold">{plural(guestCount, 'guest')}</span>
              </span>
              <Users size={18} />
            </button>
          </div>

          {quote && quote.errors.length > 0 && (
            <Alert kind="warn">
              <Warning size={18} />
              <span>{quote.errors[0].message}</span>
            </Alert>
          )}

          <button className="btn btn-accent btn-block btn-lg" onClick={proceed} disabled={loading}>
            {loading ? 'Checking…' : instantBook ? 'Reserve' : 'Request to book'}
          </button>

          {!instantBook && <p className="t-xs muted center">The host has 24 hours to respond. You won&apos;t be charged yet.</p>}

          {bookable && quote && <Breakdown quote={quote} onOpen={() => setSheet('breakdown')} />}

          {nights > 0 && nights < minNights && (
            <p className="t-xs muted center">This host requires at least {plural(minNights, 'night')}.</p>
          )}
        </div>
      </aside>

      {/* ---------- Mobile sticky bar ---------- */}
      <div className="booking-bar">
        <div className="grow" style={{ minWidth: 0 }}>
          <div>
            <span className="t-md strong">{money(priceLabel, currency)}</span>
            <span className="muted t-sm"> night</span>
          </div>
          <button className="t-xs" style={{ textDecoration: 'underline', color: 'var(--ink-600)' }} onClick={() => setSheet('dates')}>
            {checkIn && checkOut ? `${dateRange(checkIn, checkOut)} · ${plural(guestCount, 'guest')}` : 'Add dates'}
          </button>
        </div>
        <button className="btn btn-accent" onClick={proceed} disabled={loading} style={{ minWidth: 132 }}>
          {loading ? '…' : instantBook ? 'Reserve' : 'Request'}
        </button>
      </div>

      {/* ---------- Sheets ---------- */}
      <Sheet
        open={sheet === 'dates'}
        onClose={() => setSheet(null)}
        title="Select dates"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => { setCheckIn(''); setCheckOut(''); }}>
              Clear
            </button>
            <button className="btn btn-primary grow" onClick={() => setSheet(checkIn && checkOut ? null : 'dates')} disabled={!checkIn || !checkOut}>
              {checkIn && checkOut ? `Confirm ${plural(nights, 'night')}` : 'Select check-out'}
            </button>
          </>
        }
      >
        <DateRangePicker
          checkIn={checkIn}
          checkOut={checkOut}
          unavailable={unavailable}
          minNights={minNights}
          minDate={todayISO()}
          maxDate={addDays(todayISO(), 540)}
          onChange={(ci, co) => {
            setCheckIn(ci);
            setCheckOut(co);
          }}
        />
      </Sheet>

      <Sheet
        open={sheet === 'guests'}
        onClose={() => setSheet(null)}
        title="Guests"
        footer={
          <button className="btn btn-primary btn-block" onClick={() => setSheet(null)}>
            Done
          </button>
        }
      >
        <Stepper label="Adults" sublabel="Ages 13+" value={guests.adults} min={1} max={maxGuests} onChange={(adults) => setGuests({ ...guests, adults })} />
        <Stepper label="Children" sublabel="Ages 2–12" value={guests.children} max={Math.max(0, maxGuests - guests.adults)} onChange={(children) => setGuests({ ...guests, children })} />
        <Stepper label="Infants" sublabel="Under 2 — not counted toward occupancy" value={guests.infants} max={5} onChange={(infants) => setGuests({ ...guests, infants })} />
        {petsAllowed && (
          <Stepper label="Pets" value={guests.pets} max={3} onChange={(pets) => setGuests({ ...guests, pets })} />
        )}
        <p className="t-xs muted" style={{ marginTop: 'var(--sp-3)' }}>
          This place sleeps up to {plural(maxGuests, 'guest')}.
        </p>
      </Sheet>

      <Sheet open={sheet === 'breakdown'} onClose={() => setSheet(null)} title="Price details">
        {quote && <FullBreakdown quote={quote} />}
      </Sheet>
    </>
  );
}

// ---------------------------------------------------------------------------

function Breakdown({ quote, onOpen }: { quote: Quote; onOpen(): void }) {
  return (
    <div className="stack stack-1">
      {quote.lines
        .filter((l) => l.kind !== 'tax' || l.amount > 0)
        .slice(0, 4)
        .map((line) => (
          <div key={line.code} className="price-line">
            <span className={line.amount < 0 ? 'price-line-discount' : 'label'}>{line.label}</span>
            <span className={line.amount < 0 ? 'price-line-discount tabular' : 'tabular'}>
              {money(line.amount, quote.currency)}
            </span>
          </div>
        ))}

      {quote.lines.length > 4 && (
        <button className="t-sm" style={{ textDecoration: 'underline', color: 'var(--blue-700)', textAlign: 'left' }} onClick={onOpen}>
          See full breakdown
        </button>
      )}

      <div className="price-total">
        <span>Total</span>
        <span className="tabular">{money(quote.total, quote.currency)}</span>
      </div>

      {quote.schedule.length > 1 && (
        <p className="t-xs muted">
          {money(quote.schedule[0].amount, quote.currency)} today, then{' '}
          {money(quote.schedule[1].amount, quote.currency)} on {quote.schedule[1].dueDate}.
        </p>
      )}
    </div>
  );
}

function FullBreakdown({ quote }: { quote: Quote }) {
  return (
    <div className="stack stack-4">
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
            A refundable {money(quote.securityDeposit, quote.currency)} damage hold is authorised before
            arrival and released after checkout. It is not part of the total above.
          </span>
        </Alert>
      )}

      <div className="panel stack stack-2">
        <span className="uppercase muted">Payment schedule</span>
        {quote.schedule.map((entry) => (
          <div key={entry.kind + entry.dueDate} className="row-between t-sm">
            <span className="dim">{entry.label}</span>
            <span className="tabular semibold">{money(entry.amount, quote.currency)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
