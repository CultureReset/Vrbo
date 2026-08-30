'use client';

import { useState } from 'react';
import Link from 'next/link';
import { qs } from '@/lib/api';
import { usePartnerResource } from '@/lib/hooks';
import { dateRange, money, plural, statusBadgeClass, statusLabel } from '@/lib/format';
import { Alert, Empty, Segmented, Spinner } from '@/components/ui';
import { Search, Suitcase } from '@/components/icons';

type Row = {
  booking: {
    id: string;
    reference: string;
    status: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    total: number;
    hostPayout: number;
    currency: string;
    source: string;
    guests: { adults: number; children: number; infants: number; pets: number };
  };
  property: { id: string; title: string; reference: string } | null;
  guest: { firstName: string; lastName: string; email: string | null } | null;
};

type Response = { items: Row[]; total: number; page: number; pageSize: number };

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'pending', label: 'Requests' },
  { value: 'confirmed,checked_in', label: 'Upcoming' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled,declined,expired', label: 'Cancelled' },
];

export default function ReservationsPage() {
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);

  const { data, loading } = usePartnerResource<Response>(
    `/partner/reservations${qs({ status, q: query || undefined, page, pageSize: 25 })}`,
  );

  return (
    <div className="stack stack-4">
      <h1 className="display t-2xl">Reservations</h1>

      <Segmented
        options={FILTERS.map((f) => ({ value: f.value, label: f.label }))}
        value={status}
        onChange={(v) => {
          setStatus(v);
          setPage(1);
        }}
      />

      <div className="row">
        <span className="muted">
          <Search size={18} />
        </span>
        <input
          className="input"
          placeholder="Search by confirmation code"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
      </div>

      {loading ? (
        <Spinner />
      ) : !data || data.items.length === 0 ? (
        <Empty icon={<Suitcase size={44} />} title="No reservations match" body="Try a different filter or clear the search." />
      ) : (
        <>
          <p className="t-sm muted">{plural(data.total, 'reservation')}</p>

          {/* Phone: cards. Desktop: a table. Same data, different density. */}
          <div className="stack stack-2 hide-desktop">
            {data.items.map(({ booking, property, guest }) => (
              <Link key={booking.id} href={`/host/reservations/${booking.id}`} className="card card-pad stack stack-1">
                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                  <span className="semibold">{guest ? `${guest.firstName} ${guest.lastName}` : booking.reference}</span>
                  <span className={statusBadgeClass(booking.status)}>{statusLabel(booking.status)}</span>
                </div>
                <span className="t-sm muted clamp-1">{property?.title}</span>
                <span className="t-sm dim">
                  {dateRange(booking.checkIn, booking.checkOut)} · {plural(booking.nights, 'night')}
                </span>
                <span className="t-sm">
                  <span className="tabular semibold">{money(booking.total, booking.currency)}</span>
                  <span className="muted"> · you earn {money(booking.hostPayout, booking.currency)}</span>
                </span>
              </Link>
            ))}
          </div>

          <div className="card table-wrap hide-mobile">
            <table className="table">
              <thead>
                <tr>
                  <th>Guest</th>
                  <th>Listing</th>
                  <th>Dates</th>
                  <th>Guests</th>
                  <th>Total</th>
                  <th>You earn</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map(({ booking, property, guest }) => (
                  <tr key={booking.id}>
                    <td>
                      <Link href={`/host/reservations/${booking.id}`} className="semibold" style={{ color: 'var(--blue-700)' }}>
                        {guest ? `${guest.firstName} ${guest.lastName}` : 'Guest'}
                      </Link>
                      <div className="t-xs muted tabular">{booking.reference}</div>
                    </td>
                    <td className="t-sm">{property?.title}</td>
                    <td className="t-sm">
                      {dateRange(booking.checkIn, booking.checkOut)}
                      <div className="t-xs muted">{plural(booking.nights, 'night')}</div>
                    </td>
                    <td className="tabular">{booking.guests.adults + booking.guests.children}</td>
                    <td className="tabular">{money(booking.total, booking.currency)}</td>
                    <td className="tabular">{money(booking.hostPayout, booking.currency)}</td>
                    <td>
                      <span className={statusBadgeClass(booking.status)}>{statusLabel(booking.status)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.total > data.pageSize && (
            <div className="row-between">
              <button className="btn btn-secondary btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <span className="t-sm muted">
                Page {page} of {Math.ceil(data.total / data.pageSize)}
              </span>
              <button
                className="btn btn-secondary btn-sm"
                disabled={page >= Math.ceil(data.total / data.pageSize)}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
