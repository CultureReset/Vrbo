'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { dateRange, money, plural, statusBadgeClass, statusLabel } from '@/lib/format';
import { useSession } from '@/components/session';
import { Empty, Segmented, Spinner } from '@/components/ui';
import { Suitcase } from '@/components/icons';

type TripItem = {
  booking: {
    id: string;
    reference: string;
    status: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    total: number;
    currency: string;
    guests: { adults: number; children: number; infants: number; pets: number };
  };
  property: { id: string; title: string; city: string; region: string; photo: string | null } | null;
};

type TripsResponse = { upcoming: TripItem[]; past: TripItem[]; cancelled: TripItem[] };

export default function TripsPage() {
  const { user, loading: sessionLoading } = useSession();
  const [data, setData] = useState<TripsResponse | null>(null);
  const [tab, setTab] = useState<'upcoming' | 'past' | 'cancelled'>('upcoming');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    api
      .get<TripsResponse>('/bookings')
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [user]);

  if (sessionLoading || loading) return <Spinner label="Loading your trips…" />;

  if (!user) {
    return (
      <div className="container">
        <Empty
          icon={<Suitcase size={48} />}
          title="Sign in to see your trips"
          body="Your reservations, confirmation details and check-in instructions all live here."
          action={
            <Link href="/login?next=/trips" className="btn btn-primary">
              Sign in
            </Link>
          }
        />
      </div>
    );
  }

  const items = data?.[tab] ?? [];

  return (
    <div className="container stack stack-4">
      <h1 className="display t-2xl">Trips</h1>

      <Segmented
        options={[
          { value: 'upcoming', label: 'Upcoming', badge: data?.upcoming.length },
          { value: 'past', label: 'Past' },
          { value: 'cancelled', label: 'Cancelled' },
        ]}
        value={tab}
        onChange={(v) => setTab(v as typeof tab)}
      />

      {items.length === 0 ? (
        <Empty
          icon={<Suitcase size={48} />}
          title={tab === 'upcoming' ? 'No trips booked yet' : `No ${tab} trips`}
          body={tab === 'upcoming' ? 'When you book a stay it will appear here with everything you need for arrival.' : undefined}
          action={
            tab === 'upcoming' ? (
              <Link href="/search" className="btn btn-primary">
                Start searching
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="stack stack-3">
          {items.map(({ booking, property }) => (
            <Link key={booking.id} href={`/trips/${booking.id}`} className="card">
              <div className="row" style={{ gap: 0, alignItems: 'stretch' }}>
                {property?.photo && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={property.photo}
                    alt=""
                    style={{ width: 108, objectFit: 'cover', flexShrink: 0 }}
                  />
                )}
                <div className="card-pad grow stack stack-1">
                  <div className="row-between" style={{ alignItems: 'flex-start' }}>
                    <span className="t-xs muted">
                      {property ? `${property.city}, ${property.region}` : booking.reference}
                    </span>
                    <span className={statusBadgeClass(booking.status)}>{statusLabel(booking.status)}</span>
                  </div>
                  <div className="semibold clamp-2">{property?.title ?? 'Stay'}</div>
                  <div className="t-sm dim">
                    {dateRange(booking.checkIn, booking.checkOut)} · {plural(booking.nights, 'night')}
                  </div>
                  <div className="t-sm">
                    <span className="tabular semibold">{money(booking.total, booking.currency)}</span>
                    <span className="muted"> · {booking.reference}</span>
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
