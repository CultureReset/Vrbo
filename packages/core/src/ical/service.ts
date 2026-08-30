/**
 * iCal channel sync.
 *
 * How the PMS stays out of trouble when the same property is also listed on
 * another site: export a feed of our blocked nights, import theirs, and block
 * locally whatever they report as taken.
 *
 * Imported blocks are marked with a note prefix so a later sync can tell its
 * own blocks from a host's manual ones and clear only the former.
 */

import type { CalendarDate, ChannelConnection } from '@vrbo/shared/types';
import { addDays, eachNight, nowISO, today } from '@vrbo/shared/dates';
import { notFound } from '@vrbo/shared/errors';
import { db as defaultDb, type Db } from '@vrbo/db/client';
import {
  bookings as bookingRepo,
  misc as miscRepo,
  properties as propertyRepo,
  rates as rateRepo,
} from '@vrbo/db/repositories';

/** Marks a block as ours to manage, so re-syncing is idempotent. */
const IMPORT_NOTE_PREFIX = 'ical:';

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

/** Builds an .ics feed of every night this property is not free. */
export function exportCalendar(
  propertyId: string,
  opts: { horizonDays?: number } = {},
  db: Db = defaultDb(),
): string {
  const property = propertyRepo.findPropertyById(propertyId, db);
  if (!property) throw notFound('Property');

  const from = today();
  const to = addDays(from, opts.horizonDays ?? 540);
  const reservations = bookingRepo.bookingsOverlapping(propertyId, from, to, db);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vrbo Replica//Property Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(property.title)}`,
  ];

  for (const b of reservations) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${b.id}@vrbo-replica`,
      `DTSTAMP:${stamp(nowISO())}`,
      // DTEND is exclusive in iCal, which matches our check-out convention.
      `DTSTART;VALUE=DATE:${compact(b.checkIn)}`,
      `DTEND;VALUE=DATE:${compact(b.checkOut)}`,
      `SUMMARY:${escapeText(`Reserved — ${b.reference}`)}`,
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }

  // Host-blocked nights travel as their own events so other channels see them.
  for (const range of collapse(hostBlockedNights(propertyId, from, to, db))) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:block-${propertyId}-${range.from}@vrbo-replica`,
      `DTSTAMP:${stamp(nowISO())}`,
      `DTSTART;VALUE=DATE:${compact(range.from)}`,
      `DTEND;VALUE=DATE:${compact(addDays(range.to, 1))}`,
      'SUMMARY:Unavailable',
      'TRANSP:OPAQUE',
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  // RFC 5545 requires CRLF line endings.
  return `${lines.join('\r\n')}\r\n`;
}

function hostBlockedNights(
  propertyId: string,
  from: CalendarDate,
  to: CalendarDate,
  db: Db,
): CalendarDate[] {
  return rateRepo
    .listAvailability(propertyId, from, to, db)
    .filter((d) => d.status === 'blocked')
    .map((d) => d.date);
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export type ParsedEvent = { uid: string; start: CalendarDate; end: CalendarDate; summary: string };

/**
 * Minimal RFC 5545 reader — enough for the DATE-valued VEVENTs that listing
 * sites publish. Handles line folding, which is the part naive parsers miss.
 */
export function parseICal(text: string): ParsedEvent[] {
  const unfolded = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const lines = unfolded.split(/\r\n|\n|\r/);

  const events: ParsedEvent[] = [];
  let current: Partial<ParsedEvent> | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (line === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current?.start && current.end) {
        events.push({
          uid: current.uid ?? `${current.start}-${current.end}`,
          start: current.start,
          end: current.end,
          summary: current.summary ?? 'Unavailable',
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const sep = line.indexOf(':');
    if (sep === -1) continue;
    const key = line.slice(0, sep).split(';')[0].toUpperCase();
    const value = line.slice(sep + 1);

    if (key === 'UID') current.uid = value;
    else if (key === 'SUMMARY') current.summary = unescapeText(value);
    else if (key === 'DTSTART') current.start = toCalendar(value);
    else if (key === 'DTEND') current.end = toCalendar(value);
  }

  return events.filter((e) => e.start && e.end && e.start < e.end);
}

export type SyncResult = {
  channel: string;
  imported: number;
  nightsBlocked: number;
  nightsReleased: number;
  skipped: number;
  error: string | null;
};

/**
 * Applies a remote feed to our calendar.
 *
 * Nights already held by a real reservation here are never overwritten — the
 * booking we took wins over another site's opinion, and the collision is
 * reported so an operator can resolve the double-booking.
 */
export function importCalendar(
  connectionId: string,
  icsText: string,
  db: Db = defaultDb(),
): SyncResult {
  const connection = miscRepo.findChannel(connectionId, db);
  if (!connection) throw notFound('Channel connection');

  try {
    const events = parseICal(icsText);
    const wanted = new Set<CalendarDate>();
    for (const e of events) {
      for (const night of eachNight(e.start, e.end)) wanted.add(night);
    }

    return db.tx(() => {
      const from = today();
      const to = addDays(from, 540);
      const existing = rateRepo.listAvailability(connection.propertyId, from, to, db);

      let nightsBlocked = 0;
      let nightsReleased = 0;
      let skipped = 0;

      for (const day of existing) {
        const shouldBlock = wanted.has(day.date);
        const isOurs = (day.note ?? '').startsWith(IMPORT_NOTE_PREFIX);

        if (shouldBlock && day.status === 'available') {
          rateRepo.setAvailabilityRange(
            connection.propertyId,
            day.date,
            addDays(day.date, 1),
            { status: 'blocked', note: `${IMPORT_NOTE_PREFIX}${connection.channel}` },
            db,
          );
          nightsBlocked++;
        } else if (shouldBlock && day.status === 'booked') {
          // Genuine conflict: we hold a reservation the other channel also sold.
          skipped++;
        } else if (!shouldBlock && isOurs && day.status === 'blocked') {
          // The remote side released it, so we release ours too.
          rateRepo.setAvailabilityRange(
            connection.propertyId,
            day.date,
            addDays(day.date, 1),
            { status: 'available', note: null },
            db,
          );
          nightsReleased++;
        }
      }

      miscRepo.updateChannel(
        connectionId,
        { lastSyncedAt: nowISO(), lastSyncStatus: 'ok', lastSyncError: null },
        db,
      );

      return {
        channel: connection.channel,
        imported: events.length,
        nightsBlocked,
        nightsReleased,
        skipped,
        error: null,
      };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Sync failed';
    miscRepo.updateChannel(
      connectionId,
      { lastSyncedAt: nowISO(), lastSyncStatus: 'error', lastSyncError: message },
      db,
    );
    return { channel: connection.channel, imported: 0, nightsBlocked: 0, nightsReleased: 0, skipped: 0, error: message };
  }
}

/** Fetches and applies every enabled import feed. Run by the scheduler. */
export async function syncAllChannels(
  propertyId: string,
  fetchImpl: typeof fetch = fetch,
  db: Db = defaultDb(),
): Promise<SyncResult[]> {
  const connections = miscRepo
    .listChannels(propertyId, db)
    .filter((c) => c.enabled && c.icalUrl && c.direction !== 'export');

  const out: SyncResult[] = [];
  for (const connection of connections) {
    try {
      const response = await fetchImpl(connection.icalUrl!);
      if (!response.ok) throw new Error(`Feed returned ${response.status}`);
      out.push(importCalendar(connection.id, await response.text(), db));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Fetch failed';
      miscRepo.updateChannel(
        connection.id,
        { lastSyncedAt: nowISO(), lastSyncStatus: 'error', lastSyncError: message },
        db,
      );
      out.push({
        channel: connection.channel,
        imported: 0,
        nightsBlocked: 0,
        nightsReleased: 0,
        skipped: 0,
        error: message,
      });
    }
  }
  return out;
}

export function exportUrlFor(connection: ChannelConnection, baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/ical/${connection.exportToken}.ics`;
}

// ---------------------------------------------------------------------------

/** '20260601' or '20260601T120000Z' -> '2026-06-01'. */
function toCalendar(value: string): CalendarDate {
  const digits = value.trim().replace(/[^0-9]/g, '').slice(0, 8);
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

function compact(date: CalendarDate): string {
  return date.replace(/-/g, '');
}

function stamp(iso: string): string {
  return `${iso.replace(/[-:]/g, '').split('.')[0]}Z`;
}

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function unescapeText(s: string): string {
  return s.replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

/** Collapses consecutive dates into ranges so the feed stays small. */
function collapse(dates: CalendarDate[]): { from: CalendarDate; to: CalendarDate }[] {
  const sorted = [...dates].sort();
  const out: { from: CalendarDate; to: CalendarDate }[] = [];
  for (const date of sorted) {
    const last = out[out.length - 1];
    if (last && addDays(last.to, 1) === date) last.to = date;
    else out.push({ from: date, to: date });
  }
  return out;
}
