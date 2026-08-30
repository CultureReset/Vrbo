'use client';

/**
 * The search control.
 *
 * On a phone it is a single tap target that opens a full-height sheet, one
 * decision at a time — where, when, who. Cramming three inputs into a 390px
 * row is the classic mistake; each becomes too small to hit reliably.
 * From 768px up the same state renders as an inline three-part bar.
 */

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { qs } from '@/lib/api';
import { addDays, dateRange, plural, todayISO } from '@/lib/format';
import { Search as SearchIcon, MapPin, Calendar, Users } from './icons';
import { Sheet, Stepper } from './ui';
import { DateRangePicker } from './date-picker';

export type SearchState = {
  q: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  infants: number;
  pets: number;
};

export const emptySearch: SearchState = {
  q: '',
  checkIn: '',
  checkOut: '',
  adults: 2,
  children: 0,
  infants: 0,
  pets: 0,
};

export function SearchBar({
  initial = emptySearch,
  variant = 'hero',
}: {
  initial?: Partial<SearchState>;
  variant?: 'hero' | 'compact';
}) {
  const router = useRouter();
  const [state, setState] = useState<SearchState>({ ...emptySearch, ...initial });
  const [sheet, setSheet] = useState<null | 'where' | 'when' | 'who'>(null);

  const guestCount = state.adults + state.children;
  const guestLabel = [
    plural(guestCount, 'guest'),
    state.infants > 0 ? plural(state.infants, 'infant') : '',
    state.pets > 0 ? plural(state.pets, 'pet') : '',
  ]
    .filter(Boolean)
    .join(' · ');

  function submit() {
    setSheet(null);
    router.push(
      `/search${qs({
        q: state.q,
        checkIn: state.checkIn,
        checkOut: state.checkOut,
        adults: state.adults,
        children: state.children,
        infants: state.infants,
        pets: state.pets,
      })}`,
    );
  }

  const summary = [
    state.q || 'Anywhere',
    state.checkIn && state.checkOut ? dateRange(state.checkIn, state.checkOut) : 'Any week',
    guestLabel,
  ].join(' · ');

  return (
    <>
      {/* Phone: one tap target, then a focused sheet per decision. */}
      <button
        className="card row hide-desktop"
        style={{
          width: '100%',
          padding: 'var(--sp-3) var(--sp-4)',
          borderRadius: 'var(--r-full)',
          boxShadow: 'var(--shadow-sm)',
          textAlign: 'left',
          minHeight: 52,
        }}
        onClick={() => setSheet('where')}
      >
        <SearchIcon size={20} />
        <span className="grow stack" style={{ gap: 0 }}>
          <span className="semibold t-sm">Where to?</span>
          <span className="t-xs muted clamp-1">{summary}</span>
        </span>
      </button>

      {/* Tablet and up: the three parts sit inline. */}
      <div
        className="card hide-mobile"
        style={{
          padding: 'var(--sp-2)',
          borderRadius: 'var(--r-full)',
          boxShadow: variant === 'hero' ? 'var(--shadow-md)' : 'var(--shadow-sm)',
        }}
      >
        <div className="row" style={{ gap: 0 }}>
          <SegmentButton icon={<MapPin size={16} />} label="Where" value={state.q || 'Anywhere'} onClick={() => setSheet('where')} />
          <Div />
          <SegmentButton
            icon={<Calendar size={16} />}
            label="When"
            value={state.checkIn && state.checkOut ? dateRange(state.checkIn, state.checkOut) : 'Any week'}
            onClick={() => setSheet('when')}
          />
          <Div />
          <SegmentButton icon={<Users size={16} />} label="Who" value={guestLabel} onClick={() => setSheet('who')} />
          <button className="btn btn-accent" style={{ borderRadius: 'var(--r-full)', marginLeft: 'var(--sp-2)' }} onClick={submit}>
            <SearchIcon size={18} /> Search
          </button>
        </div>
      </div>

      {/* --- Where --- */}
      <Sheet
        open={sheet === 'where'}
        onClose={() => setSheet(null)}
        title="Where to?"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setState((s) => ({ ...s, q: '' }))}>
              Clear
            </button>
            <button className="btn btn-primary grow" onClick={() => setSheet('when')}>
              Next
            </button>
          </>
        }
      >
        <input
          className="input"
          placeholder="Destination, city or region"
          value={state.q}
          autoFocus
          onChange={(e) => setState((s) => ({ ...s, q: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && setSheet('when')}
        />
        <div className="stack stack-2" style={{ marginTop: 'var(--sp-4)' }}>
          <span className="uppercase muted">Popular destinations</span>
          {['Destin, Florida', 'Aspen, Colorado', 'Gatlinburg, Tennessee', 'Scottsdale, Arizona', 'Lahaina, Hawaii', 'Austin, Texas'].map(
            (place) => (
              <button
                key={place}
                className="row"
                style={{ padding: 'var(--sp-3)', borderRadius: 'var(--r-md)', width: '100%', textAlign: 'left' }}
                onClick={() => {
                  setState((s) => ({ ...s, q: place.split(',')[0] }));
                  setSheet('when');
                }}
              >
                <MapPin size={18} />
                <span>{place}</span>
              </button>
            ),
          )}
        </div>
      </Sheet>

      {/* --- When --- */}
      <Sheet
        open={sheet === 'when'}
        onClose={() => setSheet(null)}
        title="When?"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setState((s) => ({ ...s, checkIn: '', checkOut: '' }))}>
              Any dates
            </button>
            <button className="btn btn-primary grow" onClick={() => setSheet('who')}>
              Next
            </button>
          </>
        }
      >
        <DateRangePicker
          checkIn={state.checkIn}
          checkOut={state.checkOut}
          minDate={todayISO()}
          maxDate={addDays(todayISO(), 540)}
          onChange={(checkIn, checkOut) => setState((s) => ({ ...s, checkIn, checkOut }))}
        />
      </Sheet>

      {/* --- Who --- */}
      <Sheet
        open={sheet === 'who'}
        onClose={() => setSheet(null)}
        title="Who's coming?"
        footer={
          <button className="btn btn-accent btn-block btn-lg" onClick={submit}>
            <SearchIcon size={18} /> Search
          </button>
        }
      >
        <Stepper label="Adults" sublabel="Ages 13+" value={state.adults} min={1} max={16} onChange={(adults) => setState((s) => ({ ...s, adults }))} />
        <Stepper label="Children" sublabel="Ages 2–12" value={state.children} max={10} onChange={(children) => setState((s) => ({ ...s, children }))} />
        <Stepper label="Infants" sublabel="Under 2 — not counted toward occupancy" value={state.infants} max={5} onChange={(infants) => setState((s) => ({ ...s, infants }))} />
        <Stepper label="Pets" sublabel="Only at pet-friendly properties" value={state.pets} max={5} onChange={(pets) => setState((s) => ({ ...s, pets }))} />
      </Sheet>
    </>
  );
}

function SegmentButton({
  icon,
  label,
  value,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onClick(): void;
}) {
  return (
    <button
      className="grow"
      style={{ padding: 'var(--sp-2) var(--sp-4)', borderRadius: 'var(--r-full)', textAlign: 'left' }}
      onClick={onClick}
    >
      <span className="row" style={{ gap: 'var(--sp-2)' }}>
        <span className="muted">{icon}</span>
        <span className="stack" style={{ gap: 0 }}>
          <span className="t-xs uppercase muted">{label}</span>
          <span className="t-sm semibold clamp-1">{value}</span>
        </span>
      </span>
    </button>
  );
}

const Div = () => <span style={{ width: 1, height: 28, background: 'var(--ink-200)' }} aria-hidden />;
