'use client';

/**
 * Two-tap date range picker.
 *
 * Deliberately a vertically scrolling list of months rather than a paged
 * calendar: scrolling is the gesture people already use, and it removes the
 * "next month" tap that a paged picker demands for almost every real booking.
 *
 * Interaction: the first tap sets check-in, the second sets check-out. Tapping
 * a date before the current check-in restarts the selection rather than
 * refusing it, which is what people actually expect.
 *
 * Unavailable nights come from the API, so what the picker allows and what the
 * server will accept are the same thing.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, monthYear, nightsBetween, todayISO } from '@/lib/format';

const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export function DateRangePicker({
  checkIn,
  checkOut,
  onChange,
  unavailable = [],
  minDate = todayISO(),
  maxDate,
  minNights = 1,
  months = 14,
}: {
  checkIn: string;
  checkOut: string;
  onChange(checkIn: string, checkOut: string): void;
  /** Dates that cannot be occupied. */
  unavailable?: string[];
  minDate?: string;
  maxDate?: string;
  minNights?: number;
  months?: number;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const blocked = useMemo(() => new Set(unavailable), [unavailable]);

  const monthList = useMemo(() => {
    const out: { key: string; first: string }[] = [];
    const start = new Date(`${minDate.slice(0, 7)}-01T00:00:00Z`);
    for (let i = 0; i < months; i++) {
      const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
      const iso = d.toISOString().slice(0, 10);
      if (maxDate && iso > maxDate) break;
      out.push({ key: iso.slice(0, 7), first: iso });
    }
    return out;
  }, [minDate, maxDate, months]);

  /**
   * A check-out is only valid if every night between it and check-in is free —
   * otherwise the picker would offer a range that straddles a booked night.
   */
  function rangeIsClear(from: string, to: string): boolean {
    for (let d = from; d < to; d = addDays(d, 1)) {
      if (blocked.has(d)) return false;
    }
    return true;
  }

  function selectDate(date: string) {
    // No range yet, or completing one — start fresh.
    if (!checkIn || (checkIn && checkOut)) {
      onChange(date, '');
      return;
    }
    // Second tap before the first restarts rather than erroring.
    if (date <= checkIn) {
      onChange(date, '');
      return;
    }
    if (nightsBetween(checkIn, date) < minNights) return;
    if (!rangeIsClear(checkIn, date)) return;
    onChange(checkIn, date);
  }

  // Keep the chosen month in view when the picker opens with a range set.
  useEffect(() => {
    if (!checkIn || !scrollRef.current) return;
    const target = scrollRef.current.querySelector<HTMLElement>(`[data-month="${checkIn.slice(0, 7)}"]`);
    target?.scrollIntoView({ block: 'start' });
  }, [checkIn]);

  const previewEnd = checkIn && !checkOut && hover && hover > checkIn ? hover : checkOut;
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;

  return (
    <div className="stack stack-3">
      <div className="row-between">
        <div>
          <div className="t-xs uppercase muted">
            {!checkIn ? 'Select check-in' : !checkOut ? 'Select check-out' : `${nights} night${nights === 1 ? '' : 's'}`}
          </div>
          <div className="semibold">
            {checkIn ? new Date(`${checkIn}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—'}
            {' → '}
            {checkOut ? new Date(`${checkOut}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—'}
          </div>
        </div>
        {(checkIn || checkOut) && (
          <button className="btn btn-ghost btn-sm" onClick={() => onChange('', '')}>
            Reset
          </button>
        )}
      </div>

      <div className="cal-grid" aria-hidden>
        {DOW.map((d, i) => (
          <div key={i} className="cal-dow">
            {d}
          </div>
        ))}
      </div>

      <div ref={scrollRef} style={{ maxHeight: '58dvh', overflowY: 'auto', scrollBehavior: 'smooth' }}>
        {monthList.map((month) => (
          <MonthGrid
            key={month.key}
            monthKey={month.key}
            first={month.first}
            checkIn={checkIn}
            checkOut={previewEnd}
            blocked={blocked}
            minDate={minDate}
            maxDate={maxDate}
            onSelect={selectDate}
            onHover={setHover}
          />
        ))}
      </div>
    </div>
  );
}

function MonthGrid({
  monthKey,
  first,
  checkIn,
  checkOut,
  blocked,
  minDate,
  maxDate,
  onSelect,
  onHover,
}: {
  monthKey: string;
  first: string;
  checkIn: string;
  checkOut: string;
  blocked: Set<string>;
  minDate: string;
  maxDate?: string;
  onSelect(date: string): void;
  onHover(date: string | null): void;
}) {
  const firstDate = new Date(`${first}T00:00:00Z`);
  const year = firstDate.getUTCFullYear();
  const month = firstDate.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const leading = firstDate.getUTCDay();
  const today = todayISO();

  return (
    <section data-month={monthKey} style={{ marginBottom: 'var(--sp-5)', scrollMarginTop: 'var(--sp-2)' }}>
      <h4 className="t-sm semibold" style={{ marginBottom: 'var(--sp-3)' }}>
        {monthYear(first)}
      </h4>
      <div className="cal-grid">
        {Array.from({ length: leading }, (_, i) => (
          <div key={`pad-${i}`} />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const date = `${monthKey}-${String(i + 1).padStart(2, '0')}`;
          const isBlocked = blocked.has(date);
          const beforeMin = date < minDate;
          const afterMax = maxDate ? date > maxDate : false;
          // A booked night still allows check-out on its morning.
          const selectable = !beforeMin && !afterMax && (!isBlocked || date === checkOut);

          const isStart = date === checkIn;
          const isEnd = date === checkOut;
          const inRange = Boolean(checkIn && checkOut && date > checkIn && date < checkOut);

          return (
            <button
              key={date}
              type="button"
              className="cal-day"
              disabled={!selectable}
              data-selected={isStart || isEnd}
              data-in-range={inRange}
              data-today={date === today}
              onClick={() => selectable && onSelect(date)}
              onMouseEnter={() => onHover(date)}
              onMouseLeave={() => onHover(null)}
              aria-label={date}
              style={
                isBlocked && !isEnd
                  ? { textDecoration: 'line-through', color: 'var(--ink-300)' }
                  : undefined
              }
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </section>
  );
}
