/** Wishlists, saved searches, channel connections and the audit log. */

import type { AuditEvent, ChannelConnection, Role, SavedSearch, SearchParams, Wishlist } from '@vrbo/shared/types';
import { nowISO } from '@vrbo/shared/dates';
import { newId, newToken } from '@vrbo/shared/ids';
import { buildInsert, buildUpdate, db as defaultDb, decode, decodeAll, type Db } from '../client.ts';
import { auditCodec, channelCodec, savedSearchCodec, wishlistCodec } from '../codecs.ts';

// --- Wishlists -------------------------------------------------------------

export function listWishlists(userId: string, db: Db = defaultDb()): Wishlist[] {
  const lists = decodeAll<Omit<Wishlist, 'propertyIds'>>(
    db.all('SELECT * FROM wishlists WHERE user_id = ? ORDER BY created_at DESC', [userId]),
    wishlistCodec,
  );
  return lists.map((l) => ({
    ...l,
    propertyIds: db
      .all<{ property_id: string }>(
        'SELECT property_id FROM wishlist_items WHERE wishlist_id = ? ORDER BY added_at DESC',
        [l.id],
      )
      .map((r) => r.property_id),
  })) as Wishlist[];
}

export function findWishlist(id: string, db: Db = defaultDb()): Wishlist | undefined {
  const l = decode<Omit<Wishlist, 'propertyIds'>>(
    db.get('SELECT * FROM wishlists WHERE id = ?', [id]),
    wishlistCodec,
  );
  if (!l) return undefined;
  return {
    ...l,
    propertyIds: db
      .all<{ property_id: string }>('SELECT property_id FROM wishlist_items WHERE wishlist_id = ?', [id])
      .map((r) => r.property_id),
  } as Wishlist;
}

export function createWishlist(userId: string, name: string, db: Db = defaultDb()): Wishlist {
  const ts = nowISO();
  const id = newId('wishlist');
  const { sql, params } = buildInsert('wishlists', { id, userId, name, createdAt: ts, updatedAt: ts }, wishlistCodec);
  db.run(sql, params);
  return { id, userId, name, propertyIds: [], createdAt: ts, updatedAt: ts };
}

export function renameWishlist(id: string, name: string, db: Db = defaultDb()): void {
  db.run('UPDATE wishlists SET name = ?, updated_at = ? WHERE id = ?', [name, nowISO(), id]);
}

export function deleteWishlist(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM wishlists WHERE id = ?', [id]);
}

export function addToWishlist(wishlistId: string, propertyId: string, db: Db = defaultDb()): void {
  db.run('INSERT OR IGNORE INTO wishlist_items (wishlist_id, property_id, added_at) VALUES (?, ?, ?)', [
    wishlistId,
    propertyId,
    nowISO(),
  ]);
}

export function removeFromWishlist(wishlistId: string, propertyId: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM wishlist_items WHERE wishlist_id = ? AND property_id = ?', [wishlistId, propertyId]);
}

/** Which of this user's lists contain the property — powers the heart icon. */
export function wishlistIdsContaining(userId: string, propertyId: string, db: Db = defaultDb()): string[] {
  return db
    .all<{ wishlist_id: string }>(
      `SELECT wi.wishlist_id FROM wishlist_items wi
         JOIN wishlists w ON w.id = wi.wishlist_id
        WHERE w.user_id = ? AND wi.property_id = ?`,
      [userId, propertyId],
    )
    .map((r) => r.wishlist_id);
}

/** Every property id this user has saved anywhere — one query for a result page. */
export function savedPropertyIds(userId: string, db: Db = defaultDb()): Set<string> {
  const rows = db.all<{ property_id: string }>(
    `SELECT DISTINCT wi.property_id FROM wishlist_items wi
       JOIN wishlists w ON w.id = wi.wishlist_id WHERE w.user_id = ?`,
    [userId],
  );
  return new Set(rows.map((r) => r.property_id));
}

// --- Saved searches --------------------------------------------------------

export function listSavedSearches(userId: string, db: Db = defaultDb()): SavedSearch[] {
  return decodeAll<SavedSearch>(
    db.all('SELECT * FROM saved_searches WHERE user_id = ? ORDER BY created_at DESC', [userId]),
    savedSearchCodec,
  );
}

export function createSavedSearch(
  userId: string,
  name: string,
  params: SearchParams,
  alertsEnabled = false,
  db: Db = defaultDb(),
): SavedSearch {
  const ts = nowISO();
  const row = { id: newId('savedSearch'), userId, name, params, alertsEnabled, createdAt: ts, updatedAt: ts };
  const built = buildInsert('saved_searches', row, savedSearchCodec);
  db.run(built.sql, built.params);
  return row as SavedSearch;
}

export function deleteSavedSearch(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM saved_searches WHERE id = ?', [id]);
}

// --- Channel connections ---------------------------------------------------

export function listChannels(propertyId: string, db: Db = defaultDb()): ChannelConnection[] {
  return decodeAll<ChannelConnection>(
    db.all('SELECT * FROM channel_connections WHERE property_id = ? ORDER BY channel', [propertyId]),
    channelCodec,
  );
}

export function findChannel(id: string, db: Db = defaultDb()): ChannelConnection | undefined {
  return decode<ChannelConnection>(
    db.get('SELECT * FROM channel_connections WHERE id = ?', [id]),
    channelCodec,
  );
}

export function findChannelByExportToken(token: string, db: Db = defaultDb()): ChannelConnection | undefined {
  return decode<ChannelConnection>(
    db.get('SELECT * FROM channel_connections WHERE export_token = ?', [token]),
    channelCodec,
  );
}

export function createChannel(
  input: { propertyId: string; channel: string; direction?: ChannelConnection['direction']; icalUrl?: string | null },
  db: Db = defaultDb(),
): ChannelConnection {
  const ts = nowISO();
  const row = {
    id: newId('channel'),
    propertyId: input.propertyId,
    channel: input.channel,
    direction: input.direction ?? 'both',
    icalUrl: input.icalUrl ?? null,
    exportToken: newToken(16),
    lastSyncedAt: null,
    lastSyncStatus: 'never',
    lastSyncError: null,
    enabled: true,
    createdAt: ts,
    updatedAt: ts,
  };
  const { sql, params } = buildInsert('channel_connections', row, channelCodec);
  db.run(sql, params);
  return row as ChannelConnection;
}

export function updateChannel(id: string, patch: Partial<ChannelConnection>, db: Db = defaultDb()): void {
  const built = buildUpdate('channel_connections', id, { ...patch, updatedAt: nowISO() }, channelCodec);
  if (built) db.run(built.sql, built.params);
}

export function deleteChannel(id: string, db: Db = defaultDb()): void {
  db.run('DELETE FROM channel_connections WHERE id = ?', [id]);
}

// --- Audit log -------------------------------------------------------------

export type AuditInput = {
  actorId: string | null;
  actorRole: Role | 'system';
  action: string;
  entityType: string;
  entityId: string;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  ip?: string | null;
};

/**
 * Append-only. Never throws: an audit failure must not roll back the business
 * operation it was recording.
 */
export function recordAudit(input: AuditInput, db: Db = defaultDb()): void {
  try {
    const row = {
      id: newId('audit'),
      at: nowISO(),
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      changes: input.changes ?? null,
      ip: input.ip ?? null,
    };
    const { sql, params } = buildInsert('audit_events', row, auditCodec);
    db.run(sql, params);
  } catch {
    // Swallowed deliberately — see the note above.
  }
}

export function listAudit(
  q: { entityType?: string; entityId?: string; actorId?: string; limit?: number; offset?: number } = {},
  db: Db = defaultDb(),
): AuditEvent[] {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (q.entityType) {
    where.push('entity_type = ?');
    params.push(q.entityType);
  }
  if (q.entityId) {
    where.push('entity_id = ?');
    params.push(q.entityId);
  }
  if (q.actorId) {
    where.push('actor_id = ?');
    params.push(q.actorId);
  }
  params.push(q.limit ?? 100, q.offset ?? 0);
  return decodeAll<AuditEvent>(
    db.all(
      `SELECT * FROM audit_events ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY at DESC LIMIT ? OFFSET ?`,
      params,
    ),
    auditCodec,
  );
}

/** Shallow diff helper — pass the before/after of an update into recordAudit. */
export function diff<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, to] of Object.entries(after)) {
    const from = before[k];
    if (JSON.stringify(from) !== JSON.stringify(to)) out[k] = { from, to };
  }
  return out;
}
