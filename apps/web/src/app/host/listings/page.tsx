'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { usePartnerResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { money, plural, statusBadgeClass, statusLabel } from '@/lib/format';
import { Alert, Empty, Spinner } from '@/components/ui';
import { Building, Plus } from '@/components/icons';

type Row = {
  property: {
    id: string;
    title: string;
    reference: string;
    status: string;
    city: string;
    region: string;
    bedrooms: number;
    maxGuests: number;
    baseNightlyRate: number;
    currency: string;
    ratingAvg: number | null;
    ratingCount: number;
    instantBook: boolean;
  };
  photo: string | null;
  upcoming: number;
  pending: number;
};

export default function ListingsPage() {
  const router = useRouter();
  const { activeAccount } = useSession();
  const { data, loading, reload } = usePartnerResource<Row[]>('/partner/properties');

  const create = useAction(async () => {
    const property = await api.post<{ id: string }>(withAccount('/partner/properties', activeAccount?.id), {
      accountId: activeAccount?.id,
    });
    await reload();
    router.push(`/host/listings/${property.id}`);
  });

  if (loading) return <Spinner label="Loading listings…" />;

  return (
    <div className="stack stack-4">
      <div className="row-between">
        <h1 className="display t-2xl">Listings</h1>
        <button className="btn btn-primary btn-sm" onClick={() => create.run()} disabled={create.busy}>
          <Plus size={16} /> New listing
        </button>
      </div>

      {create.error && <Alert kind="error">{create.error.message}</Alert>}

      {!data || data.length === 0 ? (
        <Empty
          icon={<Building size={44} />}
          title="No listings yet"
          body="Create your first listing and walk through the setup steps."
          action={
            <button className="btn btn-primary" onClick={() => create.run()}>
              Create a listing
            </button>
          }
        />
      ) : (
        <div className="stack stack-3">
          {data.map(({ property, photo, upcoming, pending }) => (
            <Link key={property.id} href={`/host/listings/${property.id}`} className="card">
              <div className="row" style={{ gap: 0, alignItems: 'stretch' }}>
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo} alt="" style={{ width: 112, objectFit: 'cover', flexShrink: 0 }} />
                ) : (
                  <div style={{ width: 112, background: 'var(--ink-100)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                    <Building size={22} />
                  </div>
                )}

                <div className="card-pad grow stack stack-1" style={{ minWidth: 0 }}>
                  <div className="row-between" style={{ alignItems: 'flex-start' }}>
                    <span className="t-xs muted tabular">{property.reference}</span>
                    <span className={statusBadgeClass(property.status)}>{statusLabel(property.status)}</span>
                  </div>

                  <span className="semibold clamp-1">{property.title}</span>
                  <span className="t-sm muted clamp-1">
                    {property.city ? `${property.city}, ${property.region}` : 'Location not set'} ·{' '}
                    {plural(property.bedrooms, 'bedroom')} · sleeps {property.maxGuests}
                  </span>

                  <div className="row-wrap t-sm" style={{ marginTop: 2 }}>
                    <span className="tabular semibold">
                      {property.baseNightlyRate > 0 ? `${money(property.baseNightlyRate, property.currency)}/night` : 'No rate set'}
                    </span>
                    {property.ratingAvg && (
                      <span className="muted">
                        ★ {property.ratingAvg.toFixed(1)} ({property.ratingCount})
                      </span>
                    )}
                    {upcoming > 0 && <span className="badge badge-info">{upcoming} upcoming</span>}
                    {pending > 0 && <span className="badge badge-warn">{pending} pending</span>}
                    {property.instantBook && <span className="badge badge-ok">Instant Book</span>}
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
