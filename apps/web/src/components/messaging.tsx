'use client';

/**
 * Inbox and thread.
 *
 * One implementation serves both sides of the marketplace; only the endpoint
 * prefix differs (`/inbox` for travelers, `/partner/inbox` for hosts). The API
 * already decides which side the caller is on and returns the right unread
 * counter and counterparty, so this component never has to know.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { Avatar, Empty, Spinner } from './ui';
import { Chat, Send } from './icons';

export type InboxItem = {
  conversation: {
    id: string;
    lastMessageAt: string;
    lastMessagePreview: string;
    travelerUnread: number;
    hostUnread: number;
  };
  title: string;
  subtitle: string;
  photo: string | null;
  unread: number;
};

export type ThreadView = {
  conversation: { id: string; subject: string };
  messages: {
    id: string;
    senderId: string;
    senderRole: 'traveler' | 'host' | 'system';
    body: string;
    systemEvent: string | null;
    createdAt: string;
  }[];
  property: { id: string; title: string; photo: string | null; city: string; region: string };
  counterparty: { name: string; avatarUrl: string | null; subtitle: string };
  booking: { id: string; reference: string; status: string; checkIn: string; checkOut: string } | null;
  viewerSide: 'traveler' | 'host';
};

export function InboxList({ basePath, apiPrefix }: { basePath: string; apiPrefix: string }) {
  const [items, setItems] = useState<InboxItem[] | null>(null);

  useEffect(() => {
    api
      .get<InboxItem[]>(`${apiPrefix}/inbox`)
      .then(setItems)
      .catch(() => setItems([]));
  }, [apiPrefix]);

  if (!items) return <Spinner label="Loading messages…" />;

  if (items.length === 0) {
    return (
      <Empty
        icon={<Chat size={48} />}
        title="No messages yet"
        body="Conversations with hosts and guests appear here, alongside the booking they relate to."
      />
    );
  }

  return (
    <div className="stack stack-1">
      {items.map((item) => (
        <Link
          key={item.conversation.id}
          href={`${basePath}/${item.conversation.id}`}
          className="card row"
          style={{ padding: 'var(--sp-3)', gap: 'var(--sp-3)', alignItems: 'flex-start' }}
        >
          {item.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.photo}
              alt=""
              style={{ width: 52, height: 52, borderRadius: 'var(--r-md)', objectFit: 'cover', flexShrink: 0 }}
            />
          ) : (
            <Avatar name={item.title} size={52} />
          )}

          <div className="grow" style={{ minWidth: 0 }}>
            <div className="row-between">
              <span className={item.unread > 0 ? 'strong' : 'semibold'}>{item.title}</span>
              <span className="t-xs muted">{timeAgo(item.conversation.lastMessageAt)}</span>
            </div>
            <p className={`t-sm clamp-2 ${item.unread > 0 ? '' : 'muted'}`} style={{ marginTop: 2 }}>
              {item.conversation.lastMessagePreview || 'No messages yet'}
            </p>
          </div>

          {item.unread > 0 && (
            <span className="badge badge-accent" style={{ flexShrink: 0 }}>
              {item.unread}
            </span>
          )}
        </Link>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------

export function Thread({
  conversationId,
  apiPrefix,
  backHref,
}: {
  conversationId: string;
  apiPrefix: string;
  backHref: string;
}) {
  const [thread, setThread] = useState<ThreadView | null>(null);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setThread(await api.get<ThreadView>(`${apiPrefix}/conversations/${conversationId}`));
  }, [apiPrefix, conversationId]);

  useEffect(() => {
    void load().catch(() => setThread(null));
  }, [load]);

  // Keep the newest message in view, the way a chat is expected to behave.
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [thread?.messages.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      await api.post(`${apiPrefix}/conversations/${conversationId}/messages`, { body: body.trim() });
      setBody('');
      await load();
    } finally {
      setSending(false);
    }
  }

  if (!thread) return <Spinner label="Loading conversation…" />;

  const mySide = thread.viewerSide;

  return (
    <div className="stack stack-4">
      <Link href={backHref} className="t-sm muted">
        ← Inbox
      </Link>

      {/* Context header: who, which property, which booking. */}
      <div className="card card-pad row" style={{ gap: 'var(--sp-3)' }}>
        {thread.property.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thread.property.photo}
            alt=""
            style={{ width: 48, height: 48, borderRadius: 'var(--r-md)', objectFit: 'cover' }}
          />
        ) : (
          <Avatar name={thread.counterparty.name} size={48} />
        )}
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="semibold">{thread.counterparty.name}</div>
          <div className="t-xs muted clamp-1">{thread.counterparty.subtitle}</div>
        </div>
        <Link href={`/stays/${thread.property.id}`} className="btn btn-ghost btn-sm hide-mobile">
          View listing
        </Link>
      </div>

      {thread.booking && (
        <Link
          href={mySide === 'host' ? `/host/reservations/${thread.booking.id}` : `/trips/${thread.booking.id}`}
          className="panel row-between"
        >
          <span className="t-sm">
            <span className="semibold">{thread.booking.reference}</span>
            <span className="muted"> · {thread.booking.checkIn} → {thread.booking.checkOut}</span>
          </span>
          <span className="t-sm" style={{ color: 'var(--blue-700)' }}>
            View →
          </span>
        </Link>
      )}

      {/* Messages */}
      <div className="thread">
        {thread.messages.map((message) => {
          if (message.senderRole === 'system') {
            return (
              <div key={message.id} className="bubble bubble-system">
                {message.body}
              </div>
            );
          }
          const mine = message.senderRole === mySide;
          return (
            <div key={message.id} className={`bubble ${mine ? 'bubble-me' : 'bubble-them'}`}>
              {message.body}
              <div
                className="t-xs"
                style={{ marginTop: 4, opacity: 0.7, color: mine ? 'rgba(255,255,255,.85)' : 'var(--ink-500)' }}
              >
                {timeAgo(message.createdAt)}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <form className="composer" onSubmit={send}>
        <input
          className="input"
          placeholder="Write a message…"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <button className="btn btn-primary" disabled={sending || !body.trim()} aria-label="Send">
          <Send size={18} />
        </button>
      </form>
    </div>
  );
}
