import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { serverFetch, qs } from '@/lib/api';
import { longDate, money, plural, propertyMeta, titleCase } from '@/lib/format';
import { BookingPanel } from './booking-panel';
import { Gallery } from './gallery';
import { Rating, Stars, Avatar } from '@/components/ui';
import { amenityIcon, Bed, Check, Clock, MapPin, Shield, Star, Users, X } from '@/components/icons';
import type { PropertySummary } from '@/components/listing-card';

export type PropertyDetail = {
  property: {
    id: string;
    accountId: string;
    title: string;
    headline: string | null;
    description: string;
    propertyType: string;
    status: string;
    ratingAvg: number | null;
    ratingCount: number;
    maxGuests: number;
    bedrooms: number;
    beds: number;
    bathrooms: number;
    sizeSqft: number | null;
    city: string;
    region: string;
    country: string;
    lat: number;
    lng: number;
    currency: string;
    baseNightlyRate: number;
    cleaningFee: number;
    securityDeposit: number;
    instantBook: boolean;
  };
  photos: { id: string; url: string; caption: string | null; room: string | null }[];
  amenities: { id: string; code: string; label: string; category: string; note: string | null }[];
  bedroomConfig: { id: string; name: string; beds: { type: string; count: number }[] }[];
  houseRules: {
    checkInFrom: string;
    checkInTo: string;
    checkOutBy: string;
    petsAllowed: boolean;
    petFee: number;
    maxPets: number;
    smokingAllowed: boolean;
    eventsAllowed: boolean;
    minimumAge: number | null;
    additionalRules: string | null;
  } | null;
  stayRule: { minNights: number; maxNights: number; advanceNoticeDays: number } | null;
  cancellationPolicy: {
    label: string;
    description: string;
    tiers: { daysBeforeCheckIn: number; refundPct: number; label: string }[];
  } | null;
  host: {
    accountId: string;
    displayName: string;
    type: string;
    memberSince: string;
    listingCount: number;
    owner: { firstName: string; lastInitial: string; avatarUrl: string | null; identityVerified: boolean } | null;
  };
  reviews: {
    average: number | null;
    count: number;
    categories: Record<string, number> | null;
    distribution: Record<string, number>;
    recent: {
      id: string;
      overall: number;
      title: string | null;
      body: string;
      publishedAt: string | null;
      stayLabel: string | null;
      response: string | null;
      author: { firstName: string; lastInitial: string; avatarUrl: string | null } | null;
    }[];
  };
  quote: unknown;
  savedIn: string[];
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const detail = await serverFetch<PropertyDetail>(`/properties/${id}`);
  if (!detail) return { title: 'Listing not found' };

  return {
    title: detail.property.title,
    description: detail.property.description.slice(0, 160),
    openGraph: {
      title: detail.property.title,
      description: detail.property.headline ?? detail.property.description.slice(0, 160),
      images: detail.photos[0] ? [detail.photos[0].url] : [],
    },
  };
}

const CATEGORY_LABELS: Record<string, string> = {
  cleanliness: 'Cleanliness',
  accuracy: 'Accuracy',
  checkIn: 'Check-in',
  communication: 'Communication',
  location: 'Location',
  value: 'Value',
};

export default async function StayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const search = await searchParams;

  const [detail, related] = await Promise.all([
    serverFetch<PropertyDetail>(`/properties/${id}${qs(search)}`),
    serverFetch<PropertySummary[]>(`/properties/${id}/related`),
  ]);

  if (!detail) notFound();

  const { property, photos, amenities, bedroomConfig, houseRules, host, reviews, cancellationPolicy } = detail;

  // Amenities grouped by category, popular first — the order guests scan in.
  const byCategory = amenities.reduce<Record<string, typeof amenities>>((acc, a) => {
    (acc[a.category] ??= []).push(a);
    return acc;
  }, {});
  const categoryOrder = ['popular', 'kitchen', 'outdoor', 'entertainment', 'bathroom', 'bedroom', 'parking', 'family', 'workspace', 'accessibility', 'safety', 'location'];

  return (
    <div className="container stack stack-6" style={{ paddingBottom: 120 }}>
      <Gallery photos={photos} title={property.title} />

      <div style={{ display: 'grid', gap: 'var(--sp-8)', gridTemplateColumns: '1fr' }} className="stay-layout">
        {/* --- Main column ---------------------------------------------- */}
        <div className="stack stack-6">
          <header className="stack stack-2">
            <h1 className="display t-2xl">{property.title}</h1>
            <div className="row-wrap t-sm">
              <Rating value={reviews.average} count={reviews.count} size={15} />
              <span className="muted">·</span>
              <span className="row" style={{ gap: 4 }}>
                <MapPin size={15} />
                {property.city}, {property.region}
              </span>
              {property.instantBook && (
                <>
                  <span className="muted">·</span>
                  <span className="badge badge-ok">Instant Book</span>
                </>
              )}
            </div>
            {property.headline && <p className="dim">{property.headline}</p>}
          </header>

          <div className="row-wrap" style={{ gap: 'var(--sp-4)' }}>
            <Fact icon={<Users size={18} />} label={plural(property.maxGuests, 'guest')} />
            <Fact icon={<Bed size={18} />} label={`${plural(property.bedrooms, 'bedroom')} · ${plural(property.beds, 'bed')}`} />
            <Fact icon={<Check size={18} />} label={`${property.bathrooms} bath`} />
            {property.sizeSqft && <Fact icon={<MapPin size={18} />} label={`${property.sizeSqft.toLocaleString()} sq ft`} />}
          </div>

          {/* --- Host ---------------------------------------------------- */}
          <section className="card card-pad row" style={{ gap: 'var(--sp-4)' }}>
            <Avatar src={host.owner?.avatarUrl} name={host.displayName} size={48} />
            <div className="grow">
              <div className="semibold">Hosted by {host.displayName}</div>
              <div className="t-sm muted">
                {titleCase(host.type)} · {plural(host.listingCount, 'listing')}
                {host.owner?.identityVerified && ' · Identity verified'}
              </div>
            </div>
          </section>

          {/* --- Description --------------------------------------------- */}
          <section className="section">
            <h2 className="t-xl display" style={{ marginBottom: 'var(--sp-3)' }}>
              About this place
            </h2>
            <div className="stack stack-3">
              {property.description.split('\n\n').map((para, i) => (
                <p key={i} className="dim" style={{ lineHeight: 1.65 }}>
                  {para}
                </p>
              ))}
            </div>
          </section>

          {/* --- Sleeping arrangements ----------------------------------- */}
          {bedroomConfig.length > 0 && (
            <section className="section">
              <h2 className="t-xl display" style={{ marginBottom: 'var(--sp-4)' }}>
                Where you&apos;ll sleep
              </h2>
              <div className="rail">
                {bedroomConfig.map((room) => (
                  <div key={room.id} className="card card-pad" style={{ width: 180 }}>
                    <Bed size={22} />
                    <div className="semibold" style={{ marginTop: 'var(--sp-2)' }}>
                      {room.name}
                    </div>
                    <div className="t-sm muted">
                      {room.beds.map((b) => `${b.count} ${b.type.replace(/_/g, ' ')}`).join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* --- Amenities ------------------------------------------------ */}
          <section className="section">
            <h2 className="t-xl display" style={{ marginBottom: 'var(--sp-4)' }}>
              What this place offers
            </h2>
            <div className="stack stack-6">
              {categoryOrder
                .filter((c) => byCategory[c]?.length)
                .map((category) => (
                  <div key={category}>
                    <h3 className="uppercase muted" style={{ marginBottom: 'var(--sp-3)' }}>
                      {titleCase(category)}
                    </h3>
                    <div className="grid grid-2" style={{ gap: 'var(--sp-3)' }}>
                      {byCategory[category].map((a) => (
                        <div key={a.id} className="row t-sm">
                          <span className="muted">{amenityIcon(a.code)}</span>
                          <span>{a.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          </section>

          {/* --- Reviews -------------------------------------------------- */}
          <section className="section">
            <h2 className="t-xl display row" style={{ marginBottom: 'var(--sp-4)', gap: 'var(--sp-2)' }}>
              <Star size={20} filled />
              {reviews.average ? `${reviews.average.toFixed(1)} · ${plural(reviews.count, 'review')}` : 'No reviews yet'}
            </h2>

            {reviews.categories && (
              <div className="grid grid-2" style={{ gap: 'var(--sp-3)', marginBottom: 'var(--sp-6)' }}>
                {Object.entries(reviews.categories).map(([key, value]) => (
                  <div key={key} className="row-between">
                    <span className="t-sm">{CATEGORY_LABELS[key] ?? titleCase(key)}</span>
                    <span className="row" style={{ gap: 'var(--sp-2)' }}>
                      <span className="progress" style={{ width: 96 }}>
                        <span className="progress-fill" style={{ width: `${(value / 5) * 100}%` }} />
                      </span>
                      <span className="t-sm tabular semibold" style={{ width: 26 }}>
                        {value.toFixed(1)}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-2">
              {reviews.recent.slice(0, 6).map((review) => (
                <article key={review.id} className="stack stack-2">
                  <div className="row">
                    <Avatar src={review.author?.avatarUrl} name={review.author?.firstName ?? 'Guest'} size={36} />
                    <div>
                      <div className="semibold t-sm">
                        {review.author?.firstName} {review.author?.lastInitial}
                      </div>
                      <div className="t-xs muted">{review.stayLabel}</div>
                    </div>
                  </div>
                  <Stars value={review.overall} />
                  {review.title && <div className="semibold t-sm">{review.title}</div>}
                  <p className="t-sm dim clamp-3">{review.body}</p>
                  {review.response && (
                    <div className="panel t-sm" style={{ marginTop: 'var(--sp-1)' }}>
                      <div className="semibold t-xs">Response from {host.displayName}</div>
                      <p className="dim clamp-2">{review.response}</p>
                    </div>
                  )}
                </article>
              ))}
            </div>

            {reviews.count === 0 && (
              <p className="muted t-sm">This place is new to the platform. Be the first to stay and review.</p>
            )}
          </section>

          {/* --- Location ------------------------------------------------- */}
          <section className="section">
            <h2 className="t-xl display" style={{ marginBottom: 'var(--sp-3)' }}>
              Where you&apos;ll be
            </h2>
            <p className="dim t-sm" style={{ marginBottom: 'var(--sp-3)' }}>
              {property.city}, {property.region}, {property.country}. The exact address is shared once your
              booking is confirmed.
            </p>
            <div className="map" style={{ height: 240 }}>
              <span className="map-pin" style={{ left: '50%', top: '50%' }} data-active="true">
                {property.city}
              </span>
            </div>
          </section>

          {/* --- Rules & policies ----------------------------------------- */}
          <section className="section">
            <h2 className="t-xl display" style={{ marginBottom: 'var(--sp-4)' }}>
              Things to know
            </h2>
            <div className="grid grid-2" style={{ gap: 'var(--sp-6)' }}>
              <div className="stack stack-3">
                <h3 className="semibold">House rules</h3>
                {houseRules && (
                  <ul className="stack stack-2 t-sm dim">
                    <li className="row">
                      <Clock size={16} /> Check-in {houseRules.checkInFrom}–{houseRules.checkInTo}
                    </li>
                    <li className="row">
                      <Clock size={16} /> Check-out by {houseRules.checkOutBy}
                    </li>
                    <li className="row">
                      {houseRules.petsAllowed ? <Check size={16} /> : <X size={16} />}
                      {houseRules.petsAllowed
                        ? `Pets allowed (up to ${houseRules.maxPets}, ${money(houseRules.petFee)} each)`
                        : 'No pets'}
                    </li>
                    <li className="row">
                      {houseRules.smokingAllowed ? <Check size={16} /> : <X size={16} />}
                      {houseRules.smokingAllowed ? 'Smoking allowed' : 'No smoking'}
                    </li>
                    <li className="row">
                      {houseRules.eventsAllowed ? <Check size={16} /> : <X size={16} />}
                      {houseRules.eventsAllowed ? 'Events allowed' : 'No parties or events'}
                    </li>
                    {houseRules.minimumAge && (
                      <li className="row">
                        <Users size={16} /> Primary guest must be {houseRules.minimumAge}+
                      </li>
                    )}
                  </ul>
                )}
                {houseRules?.additionalRules && (
                  <p className="t-sm dim" style={{ fontStyle: 'italic' }}>
                    {houseRules.additionalRules}
                  </p>
                )}
              </div>

              <div className="stack stack-3">
                <h3 className="semibold row" style={{ gap: 'var(--sp-2)' }}>
                  <Shield size={18} /> Cancellation — {cancellationPolicy?.label}
                </h3>
                <p className="t-sm dim">{cancellationPolicy?.description}</p>
                <ul className="stack stack-2">
                  {cancellationPolicy?.tiers.map((tier) => (
                    <li key={tier.daysBeforeCheckIn} className="row-between t-sm">
                      <span className="dim">{tier.label}</span>
                      <span className="semibold">{tier.refundPct}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </div>

        {/* --- Booking panel (desktop sticky, mobile bottom bar) --------- */}
        <BookingPanel
          propertyId={property.id}
          currency={property.currency}
          baseRate={property.baseNightlyRate}
          maxGuests={property.maxGuests}
          instantBook={property.instantBook}
          minNights={detail.stayRule?.minNights ?? 1}
          petsAllowed={houseRules?.petsAllowed ?? false}
          ratingAvg={reviews.average}
          ratingCount={reviews.count}
          initialCheckIn={search.checkIn ?? ''}
          initialCheckOut={search.checkOut ?? ''}
          initialAdults={Number(search.adults ?? 2)}
        />
      </div>

      {/* --- More from this host ----------------------------------------- */}
      {related && related.length > 0 && (
        <section className="stack stack-4">
          <h2 className="t-xl display">More from {host.displayName}</h2>
          <div className="grid grid-cards">
            {related.slice(0, 3).map((p) => (
              <Link key={p.id} href={`/stays/${p.id}`}>
                <div className="listing-media">
                  {p.photos[0] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photos[0].url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  )}
                </div>
                <div className="listing-body stack stack-1">
                  <div className="row-between">
                    <span className="t-sm muted">
                      {p.city}, {p.region}
                    </span>
                    <Rating value={p.ratingAvg} count={p.ratingCount} />
                  </div>
                  <h3 className="listing-title clamp-1">{p.title}</h3>
                  <p className="t-sm muted">{propertyMeta(p)}</p>
                  <p className="t-sm">
                    <span className="strong">{money(p.baseNightlyRate, p.currency)}</span>
                    <span className="muted"> night</span>
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Fact({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <span className="row t-sm" style={{ gap: 'var(--sp-2)' }}>
      <span className="muted">{icon}</span>
      {label}
    </span>
  );
}
