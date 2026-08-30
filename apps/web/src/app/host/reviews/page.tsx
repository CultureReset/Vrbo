'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { usePartnerResource, useAction } from '@/lib/hooks';
import { useSession, withAccount } from '@/components/session';
import { longDate, plural, statusLabel } from '@/lib/format';
import { Alert, Avatar, Empty, Field, Sheet, Spinner, Stars } from '@/components/ui';
import { Star } from '@/components/icons';

type Row = {
  review: {
    id: string;
    overall: number;
    title: string | null;
    body: string;
    status: string;
    createdAt: string;
    publishedAt: string | null;
    response: string | null;
    categories: Record<string, number> | null;
  };
  property: { id: string; title: string } | null;
  booking: { reference: string; checkIn: string; nights: number } | null;
};

export default function HostReviewsPage() {
  const { activeAccount } = useSession();
  const { data, loading, reload } = usePartnerResource<Row[]>('/partner/reviews');
  const [replyTo, setReplyTo] = useState<Row | null>(null);
  const [response, setResponse] = useState('');

  const reply = useAction(async () => {
    if (!replyTo) return;
    await api.post(withAccount(`/partner/reviews/${replyTo.review.id}/respond`, activeAccount?.id), { response });
    setReplyTo(null);
    setResponse('');
    await reload();
  });

  if (loading) return <Spinner label="Loading reviews…" />;

  const published = (data ?? []).filter((r) => r.review.status === 'published');
  const average = published.length
    ? published.reduce((s, r) => s + r.review.overall, 0) / published.length
    : null;

  return (
    <div className="stack stack-4">
      <div className="row-between">
        <h1 className="display t-2xl">Reviews</h1>
        {average && (
          <span className="row" style={{ gap: 'var(--sp-2)' }}>
            <Star size={18} filled />
            <span className="strong tabular">{average.toFixed(2)}</span>
            <span className="muted t-sm">({published.length})</span>
          </span>
        )}
      </div>

      {reply.error && <Alert kind="error">{reply.error.message}</Alert>}

      {!data || data.length === 0 ? (
        <Empty
          icon={<Star size={44} />}
          title="No reviews yet"
          body="Guests can review once their stay is complete. Reviews stay hidden until both sides submit, or 14 days pass."
        />
      ) : (
        <div className="stack stack-3">
          {data.map((row) => (
            <article key={row.review.id} className="card card-pad stack stack-3">
              <div className="row-between" style={{ alignItems: 'flex-start' }}>
                <div className="row">
                  <Avatar name={row.property?.title ?? 'Listing'} size={40} />
                  <div>
                    <div className="semibold t-sm clamp-1">{row.property?.title}</div>
                    <div className="t-xs muted">
                      {row.booking ? `${row.booking.reference} · ${plural(row.booking.nights, 'night')}` : ''}
                    </div>
                  </div>
                </div>
                <span className={row.review.status === 'published' ? 'badge badge-ok' : 'badge badge-warn'}>
                  {statusLabel(row.review.status)}
                </span>
              </div>

              <Stars value={row.review.overall} size={16} />
              {row.review.title && <div className="semibold">{row.review.title}</div>}
              <p className="t-sm dim">{row.review.body}</p>

              {row.review.categories && (
                <div className="row-wrap t-xs muted">
                  {Object.entries(row.review.categories).map(([key, value]) => (
                    <span key={key}>
                      {key}: <span className="tabular semibold">{value}</span>
                    </span>
                  ))}
                </div>
              )}

              {row.review.response ? (
                <div className="panel">
                  <div className="t-xs uppercase muted">Your response</div>
                  <p className="t-sm dim">{row.review.response}</p>
                </div>
              ) : (
                <button
                  className="btn btn-secondary btn-sm"
                  style={{ width: 'fit-content' }}
                  onClick={() => {
                    setReplyTo(row);
                    setResponse('');
                  }}
                >
                  Respond publicly
                </button>
              )}

              {row.review.publishedAt && (
                <div className="t-xs muted">Published {longDate(row.review.publishedAt.slice(0, 10))}</div>
              )}
            </article>
          ))}
        </div>
      )}

      <Sheet
        open={Boolean(replyTo)}
        onClose={() => setReplyTo(null)}
        title="Respond to this review"
        footer={
          <button className="btn btn-primary btn-block" onClick={() => reply.run()} disabled={reply.busy || !response.trim()}>
            {reply.busy ? 'Posting…' : 'Post response'}
          </button>
        }
      >
        <div className="stack stack-3">
          {replyTo && (
            <div className="panel">
              <Stars value={replyTo.review.overall} />
              <p className="t-sm dim" style={{ marginTop: 'var(--sp-2)' }}>
                {replyTo.review.body}
              </p>
            </div>
          )}
          <Field label="Your response" hint="Public, and permanent. One response per review.">
            <textarea className="textarea" value={response} onChange={(e) => setResponse(e.target.value)} />
          </Field>
        </div>
      </Sheet>
    </div>
  );
}
