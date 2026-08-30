/** Identifier generation. Prefixed IDs make logs and support tickets readable. */

import { randomUUID, randomBytes } from 'node:crypto';

export const ID_PREFIXES = {
  user: 'usr',
  session: 'ses',
  account: 'acc',
  member: 'mem',
  payoutMethod: 'pm',
  property: 'prp',
  photo: 'pht',
  bedroom: 'bdr',
  rateRule: 'rr',
  losDiscount: 'los',
  promotion: 'promo',
  fee: 'fee',
  tax: 'tax',
  booking: 'bkg',
  bookingGuest: 'bg',
  payment: 'pay',
  refund: 'ref',
  payout: 'po',
  payoutLine: 'pol',
  conversation: 'cnv',
  message: 'msg',
  review: 'rev',
  wishlist: 'wl',
  savedSearch: 'ss',
  channel: 'chn',
  audit: 'aud',
  staff: 'stf',
  template: 'tpl',
  task: 'tsk',
  taskEvent: 'tev',
} as const;

export type IdKind = keyof typeof ID_PREFIXES;

/** e.g. newId('booking') -> 'bkg_3f9a1c...' */
export function newId(kind: IdKind): string {
  return `${ID_PREFIXES[kind]}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/** Opaque, high-entropy token for sessions and iCal export URLs. */
export function newToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Short human-facing reference, e.g. 'HA-7Q2F4M'.
 * Excludes I/O/0/1 so it survives being read aloud over the phone.
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function newReference(prefix = 'HA', length = 6): string {
  const buf = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[buf[i] % ALPHABET.length];
  return `${prefix}-${out}`;
}

/** Deterministic slug for SEO URLs: 'Ocean View Villa' -> 'ocean-view-villa'. */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}
