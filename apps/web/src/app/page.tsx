import Link from 'next/link';
import { serverFetch } from '@/lib/api';
import { money } from '@/lib/format';
import { SearchBar } from '@/components/search-bar';
import { ListingCard, type PropertySummary } from '@/components/listing-card';
import { Shield, Home as HomeIcon, Sparkle, Star } from '@/components/icons';

type Destination = {
  city: string;
  region: string;
  country: string;
  listings: number;
  fromRate: number;
  photo: string | null;
};

type SearchResponse = { results: { property: PropertySummary }[] };

export default async function HomePage() {
  // Both are public and cacheable; a stale-by-a-minute home page is fine.
  const [destinations, featured] = await Promise.all([
    serverFetch<Destination[]>('/destinations?limit=8', { revalidate: 60 }),
    serverFetch<SearchResponse>('/search?pageSize=6&sort=rating_desc', { revalidate: 60 }),
  ]);

  return (
    <div className="container stack stack-8">
      {/* --- Hero --------------------------------------------------------- */}
      <section className="stack stack-4" style={{ paddingTop: 'var(--sp-2)' }}>
        <div className="stack stack-2">
          <h1 className="display t-2xl" style={{ maxWidth: 620 }}>
            Whole homes. No shared spaces. Just yours.
          </h1>
          <p className="dim" style={{ maxWidth: 560 }}>
            Every stay here is an entire place — the kitchen, the yard, the keys. Search cabins, beach
            houses, condos and villas from hosts who answer.
          </p>
        </div>

        <SearchBar />

        <div className="row-wrap t-sm muted">
          <span className="row" style={{ gap: 6 }}>
            <Shield size={16} /> Book with confidence
          </span>
          <span className="row" style={{ gap: 6 }}>
            <HomeIcon size={16} /> Entire places only
          </span>
          <span className="row" style={{ gap: 6 }}>
            <Star size={16} filled /> Reviews from real stays
          </span>
        </div>
      </section>

      {/* --- Destinations ------------------------------------------------- */}
      {destinations && destinations.length > 0 && (
        <section className="stack stack-4">
          <div className="row-between">
            <h2 className="t-xl display">Popular destinations</h2>
            <Link href="/search" className="t-sm semibold" style={{ color: 'var(--blue-700)' }}>
              See all
            </Link>
          </div>

          <div className="rail">
            {destinations.map((d) => (
              <Link
                key={`${d.city}-${d.region}`}
                href={`/search?q=${encodeURIComponent(d.city)}`}
                style={{ width: 172 }}
              >
                <div
                  style={{
                    aspectRatio: '3 / 4',
                    borderRadius: 'var(--r-lg)',
                    overflow: 'hidden',
                    background: 'var(--ink-100)',
                    position: 'relative',
                  }}
                >
                  {d.photo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={d.photo} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  )}
                  <div
                    style={{
                      position: 'absolute',
                      inset: 'auto 0 0 0',
                      padding: 'var(--sp-3)',
                      background: 'linear-gradient(transparent, rgba(16,22,29,.8))',
                      color: '#fff',
                    }}
                  >
                    <div className="semibold">{d.city}</div>
                    <div className="t-xs" style={{ opacity: 0.85 }}>
                      {d.region} · from {money(d.fromRate)}
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* --- Featured ----------------------------------------------------- */}
      {featured && featured.results.length > 0 && (
        <section className="stack stack-4">
          <div className="row-between">
            <h2 className="t-xl display">Guest favourites</h2>
            <Link href="/search?sort=rating_desc" className="t-sm semibold" style={{ color: 'var(--blue-700)' }}>
              See all
            </Link>
          </div>

          <div className="grid grid-cards">
            {featured.results.map((r) => (
              <ListingCard key={r.property.id} property={r.property} />
            ))}
          </div>
        </section>
      )}

      {/* --- Host CTA ------------------------------------------------------ */}
      <section className="card card-pad" style={{ background: 'var(--blue-050)', borderColor: 'var(--blue-100)' }}>
        <div className="stack stack-3">
          <span className="badge badge-info row" style={{ width: 'fit-content' }}>
            <Sparkle size={14} /> For owners &amp; property managers
          </span>
          <h2 className="t-xl display">Your place, your rules, your calendar.</h2>
          <p className="dim" style={{ maxWidth: 560 }}>
            List in about ten minutes. Set seasonal rates, minimum stays and house rules, sync the
            calendar you already keep elsewhere, and get paid the day after each guest arrives.
          </p>
          <div className="row-wrap">
            <Link href="/host/onboarding" className="btn btn-primary">
              List your property
            </Link>
            <Link href="/host" className="btn btn-secondary">
              Host dashboard
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
