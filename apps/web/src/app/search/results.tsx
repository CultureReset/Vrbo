'use client';

/**
 * Search results.
 *
 * Mobile pattern: results are a single scrolling column, filters live in a
 * bottom sheet behind one button, and the map is a full-screen mode you toggle
 * into rather than a split view — a 390px screen cannot show both usefully.
 *
 * Filter changes are written to the URL so a result set is shareable and the
 * back button steps through refinements the way people expect.
 */

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, qs } from '@/lib/api';
import { dateRange, money, plural } from '@/lib/format';
import { ListingCard } from '@/components/listing-card';
import { SearchBar } from '@/components/search-bar';
import { Empty, Segmented, Sheet, SkeletonCard } from '@/components/ui';
import { Filter, List, Map as MapIcon, Search as SearchIcon, X } from '@/components/icons';
import type { SearchResponse } from './page';

type Amenity = { id: string; code: string; label: string; category: string };

const SORTS = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'rating_desc', label: 'Top rated' },
  { value: 'newest', label: 'Newest' },
];

const PROPERTY_TYPES = ['house', 'cabin', 'condo', 'villa', 'apartment', 'cottage', 'townhome', 'chalet', 'loft', 'tiny_home'];

export function SearchResults({
  initial,
  initialParams,
  amenities,
}: {
  initial: SearchResponse | null;
  initialParams: Record<string, string>;
  amenities: Amenity[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const [data, setData] = useState<SearchResponse | null>(initial);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<'list' | 'map'>('list');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [activePin, setActivePin] = useState<string | null>(null);

  // Draft filter state so the sheet only commits on "Show results".
  const current = useMemo(() => Object.fromEntries(searchParams.entries()), [searchParams]);
  const [draft, setDraft] = useState<Record<string, string>>(current);

  useEffect(() => setDraft(current), [current]);

  const run = useCallback(async (next: Record<string, string>) => {
    setLoading(true);
    try {
      const res = await api.get<SearchResponse>(`/search${qs(next)}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  /** Commits filters to the URL and refetches. */
  const apply = useCallback(
    (next: Record<string, string>) => {
      const clean = Object.fromEntries(Object.entries(next).filter(([, v]) => v !== '' && v !== undefined));
      startTransition(() => router.replace(`/search${qs(clean)}`, { scroll: false }));
      void run(clean);
    },
    [router, run],
  );

  const activeFilterCount = useMemo(
    () =>
      ['minPrice', 'maxPrice', 'bedrooms', 'propertyTypes', 'amenities', 'instantBook', 'petsAllowed', 'minRating']
        .filter((key) => current[key])
        .length,
    [current],
  );

  const results = data?.results ?? [];
  const hasDates = Boolean(current.checkIn && current.checkOut);

  const toggleInList = (key: string, value: string) => {
    const list = (draft[key] ?? '').split(',').filter(Boolean);
    const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
    setDraft({ ...draft, [key]: next.join(',') });
  };

  const inList = (key: string, value: string) => (draft[key] ?? '').split(',').includes(value);

  return (
    <div className="container stack stack-4">
      <SearchBar
        variant="compact"
        initial={{
          q: current.q ?? '',
          checkIn: current.checkIn ?? '',
          checkOut: current.checkOut ?? '',
          adults: Number(current.adults ?? 2),
          children: Number(current.children ?? 0),
          infants: Number(current.infants ?? 0),
          pets: Number(current.pets ?? 0),
        }}
      />

      {/* Filter rail — horizontally scrollable so it never wraps on a phone. */}
      <div className="chip-rail">
        <button className="chip" onClick={() => setFiltersOpen(true)} aria-label="All filters">
          <Filter size={16} />
          Filters
          {activeFilterCount > 0 && <span className="badge badge-accent">{activeFilterCount}</span>}
        </button>

        <button className="chip" onClick={() => setSortOpen(true)}>
          {SORTS.find((s) => s.value === (current.sort ?? 'recommended'))?.label}
        </button>

        <button
          className="chip"
          aria-pressed={current.instantBook === 'true'}
          onClick={() => apply({ ...current, instantBook: current.instantBook === 'true' ? '' : 'true' })}
        >
          Instant Book
        </button>

        <button
          className="chip"
          aria-pressed={current.petsAllowed === 'true'}
          onClick={() => apply({ ...current, petsAllowed: current.petsAllowed === 'true' ? '' : 'true' })}
        >
          Pet friendly
        </button>

        {['pool', 'hot_tub', 'waterfront', 'ski_in_out', 'beach_access'].map((code) => {
          const active = (current.amenities ?? '').split(',').includes(code);
          return (
            <button
              key={code}
              className="chip"
              aria-pressed={active}
              onClick={() => {
                const list = (current.amenities ?? '').split(',').filter(Boolean);
                const next = active ? list.filter((v) => v !== code) : [...list, code];
                apply({ ...current, amenities: next.join(',') });
              }}
            >
              {amenities.find((a) => a.code === code)?.label ?? code}
            </button>
          );
        })}
      </div>

      {/* Result count + view toggle */}
      <div className="row-between">
        <div>
          <h1 className="t-lg strong">
            {loading ? 'Searching…' : `${data?.total ?? 0} ${(data?.total ?? 0) === 1 ? 'stay' : 'stays'}`}
            {current.q ? ` in ${current.q}` : ''}
          </h1>
          {hasDates && (
            <p className="t-sm muted">
              {dateRange(current.checkIn, current.checkOut)} · {plural(Number(current.adults ?? 2) + Number(current.children ?? 0), 'guest')}
            </p>
          )}
        </div>

        <div style={{ width: 168 }}>
          <Segmented
            options={[
              { value: 'list', label: 'List' },
              { value: 'map', label: 'Map' },
            ]}
            value={view}
            onChange={(v) => setView(v as 'list' | 'map')}
          />
        </div>
      </div>

      {/* --- Results ------------------------------------------------------ */}
      {loading ? (
        <div className="grid grid-cards">
          {Array.from({ length: 6 }, (_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : results.length === 0 ? (
        <Empty
          icon={<SearchIcon size={48} />}
          title="No stays match those filters"
          body="Try widening your dates, raising the price ceiling, or removing an amenity."
          action={
            <button className="btn btn-secondary" onClick={() => apply({ q: current.q ?? '' })}>
              Clear all filters
            </button>
          }
        />
      ) : view === 'map' ? (
        <MapView
          results={results}
          bounds={data?.bounds ?? null}
          active={activePin}
          onActivate={setActivePin}
          params={current}
        />
      ) : (
        <div className="grid grid-cards">
          {results.map((r) => (
            <ListingCard
              key={r.property.id}
              property={r.property}
              quote={r.quote}
              dates={{ checkIn: current.checkIn, checkOut: current.checkOut }}
              guests={Number(current.adults ?? 2)}
            />
          ))}
        </div>
      )}

      {/* --- Sort sheet --------------------------------------------------- */}
      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort by">
        <div className="stack stack-1">
          {SORTS.map((s) => (
            <button
              key={s.value}
              className="checkbox-row"
              onClick={() => {
                setSortOpen(false);
                apply({ ...current, sort: s.value });
              }}
            >
              <input type="radio" readOnly checked={(current.sort ?? 'recommended') === s.value} />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </Sheet>

      {/* --- Filter sheet ------------------------------------------------- */}
      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filters"
        footer={
          <>
            <button
              className="btn btn-ghost"
              onClick={() => {
                const cleared = { q: current.q ?? '', checkIn: current.checkIn ?? '', checkOut: current.checkOut ?? '', adults: current.adults ?? '' };
                setDraft(cleared);
                setFiltersOpen(false);
                apply(cleared);
              }}
            >
              Clear all
            </button>
            <button
              className="btn btn-primary grow"
              onClick={() => {
                setFiltersOpen(false);
                apply(draft);
              }}
            >
              Show results
            </button>
          </>
        }
      >
        <div className="stack stack-6">
          <section className="stack stack-3">
            <h3 className="t-md semibold">Price per night</h3>
            <div className="row">
              <input
                className="input"
                inputMode="numeric"
                placeholder="Min"
                value={draft.minPrice ? String(Number(draft.minPrice) / 100) : ''}
                onChange={(e) =>
                  setDraft({ ...draft, minPrice: e.target.value ? String(Number(e.target.value) * 100) : '' })
                }
              />
              <span className="muted">to</span>
              <input
                className="input"
                inputMode="numeric"
                placeholder="Max"
                value={draft.maxPrice ? String(Number(draft.maxPrice) / 100) : ''}
                onChange={(e) =>
                  setDraft({ ...draft, maxPrice: e.target.value ? String(Number(e.target.value) * 100) : '' })
                }
              />
            </div>
            {data?.facets.priceHistogram && data.facets.priceHistogram.length > 1 && (
              <div className="bars" style={{ height: 56 }}>
                {data.facets.priceHistogram.map((b, i) => {
                  const max = Math.max(...data.facets.priceHistogram.map((x) => x.count), 1);
                  return (
                    <div key={i} className="bar-col" title={`${money(b.bucket)} · ${b.count}`}>
                      <div className="bar" style={{ height: `${(b.count / max) * 100}%` }} />
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="stack stack-3">
            <h3 className="t-md semibold">Bedrooms</h3>
            <div className="row-wrap">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  className="chip"
                  aria-pressed={draft.bedrooms === String(n)}
                  onClick={() => setDraft({ ...draft, bedrooms: draft.bedrooms === String(n) ? '' : String(n) })}
                >
                  {n}+
                </button>
              ))}
            </div>
          </section>

          <section className="stack stack-3">
            <h3 className="t-md semibold">Property type</h3>
            <div className="row-wrap">
              {PROPERTY_TYPES.map((type) => (
                <button
                  key={type}
                  className="chip"
                  aria-pressed={inList('propertyTypes', type)}
                  onClick={() => toggleInList('propertyTypes', type)}
                >
                  {type.replace(/_/g, ' ')}
                  {data?.facets.propertyTypes.find((f) => f.value === type) && (
                    <span className="muted">{data.facets.propertyTypes.find((f) => f.value === type)!.count}</span>
                  )}
                </button>
              ))}
            </div>
          </section>

          <section className="stack stack-3">
            <h3 className="t-md semibold">Amenities</h3>
            <div className="row-wrap">
              {amenities.map((a) => (
                <button
                  key={a.code}
                  className="chip"
                  aria-pressed={inList('amenities', a.code)}
                  onClick={() => toggleInList('amenities', a.code)}
                >
                  {a.label}
                </button>
              ))}
            </div>
          </section>

          <section className="stack stack-3">
            <h3 className="t-md semibold">Guest rating</h3>
            <div className="row-wrap">
              {[4, 4.5, 4.8].map((r) => (
                <button
                  key={r}
                  className="chip"
                  aria-pressed={draft.minRating === String(r)}
                  onClick={() => setDraft({ ...draft, minRating: draft.minRating === String(r) ? '' : String(r) })}
                >
                  {r}+ stars
                </button>
              ))}
            </div>
          </section>
        </div>
      </Sheet>
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * Map view.
 *
 * A schematic projection rather than a tile provider — it needs no API key and
 * still does the job a map does here: show where things are relative to each
 * other, and let you tap a price to jump to the listing.
 */
function MapView({
  results,
  bounds,
  active,
  onActivate,
  params,
}: {
  results: SearchResponse['results'];
  bounds: SearchResponse['bounds'];
  active: string | null;
  onActivate(id: string | null): void;
  params: Record<string, string>;
}) {
  const box = bounds ?? { north: 49, south: 25, east: -66, west: -125 };
  // Pad the box so pins never sit on the very edge.
  const padLat = Math.max(0.4, (box.north - box.south) * 0.12);
  const padLng = Math.max(0.4, (box.east - box.west) * 0.12);

  const project = (lat: number, lng: number) => ({
    left: `${((lng - (box.west - padLng)) / (box.east + padLng - (box.west - padLng))) * 100}%`,
    top: `${(1 - (lat - (box.south - padLat)) / (box.north + padLat - (box.south - padLat))) * 100}%`,
  });

  const activeResult = results.find((r) => r.property.id === active);

  return (
    <div className="stack stack-3">
      <div className="map" style={{ height: '62dvh', minHeight: 380 }}>
        {results.map((r) => {
          const pos = project(r.property.lat, r.property.lng);
          const price = r.quote?.available ? r.quote.averageNightly : r.property.baseNightlyRate;
          return (
            <button
              key={r.property.id}
              className="map-pin"
              style={pos}
              data-active={active === r.property.id}
              onClick={() => onActivate(active === r.property.id ? null : r.property.id)}
            >
              {money(price)}
            </button>
          );
        })}
      </div>

      {activeResult && (
        <div style={{ position: 'relative' }}>
          <button
            className="icon-btn"
            style={{ position: 'absolute', top: 4, right: 4, zIndex: 2, background: 'rgba(255,255,255,.9)' }}
            onClick={() => onActivate(null)}
            aria-label="Close preview"
          >
            <X size={18} />
          </button>
          <ListingCard
            property={activeResult.property}
            quote={activeResult.quote}
            dates={{ checkIn: params.checkIn, checkOut: params.checkOut }}
          />
        </div>
      )}
    </div>
  );
}
