/**
 * Messaging.
 *
 * One thread per traveler + property, reused across their stays, so a repeat
 * guest talks to the same host in the same place rather than starting over.
 * Threads carry the booking they relate to once one exists.
 */

import type { Conversation, Message, PublicUser } from '@vrbo/shared/types';
import { forbidden, notFound } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  accounts as accountRepo,
  bookings as bookingRepo,
  messaging as repo,
  properties as propertyRepo,
  users as userRepo,
} from '@vrbo/db/repositories';

export type ThreadView = {
  conversation: Conversation;
  messages: Message[];
  property: { id: string; title: string; photo: string | null; city: string; region: string };
  counterparty: { name: string; avatarUrl: string | null; subtitle: string };
  booking: { id: string; reference: string; status: string; checkIn: string; checkOut: string } | null;
  /** Which side the caller is on — decides bubble alignment and unread clearing. */
  viewerSide: 'traveler' | 'host';
};

/** Starts (or reuses) a thread and posts the traveler's first message. */
export function startInquiry(
  input: { propertyId: string; travelerId: string; body: string },
  db: Db = defaultDb(),
): ThreadView {
  const property = propertyRepo.findPropertyById(input.propertyId, db);
  if (!property) throw notFound('Property');

  return db.tx(() => {
    const conversation = repo.ensureConversation(
      {
        propertyId: property.id,
        accountId: property.accountId,
        travelerId: input.travelerId,
        subject: property.title,
      },
      db,
    );
    repo.addMessage(
      { conversationId: conversation.id, senderId: input.travelerId, senderRole: 'traveler', body: input.body },
      db,
    );
    return loadThread(conversation.id, input.travelerId, db);
  });
}

export function reply(
  conversationId: string,
  userId: string,
  body: string,
  db: Db = defaultDb(),
): Message {
  const conversation = repo.findConversation(conversationId, db);
  if (!conversation) throw notFound('Conversation');
  const side = sideFor(conversation, userId, db);
  return repo.addMessage(
    { conversationId, senderId: userId, senderRole: side, body },
    db,
  );
}

export function loadThread(conversationId: string, userId: string, db: Db = defaultDb()): ThreadView {
  const conversation = repo.findConversation(conversationId, db);
  if (!conversation) throw notFound('Conversation');

  const side = sideFor(conversation, userId, db);
  repo.markRead(conversationId, side, db);

  const property = propertyRepo.findPropertyById(conversation.propertyId, db);
  const photo = property ? propertyRepo.listPhotos(property.id, db)[0]?.url ?? null : null;
  const booking = conversation.bookingId ? bookingRepo.findBookingById(conversation.bookingId, db) : undefined;

  // The traveler sees the host brand; the host sees the guest.
  let counterparty: ThreadView['counterparty'];
  if (side === 'traveler') {
    const account = accountRepo.findAccountById(conversation.accountId, db);
    counterparty = {
      name: account?.displayName ?? 'Host',
      avatarUrl: null,
      subtitle: property ? `${property.city}, ${property.region}` : '',
    };
  } else {
    const traveler = userRepo.findUserById(conversation.travelerId, db);
    counterparty = {
      name: traveler ? `${traveler.firstName} ${traveler.lastName}` : 'Guest',
      avatarUrl: traveler?.avatarUrl ?? null,
      subtitle: booking ? `${booking.reference} · ${booking.nights} nights` : 'Inquiry',
    };
  }

  return {
    conversation: repo.findConversation(conversationId, db)!,
    messages: repo.listMessages(conversationId, {}, db),
    property: {
      id: property?.id ?? conversation.propertyId,
      title: property?.title ?? 'Listing',
      photo,
      city: property?.city ?? '',
      region: property?.region ?? '',
    },
    counterparty,
    booking: booking
      ? {
          id: booking.id,
          reference: booking.reference,
          status: booking.status,
          checkIn: booking.checkIn,
          checkOut: booking.checkOut,
        }
      : null,
    viewerSide: side,
  };
}

export type InboxItem = {
  conversation: Conversation;
  title: string;
  subtitle: string;
  photo: string | null;
  unread: number;
};

/** Inbox list for either side, with the denormalised preview already stored. */
export function inbox(
  viewer: { userId: string; accountId?: string; propertyIds?: string[] },
  side: 'traveler' | 'host',
  db: Db = defaultDb(),
): InboxItem[] {
  const conversations = repo.listConversations(
    side === 'traveler'
      ? { travelerId: viewer.userId, status: 'open' }
      : { accountId: viewer.accountId, propertyIds: viewer.propertyIds, status: 'open' },
    db,
  );

  return conversations.map((conversation) => {
    const property = propertyRepo.findPropertyById(conversation.propertyId, db);
    const photo = property ? propertyRepo.listPhotos(property.id, db)[0]?.url ?? null : null;

    if (side === 'traveler') {
      const account = accountRepo.findAccountById(conversation.accountId, db);
      return {
        conversation,
        title: account?.displayName ?? property?.title ?? 'Host',
        subtitle: conversation.lastMessagePreview,
        photo,
        unread: conversation.travelerUnread,
      };
    }

    const traveler = userRepo.findUserById(conversation.travelerId, db);
    return {
      conversation,
      title: traveler ? `${traveler.firstName} ${traveler.lastName}` : 'Guest',
      subtitle: conversation.lastMessagePreview,
      photo,
      unread: conversation.hostUnread,
    };
  });
}

export function unreadTotal(
  viewer: { userId: string; accountId?: string },
  side: 'traveler' | 'host',
  db: Db = defaultDb(),
): number {
  return repo.unreadCount(side, { travelerId: viewer.userId, accountId: viewer.accountId }, db);
}

/** Determines which side of the thread a user sits on, or refuses access. */
function sideFor(conversation: Conversation, userId: string, db: Db): 'traveler' | 'host' {
  if (conversation.travelerId === userId) return 'traveler';
  const membership = accountRepo.findMembership(conversation.accountId, userId, db);
  if (membership && accountRepo.memberCanAccessProperty(membership, conversation.propertyId)) return 'host';
  const user = userRepo.findUserById(userId, db);
  if (user?.roles.includes('admin')) return 'host';
  throw forbidden('You are not part of this conversation.');
}

export function publicUserFor(userId: string, db: Db = defaultDb()): PublicUser | null {
  const user = userRepo.findUserById(userId, db);
  return user ? userRepo.toPublicUser(user) : null;
}
