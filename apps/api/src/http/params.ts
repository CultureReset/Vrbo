/** Query-string and body coercion helpers with useful error messages. */

import type { CalendarDate, GuestCounts, SearchParams, SearchSort } from '@vrbo/shared/types';
import { SEARCH_SORTS } from '@vrbo/shared/types';
import { assertCalendarDate, isCalendarDate } from '@vrbo/shared/dates';
import { badRequest } from '@vrbo/shared/errors';

export function str(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw badRequest(`${field} is required.`, { [field]: 'This field is required.' });
  }
  return value.trim();
}

export function optionalStr(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

export function int(value: unknown, field: string, opts: { min?: number; max?: number } = {}): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw badRequest(`${field} must be a whole number.`, { [field]: 'Enter a whole number.' });
  }
  if (opts.min !== undefined && n < opts.min) {
    throw badRequest(`${field} must be at least ${opts.min}.`, { [field]: `Minimum is ${opts.min}.` });
  }
  if (opts.max !== undefined && n > opts.max) {
    throw badRequest(`${field} must be at most ${opts.max}.`, { [field]: `Maximum is ${opts.max}.` });
  }
  return n;
}

export function optionalInt(value: unknown, fallback?: number): number | undefined {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

export function num(value: unknown, fallback?: number): number | undefined {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function bool(value: unknown): boolean | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  const s = String(value).toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'no') return false;
  return undefined;
}

export function date(value: unknown, field: string): CalendarDate {
  return assertCalendarDate(typeof value === 'string' ? value : String(value), field);
}

export function optionalDate(value: unknown): CalendarDate | undefined {
  return typeof value === 'string' && isCalendarDate(value) ? value : undefined;
}

export function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === 'string' && value.trim()) return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

export function guestsFrom(source: URLSearchParams | Record<string, unknown>): GuestCounts {
  const read = (key: string) =>
    source instanceof URLSearchParams ? source.get(key) : (source as Record<string, unknown>)[key];
  const g = (source instanceof URLSearchParams ? null : (source as Record<string, unknown>).guests) as
    | Partial<GuestCounts>
    | undefined;

  return {
    adults: Math.max(1, optionalInt(g?.adults ?? read('adults'), 2) ?? 2),
    children: Math.max(0, optionalInt(g?.children ?? read('children'), 0) ?? 0),
    infants: Math.max(0, optionalInt(g?.infants ?? read('infants'), 0) ?? 0),
    pets: Math.max(0, optionalInt(g?.pets ?? read('pets'), 0) ?? 0),
  };
}

/** Builds a `SearchParams` from a query string, ignoring anything malformed. */
export function searchParamsFrom(query: URLSearchParams): SearchParams {
  const sort = query.get('sort');
  const bounds = ['north', 'south', 'east', 'west'].map((k) => num(query.get(k)));

  return {
    q: optionalStr(query.get('q')),
    checkIn: optionalDate(query.get('checkIn')),
    checkOut: optionalDate(query.get('checkOut')),
    adults: optionalInt(query.get('adults')),
    children: optionalInt(query.get('children')),
    infants: optionalInt(query.get('infants')),
    pets: optionalInt(query.get('pets')),
    minPrice: optionalInt(query.get('minPrice')),
    maxPrice: optionalInt(query.get('maxPrice')),
    bedrooms: optionalInt(query.get('bedrooms')),
    bathrooms: optionalInt(query.get('bathrooms')),
    propertyTypes: list(query.get('propertyTypes')) as SearchParams['propertyTypes'],
    amenities: list(query.get('amenities')),
    instantBook: bool(query.get('instantBook')),
    petsAllowed: bool(query.get('petsAllowed')),
    minRating: num(query.get('minRating')),
    bounds: bounds.every((b) => b !== undefined)
      ? { north: bounds[0]!, south: bounds[1]!, east: bounds[2]!, west: bounds[3]! }
      : undefined,
    sort: SEARCH_SORTS.includes(sort as SearchSort) ? (sort as SearchSort) : undefined,
    page: optionalInt(query.get('page'), 1),
    pageSize: optionalInt(query.get('pageSize'), 24),
  };
}

/** Keeps only the listed keys, so a PATCH cannot set fields it should not. */
export function pick<T extends Record<string, unknown>>(source: T, keys: readonly string[]): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out as Partial<T>;
}
