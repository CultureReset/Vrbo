'use client';

/**
 * Search-result card.
 *
 * The image is a snap rail rather than a single photo: swiping through photos
 * without leaving the results list is the single biggest difference between a
 * usable mobile marketplace and a frustrating one.
 */

import Link from 'next/link';
import { useState } from 'react';
import { api, qs } from '@/lib/api';
import { money, propertyMeta } from '@/lib/format';
import { useSession } from './session';
import { Heart } from './icons';
import { Rating } from './ui';

export type PropertySummary = {
  id: string;
  title: string;
  propertyType: string;
  city: string;
  region: string;
  country: string;
  lat: number;
  lng: number;
  maxGuests: number;
  bedrooms: number;
  bathrooms: number;
  ratingAvg: number | null;
  ratingCount: number;
  instantBook: boolean;
  photos: { url: string; caption: string | null }[];
  amenityCodes: string[];
  baseNightlyRate: number;
  currency: string;
};

export type QuoteSummary = {
  nights: number;
  averageNightly: number;
  total: number;
  currency: string;
  available: boolean;
  reason: string | null;
};

export function ListingCard({
  property,
  quote,
  saved: initialSaved = false,
  dates,
  guests,
}: {
  property: PropertySummary;
  quote?: QuoteSummary | null;
  saved?: boolean;
  dates?: { checkIn?: string; checkOut?: string };
  guests?: number;
}) {
  const { user } = useSession();
  const [saved, setSaved] = useState(initialSaved);
  const [index, setIndex] = useState(0);

  const photos = property.photos.length > 0 ? property.photos.slice(0, 6) : [{ url: '', caption: null }];

  const href = `/stays/${property.id}${qs({
    checkIn: dates?.checkIn,
    checkOut: dates?.checkOut,
    adults: guests,
  })}`;

  async function toggleSave(e: React.MouseEvent) {
    // The heart sits inside the card link, so stop the navigation.
    e.preventDefault();
    e.stopPropagation();

    if (!user) {
      window.location.href = `/login?next=${encodeURIComponent(href)}`;
      return;
    }

    // Optimistic: the heart must feel instant, and a failure just reverts.
    setSaved((v) => !v);
    try {
      const res = await api.post<{ saved: boolean }>('/wishlists/toggle', { propertyId: property.id });
      setSaved(res.saved);
    } catch {
      setSaved((v) => !v);
    }
  }

  return (
    <article className="listing-card">
      <div className="listing-media">
        <div
          className="rail"
          style={{ margin: 0, padding: 0, gap: 0, height: '100%' }}
          onScroll={(e) => {
            const el = e.currentTarget;
            setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
          }}
        >
          {photos.map((photo, i) => (
            <div key={i} style={{ width: '100%', height: '100%', flex: '0 0 100%' }}>
              {photo.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photo.url}
                  alt={photo.caption ?? property.title}
                  loading={i === 0 ? 'eager' : 'lazy'}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <div style={{ width: '100%', height: '100%', background: 'var(--ink-100)' }} />
              )}
            </div>
          ))}
        </div>

        <button
          className="save-btn"
          data-saved={saved}
          onClick={toggleSave}
          aria-label={saved ? `Remove ${property.title} from saved` : `Save ${property.title}`}
          aria-pressed={saved}
        >
          <Heart size={18} filled={saved} />
        </button>

        {photos.length > 1 && (
          <div
            style={{
              position: 'absolute',
              bottom: 8,
              left: 0,
              right: 0,
              display: 'flex',
              justifyContent: 'center',
              gap: 4,
            }}
            aria-hidden
          >
            {photos.map((_, i) => (
              <span
                key={i}
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: i === index ? '#fff' : 'rgba(255,255,255,.55)',
                  transition: 'background .2s',
                }}
              />
            ))}
          </div>
        )}

        {property.instantBook && (
          <span
            className="badge badge-ok"
            style={{ position: 'absolute', top: 8, left: 8, background: 'rgba(255,255,255,.94)' }}
          >
            Instant Book
          </span>
        )}
      </div>

      <Link href={href} className="listing-body stack stack-1">
        <div className="row-between" style={{ alignItems: 'flex-start', gap: 'var(--sp-2)' }}>
          <span className="t-sm muted">
            {property.city}, {property.region}
          </span>
          <Rating value={property.ratingAvg} count={property.ratingCount} />
        </div>

        <h3 className="listing-title clamp-1">{property.title}</h3>
        <p className="t-sm muted clamp-1">{propertyMeta(property)}</p>

        <p className="t-sm" style={{ marginTop: 2 }}>
          {quote && quote.available ? (
            <>
              <span className="strong">{money(quote.averageNightly, quote.currency)}</span>
              <span className="muted"> night · </span>
              <span className="dim">{money(quote.total, quote.currency)} total</span>
            </>
          ) : quote && !quote.available ? (
            <span className="muted">Not available for these dates</span>
          ) : (
            <>
              <span className="strong">{money(property.baseNightlyRate, property.currency)}</span>
              <span className="muted"> night</span>
            </>
          )}
        </p>
      </Link>
    </article>
  );
}
