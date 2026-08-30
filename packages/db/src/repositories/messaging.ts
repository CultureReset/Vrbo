/** Conversations and messages between travelers and hosts. */

import type { Conversation, Message } from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId } from '@vrbo/shared/ids';
import {
  buildInsert,
  buildUpdate,
  db as defaultDb,
  decode,
  decodeAll,
  placeholders,
  type Db,
} from '../client.ts';
import { conversationCodec, messageCodec } from '../codecs.ts';

export function findConversation(id: string, db: Db = defaultDb()): Conversation | undefined {
  return decode<Conversation>(db.get('SELECT * FROM conversations WHERE id = ?', [id]), conversationCodec);
}

/** One thread per traveler + property, reused across their stays. */
export function findConversationFor(
  propertyId: string,
  travelerId: string,
  db: Db = defaultDb(),
): Conversation | undefined {
  return decode<Conversation>(
    db.get('SELECT * FROM conversations WHERE property_id = ? AND traveler_id = ?', [propertyId, travelerId]),
    conversationCodec,
  );
}

export type ConversationQuery = {
  travelerId?: string;
  accountId?: string;
  propertyIds?: string[];
  status?: 'open' | 'archived';
  unreadOnly?: boolean;
  /** Which side is asking — decides which unread counter `unreadOnly` reads. */
  side?: 'traveler' | 'host';
  limit?: number;
  offset?: number;
};

export function listConversations(q: ConversationQuery = {}, db: Db = defaultDb()): Conversation[] {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (q.travelerId) {
    where.push('traveler_id = ?');
    params.push(q.travelerId);
  }
  if (q.accountId) {
    where.push('account_id = ?');
    params.push(q.accountId);
  }
  if (q.propertyIds && q.propertyIds.length > 0) {
    where.push(`property_id IN (${placeholders(q.propertyIds.length)})`);
    params.push(...q.propertyIds);
  }
  if (q.status) {
    where.push('status = ?');
    params.push(q.status);
  }
  if (q.unreadOnly) {
    where.push(q.side === 'host' ? 'host_unread > 0' : 'traveler_unread > 0');
  }
  params.push(q.limit ?? 50, q.offset ?? 0);

  return decodeAll<Conversation>(
    db.all(
      `SELECT * FROM conversations ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY last_message_at DESC LIMIT ? OFFSET ?`,
      params,
    ),
    conversationCodec,
  );
}

export function createConversation(
  input: {
    propertyId: string;
    accountId: string;
    travelerId: string;
    bookingId?: string | null;
    subject?: string;
  },
  db: Db = defaultDb(),
): Conversation {
  const ts = nowISO();
  const row = {
    id: newId('conversation'),
    propertyId: input.propertyId,
    accountId: input.accountId,
    travelerId: input.travelerId,
    bookingId: input.bookingId ?? null,
    subject: input.subject ?? '',
    lastMessageAt: ts,
    lastMessagePreview: '',
    travelerUnread: 0,
    hostUnread: 0,
    status: 'open',
    createdAt: ts,
    updatedAt: ts,
  };
  const { sql, params } = buildInsert('conversations', row, conversationCodec);
  db.run(sql, params);
  return row as Conversation;
}

/** Finds the thread for this traveler+property, creating it if needed. */
export function ensureConversation(
  input: { propertyId: string; accountId: string; travelerId: string; bookingId?: string | null; subject?: string },
  db: Db = defaultDb(),
): Conversation {
  const existing = findConversationFor(input.propertyId, input.travelerId, db);
  if (existing) {
    // A thread that began as an inquiry gets attached to the booking it became.
    if (input.bookingId && !existing.bookingId) {
      updateConversation(existing.id, { bookingId: input.bookingId }, db);
      return findConversation(existing.id, db)!;
    }
    return existing;
  }
  return createConversation(input, db);
}

export function updateConversation(
  id: string,
  patch: Partial<Conversation>,
  db: Db = defaultDb(),
): void {
  const built = buildUpdate('conversations', id, { ...patch, updatedAt: nowISO() }, conversationCodec);
  if (built) db.run(built.sql, built.params);
}

export function listMessages(
  conversationId: string,
  opts: { limit?: number; before?: string } = {},
  db: Db = defaultDb(),
): Message[] {
  const params: (string | number)[] = [conversationId];
  let where = 'conversation_id = ?';
  if (opts.before) {
    where += ' AND created_at < ?';
    params.push(opts.before);
  }
  params.push(opts.limit ?? 200);
  return decodeAll<Message>(
    db.all(`SELECT * FROM messages WHERE ${where} ORDER BY created_at ASC LIMIT ?`, params),
    messageCodec,
  );
}

export type NewMessage = {
  conversationId: string;
  senderId: string;
  senderRole: Message['senderRole'];
  body: string;
  systemEvent?: string | null;
  attachments?: { url: string; name: string }[];
};

/**
 * Appends a message and rolls the conversation's denormalised summary forward
 * in the same transaction — the inbox list must never disagree with the thread.
 */
export function addMessage(input: NewMessage, db: Db = defaultDb()): Message {
  const ts = nowISO();
  const row = {
    id: newId('message'),
    conversationId: input.conversationId,
    senderId: input.senderId,
    senderRole: input.senderRole,
    body: input.body,
    systemEvent: input.systemEvent ?? null,
    readAt: null,
    attachments: input.attachments ?? [],
    createdAt: ts,
    updatedAt: ts,
  };

  return db.tx(() => {
    const { sql, params } = buildInsert('messages', row, messageCodec);
    db.run(sql, params);

    const preview = input.body.replace(/\s+/g, ' ').slice(0, 140);
    // A system message notifies neither side; a human message notifies the other.
    const bump =
      input.senderRole === 'traveler'
        ? 'host_unread = host_unread + 1'
        : input.senderRole === 'host'
          ? 'traveler_unread = traveler_unread + 1'
          : null;

    db.run(
      `UPDATE conversations
          SET last_message_at = ?, last_message_preview = ?, updated_at = ?${bump ? `, ${bump}` : ''}
        WHERE id = ?`,
      [ts, preview, ts, input.conversationId],
    );
    return row as Message;
  });
}

/** Clears the caller's unread badge and stamps their messages as read. */
export function markRead(conversationId: string, side: 'traveler' | 'host', db: Db = defaultDb()): void {
  db.tx(() => {
    db.run(
      `UPDATE conversations SET ${side === 'host' ? 'host_unread' : 'traveler_unread'} = 0, updated_at = ? WHERE id = ?`,
      [nowISO(), conversationId],
    );
    // Mark the other party's messages as seen.
    const otherRole = side === 'host' ? 'traveler' : 'host';
    db.run(
      'UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_role = ? AND read_at IS NULL',
      [nowISO(), conversationId, otherRole],
    );
  });
}

export function unreadCount(
  side: 'traveler' | 'host',
  owner: { travelerId?: string; accountId?: string },
  db: Db = defaultDb(),
): number {
  const column = side === 'host' ? 'host_unread' : 'traveler_unread';
  const key = side === 'host' ? 'account_id' : 'traveler_id';
  const value = side === 'host' ? owner.accountId : owner.travelerId;
  if (!value) return 0;
  return (
    db.get<{ n: number | null }>(`SELECT SUM(${column}) AS n FROM conversations WHERE ${key} = ?`, [value])?.n ?? 0
  );
}
