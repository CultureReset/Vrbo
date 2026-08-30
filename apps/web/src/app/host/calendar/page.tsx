'use client';

/**
 * PMS calendar.
 *
 * Two modes, because hosts do two different jobs here:
 *
 *   Month  — one property, a familiar month grid with the nightly rate on each
 *            cell. Tap or drag a range to open the bulk editor.
 *   Rows   — every property, one row each, scrolling horizontally with a frozen
 *            name column. This is the view a manager scans for gaps.
 *
 * Selection is range-based and the editor writes through the same endpoint the
 * booking engine reads, so a block applied here immediately stops a booking.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api, qs } from '@/lib/api';
import { addDays, money, monthYear, todayISO } from '@/lib/format';
import { usePartnerResource } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { Alert, Empty, Field, Segmented, Sheet, Spinner } from '@/components/ui';
import { Building, ChevronLeft, ChevronRight, Warning } from '@/components/icons';

type CalendarNight = {
  date: string;
  status: 'available' | 'booked' | 'blocked' | 'hold';
  rate: number;
  rateSource: string;
  rateRuleName: string | null;
  minNights: number;
  bookingId: string | null;
  bookingReference: string | null;
  guestName: string | null;
  note: string | null;
  isCheckIn: boolean;
  isCheckOut: boolean;
};

type PropertyRow = {
  property: { id: string; title: string; reference: string; status: string };
  photo: string | null;
};

type CalendarResponse = { from: string; to: string; nights: CalendarNight[]; months: { month: string; occupancyPct: number; booked: number; revenue: number }[] };
type AccountCalendar = { from: string; to: string; rows: { property: { id: string; title: string; reference: string }; nights: CalendarNight[] }[] };

const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function CalendarPage() {
  const { activeAccount } = useSession();
  const [mode, setMode] = useState<'month' | 'rows'>('month');
  const [propertyId, setPropertyId] = useState<string>('');
  const [monthOffset, setMonthOffset] = useState(0);

  const { data: listings, loading: listingsLoading } = usePartnerResource<PropertyRow[]>('/partner/properties');

  useEffect(() => {
    if (!propertyId && listings && listings.length > 0) setPropertyId(listings[0].property.id);
  }, [listings, propertyId]);

  // The visible month, derived from today plus the offset the arrows change.
  const monthStart = useMemo(() => {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthOffset, 1));
    return d.toISOString().slice(0, 10);
  }, [monthOffset]);

  const monthEnd = useMemo(() => {
    const d = new Date(`${monthStart}T00:00:00Z`);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  }, [monthStart]);

  if (listingsLoading) return <Spinner label="Loading calendar…" />;

  if (!listings || listings.length === 0) {
    return (
      <Empty
        icon={<Building size={44} />}
        title="No listings yet"
        body="Publish a listing and its calendar appears here."
        action={
          <Link href="/host/onboarding" className="btn btn-primary">
            Create a listing
          </Link>
        }
      />
    );
  }

  return (
    <div className="stack stack-4">
      <div className="row-between">
        <h1 className="display t-2xl">Calendar</h1>
        <div style={{ width: 190 }}>
          <Segmented
            options={[
              { value: 'month', label: 'Month' },
              { value: 'rows', label: 'All listings' },
            ]}
            value={mode}
            onChange={(v) => setMode(v as 'month' | 'rows')}
          />
        </div>
      </div>

      {mode === 'month' ? (
        <MonthView
          listings={listings}
          propertyId={propertyId}
          onProperty={setPropertyId}
          monthStart={monthStart}
          monthEnd={monthEnd}
          monthOffset={monthOffset}
          onMonthOffset={setMonthOffset}
          accountId={activeAccount?.id}
        />
      ) : (
        <RowsView accountId={activeAccount?.id} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function MonthView({
  listings,
  propertyId,
  onProperty,
  monthStart,
  monthEnd,
  monthOffset,
  onMonthOffset,
  accountId,
}: {
  listings: PropertyRow[];
  propertyId: string;
  onProperty(id: string): void;
  monthStart: string;
  monthEnd: string;
  monthOffset: number;
  onMonthOffset(next: number): void;
  accountId: string | undefined;
}) {
  const path = propertyId
    ? withAccount(`/partner/properties/${propertyId}/calendar${qs({ from: monthStart, to: monthEnd })}`, accountId)
    : null;

  const [data, setData] = useState<CalendarResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState<{ from: string; to: string } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const load = useCallback(async () => {
    if (!path) return;
    setLoading(true);
    try {
      setData(await api.get<CalendarResponse>(path));
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  const byDate = useMemo(() => new Map((data?.nights ?? []).map((n) => [n.date, n])), [data]);

  function tapDate(date: string) {
    const night = byDate.get(date);
    if (night?.bookingId) return; // reservations are edited from the booking
    if (!selection || selection.to) {
      setSelection({ from: date, to: '' });
      return;
    }
    if (date < selection.from) {
      setSelection({ from: date, to: '' });
      return;
    }
    setSelection({ from: selection.from, to: date });
    setEditorOpen(true);
  }

  const firstDate = new Date(`${monthStart}T00:00:00Z`);
  const leading = firstDate.getUTCDay();
  const daysInMonth = new Date(Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth() + 1, 0)).getUTCDate();
  const summary = data?.months[0];

  return (
    <div className="stack stack-4">
      <select
        className="select"
        value={propertyId}
        onChange={(e) => onProperty(e.target.value)}
        aria-label="Choose a listing"
      >
        {listings.map((l) => (
          <option key={l.property.id} value={l.property.id}>
            {l.property.title} ({l.property.reference})
          </option>
        ))}
      </select>

      <div className="row-between">
        <button className="icon-btn" onClick={() => onMonthOffset(monthOffset - 1)} aria-label="Previous month">
          <ChevronLeft size={20} />
        </button>
        <span className="semibold t-md">{monthYear(monthStart)}</span>
        <button className="icon-btn" onClick={() => onMonthOffset(monthOffset + 1)} aria-label="Next month">
          <ChevronRight size={20} />
        </button>
      </div>

      {summary && (
        <div className="grid-stats">
          <MiniStat label="Occupancy" value={`${summary.occupancyPct}%`} />
          <MiniStat label="Nights booked" value={String(summary.booked)} />
          <MiniStat label="Revenue" value={money(summary.revenue)} />
          <MiniStat label="Nights open" value={String((data?.nights.length ?? 0) - summary.booked)} />
        </div>
      )}

      {loading ? (
        <Spinner />
      ) : (
        <>
          <div className="cal-grid" aria-hidden>
            {DOW.map((d, i) => (
              <div key={i} className="cal-dow">
                {d}
              </div>
            ))}
          </div>

          <div className="cal-grid">
            {Array.from({ length: leading }, (_, i) => (
              <div key={`pad-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, i) => {
              const date = `${monthStart.slice(0, 7)}-${String(i + 1).padStart(2, '0')}`;
              const night = byDate.get(date);
              const inSelection = Boolean(
                selection && date >= selection.from && (selection.to ? date <= selection.to : date === selection.from),
              );

              return (
                <button
                  key={date}
                  className="cal-day"
                  data-status={night?.status ?? 'available'}
                  data-selected={inSelection}
                  data-today={date === todayISO()}
                  onClick={() => tapDate(date)}
                  title={
                    night?.bookingReference
                      ? `${night.bookingReference} · ${night.guestName ?? ''}`
                      : night?.note ?? night?.rateRuleName ?? undefined
                  }
                >
                  <span>{i + 1}</span>
                  {night && <span className="cal-rate">{Math.round(night.rate / 100)}</span>}
                </button>
              );
            })}
          </div>

          <div className="row-wrap t-xs muted">
            <Legend colour="var(--white)" border="var(--ink-200)" label="Available" />
            <Legend colour="var(--blue-100)" label="Booked" />
            <Legend colour="var(--warn-100)" label="Held (pending)" />
            <Legend colour="var(--ink-100)" label="Blocked" />
          </div>

          {selection && !selection.to && (
            <Alert kind="info">
              <span>
                Start date {selection.from} selected. Tap an end date, or{' '}
                <button
                  style={{ textDecoration: 'underline' }}
                  onClick={() => {
                    setSelection({ from: selection.from, to: selection.from });
                    setEditorOpen(true);
                  }}
                >
                  edit just this night
                </button>
                .
              </span>
            </Alert>
          )}
        </>
      )}

      <RangeEditor
        open={editorOpen}
        onClose={() => {
          setEditorOpen(false);
          setSelection(null);
        }}
        propertyId={propertyId}
        accountId={accountId}
        range={selection}
        onSaved={async () => {
          setEditorOpen(false);
          setSelection(null);
          await load();
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function RangeEditor({
  open,
  onClose,
  propertyId,
  accountId,
  range,
  onSaved,
}: {
  open: boolean;
  onClose(): void;
  propertyId: string;
  accountId: string | undefined;
  range: { from: string; to: string } | null;
  onSaved(): Promise<void>;
}) {
  const [status, setStatus] = useState<'' | 'available' | 'blocked'>('');
  const [rate, setRate] = useState('');
  const [minNights, setMinNights] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStatus('');
      setRate('');
      setMinNights('');
      setNote('');
      setError(null);
    }
  }, [open]);

  if (!range?.to) return null;

  const nights = Math.max(1, Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86400000) + 1);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.patch(withAccount(`/partner/properties/${propertyId}/calendar`, accountId), {
        // `to` is exclusive on the wire, matching the nights-occupied convention.
        from: range!.from,
        to: addDays(range!.to, 1),
        ...(status ? { status } : {}),
        ...(rate !== '' ? { rateOverride: Math.round(Number(rate) * 100) } : {}),
        ...(minNights !== '' ? { minNightsOverride: Number(minNights) } : {}),
        ...(note !== '' ? { note } : {}),
      });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update those dates.');
    } finally {
      setBusy(false);
    }
  }

  async function clearOverrides() {
    setBusy(true);
    try {
      await api.patch(withAccount(`/partner/properties/${propertyId}/calendar`, accountId), {
        from: range!.from,
        to: addDays(range!.to, 1),
        status: 'available',
        rateOverride: null,
        minNightsOverride: null,
        note: null,
      });
      await onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={`${range.from} → ${range.to}`}
      footer={
        <>
          <button className="btn btn-ghost" onClick={clearOverrides} disabled={busy}>
            Reset
          </button>
          <button className="btn btn-primary grow" onClick={save} disabled={busy}>
            {busy ? 'Saving…' : `Apply to ${nights} ${nights === 1 ? 'night' : 'nights'}`}
          </button>
        </>
      }
    >
      <div className="stack stack-4">
        {error && (
          <Alert kind="error">
            <Warning size={18} />
            <span>{error}</span>
          </Alert>
        )}

        <Field label="Availability" hint="Leave unset to keep the current status.">
          <div className="row-wrap">
            {(['available', 'blocked'] as const).map((option) => (
              <button
                key={option}
                className="chip"
                aria-pressed={status === option}
                onClick={() => setStatus(status === option ? '' : option)}
              >
                {option === 'available' ? 'Open for booking' : 'Block these nights'}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Nightly rate override" hint="Overrides seasonal rules for these nights only.">
          <input
            className="input"
            inputMode="decimal"
            placeholder="e.g. 350"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </Field>

        <Field label="Minimum stay override" hint="Nights required when a stay starts on these dates.">
          <input
            className="input"
            inputMode="numeric"
            placeholder="e.g. 3"
            value={minNights}
            onChange={(e) => setMinNights(e.target.value)}
          />
        </Field>

        <Field label="Note" hint="Visible only to you and your team.">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Owner use, deep clean…" />
        </Field>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------

function RowsView({ accountId }: { accountId: string | undefined }) {
  const from = todayISO();
  const to = addDays(from, 29);
  const { data, loading } = usePartnerResource<AccountCalendar>(`/partner/calendar${qs({ from, to })}`);

  if (loading) return <Spinner />;
  if (!data) return <Alert kind="error">Could not load the portfolio calendar.</Alert>;

  const dates = data.rows[0]?.nights.map((n) => n.date) ?? [];

  return (
    <div className="stack stack-3">
      <p className="t-sm muted">Next 30 nights across every listing. Scroll sideways for later dates.</p>

      <div className="card pms-grid">
        {/* Date header */}
        <div className="pms-row" style={{ position: 'sticky', top: 0, background: 'var(--white)', zIndex: 3 }}>
          <div className="pms-name t-xs uppercase muted">Listing</div>
          {dates.map((d) => (
            <div key={d} className="pms-cell t-xs muted" style={{ flexDirection: 'column', border: 'none' }}>
              <div>{d.slice(8)}</div>
              <div style={{ fontSize: 9 }}>{new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'narrow', timeZone: 'UTC' })}</div>
            </div>
          ))}
        </div>

        {data.rows.map((row) => (
          <div key={row.property.id} className="pms-row">
            <Link href={`/host/listings/${row.property.id}`} className="pms-name">
              <span className="stack" style={{ gap: 0 }}>
                <span className="t-sm semibold clamp-1">{row.property.title}</span>
                <span className="t-xs muted">{row.property.reference}</span>
              </span>
            </Link>
            {row.nights.map((night) => (
              <div
                key={night.date}
                className="pms-cell"
                data-status={night.status}
                title={night.bookingReference ? `${night.bookingReference} · ${night.guestName ?? ''}` : night.note ?? ''}
                style={{
                  background:
                    night.status === 'booked'
                      ? 'var(--blue-100)'
                      : night.status === 'hold'
                        ? 'var(--warn-100)'
                        : night.status === 'blocked'
                          ? 'var(--ink-100)'
                          : 'var(--white)',
                  color: night.status === 'booked' ? 'var(--blue-800)' : 'var(--ink-400)',
                }}
              >
                {night.isCheckIn && night.guestName ? night.guestName.split(' ')[0].slice(0, 4) : ''}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="row-wrap t-xs muted">
        <Legend colour="var(--white)" border="var(--ink-200)" label="Available" />
        <Legend colour="var(--blue-100)" label="Booked" />
        <Legend colour="var(--warn-100)" label="Held" />
        <Legend colour="var(--ink-100)" label="Blocked" />
      </div>
    </div>
  );
}

function Legend({ colour, border, label }: { colour: string; border?: string; label: string }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      <span
        style={{
          width: 14,
          height: 14,
          borderRadius: 4,
          background: colour,
          border: `1px solid ${border ?? colour}`,
          display: 'inline-block',
        }}
      />
      {label}
    </span>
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
