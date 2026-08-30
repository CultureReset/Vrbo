/** Display formatting. Every amount arriving from the API is minor units. */

export function money(minor: number, currency = 'USD', opts: { cents?: boolean } = {}): string {
  const showCents = opts.cents ?? minor % 100 !== 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: showCents ? 2 : 0,
    maximumFractionDigits: showCents ? 2 : 0,
  }).format(minor / 100);
}

/** Compact form for dense surfaces: $1.2k, $284k. */
export function moneyCompact(minor: number, currency = 'USD'): string {
  const major = minor / 100;
  if (Math.abs(major) < 1000) return money(minor, currency);
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(major);
}

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

export function shortDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(utc(date));
}

export function longDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utc(date));
}

export function monthYear(date: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(utc(date));
}

/** 'Jun 3 – 8' when the month is shared, 'Jun 30 – Jul 4' when it is not. */
export function dateRange(from: string, to: string): string {
  if (!from || !to) return '';
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  const day = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' });
  return sameMonth ? `${shortDate(from)} – ${day.format(utc(to))}` : `${shortDate(from)} – ${shortDate(to)}`;
}

/** Relative time for message and activity lists. */
export function timeAgo(iso: string): string {
  const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const units: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, 'minute'],
    [3600, 'hour'],
    [86400, 'day'],
    [604800, 'week'],
    [2592000, 'month'],
    [31536000, 'year'],
  ];
  const fmt = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' });
  let previous = 1;
  for (const [limit, unit] of units) {
    if (seconds < limit) return fmt.format(-Math.round(seconds / previous), unit);
    previous = limit;
  }
  return fmt.format(-Math.round(seconds / 31536000), 'year');
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function nightsLabel(n: number): string {
  return plural(n, 'night');
}

/** 'Entire cabin · 3 bed · 2 bath · sleeps 8' */
export function propertyMeta(p: {
  propertyType: string;
  bedrooms: number;
  bathrooms: number;
  maxGuests: number;
}): string {
  return [
    titleCase(p.propertyType),
    `${p.bedrooms} bed`,
    `${p.bathrooms} bath`,
    `sleeps ${p.maxGuests}`,
  ].join(' · ');
}

export function titleCase(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Human labels for booking statuses, plus the badge class to render them. */
const STATUS_META: Record<string, { label: string; badge: string }> = {
  inquiry: { label: 'Inquiry', badge: 'badge' },
  pending: { label: 'Awaiting your decision', badge: 'badge badge-warn' },
  confirmed: { label: 'Confirmed', badge: 'badge badge-ok' },
  checked_in: { label: 'Checked in', badge: 'badge badge-info' },
  completed: { label: 'Completed', badge: 'badge' },
  cancelled: { label: 'Cancelled', badge: 'badge badge-danger' },
  declined: { label: 'Declined', badge: 'badge badge-danger' },
  expired: { label: 'Expired', badge: 'badge' },
  draft: { label: 'Draft', badge: 'badge badge-warn' },
  in_review: { label: 'In review', badge: 'badge badge-info' },
  published: { label: 'Live', badge: 'badge badge-ok' },
  paused: { label: 'Paused', badge: 'badge badge-warn' },
  rejected: { label: 'Rejected', badge: 'badge badge-danger' },
  archived: { label: 'Archived', badge: 'badge' },
  scheduled: { label: 'Scheduled', badge: 'badge badge-info' },
  processing: { label: 'Processing', badge: 'badge badge-info' },
  paid: { label: 'Paid', badge: 'badge badge-ok' },
  on_hold: { label: 'On hold', badge: 'badge badge-warn' },
  failed: { label: 'Failed', badge: 'badge badge-danger' },
  captured: { label: 'Paid', badge: 'badge badge-ok' },
  refunded: { label: 'Refunded', badge: 'badge' },
  partially_refunded: { label: 'Partly refunded', badge: 'badge badge-warn' },
  voided: { label: 'Voided', badge: 'badge' },
};

export function statusLabel(status: string): string {
  return STATUS_META[status]?.label ?? titleCase(status);
}

export function statusBadgeClass(status: string): string {
  return STATUS_META[status]?.badge ?? 'badge';
}

/** Guest summary: '4 guests · 1 infant · 2 pets' */
export function guestSummary(g: { adults: number; children: number; infants: number; pets: number }): string {
  const parts: string[] = [plural(g.adults + g.children, 'guest')];
  if (g.infants > 0) parts.push(plural(g.infants, 'infant'));
  if (g.pets > 0) parts.push(plural(g.pets, 'pet'));
  return parts.join(' · ');
}

export function initials(first: string, last?: string): string {
  return `${first?.[0] ?? ''}${last?.[0] ?? ''}`.toUpperCase() || '?';
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return new Date(utc(date).getTime() + days * 86400000).toISOString().slice(0, 10);
}

export function nightsBetween(from: string, to: string): number {
  return Math.round((utc(to).getTime() - utc(from).getTime()) / 86400000);
}
