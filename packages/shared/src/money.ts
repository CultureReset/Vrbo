/**
 * Money — integer minor units (cents). Never use floats for money.
 *
 * Every price in this platform is stored and transported as an integer number
 * of minor units plus an ISO-4217 currency code. Rounding happens once, at the
 * edge of a calculation, using the `half-up` rule that finance teams expect.
 */

export type CurrencyCode = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'MXN';

export type Money = {
  /** Integer minor units, e.g. 12345 === $123.45 */
  amount: number;
  currency: CurrencyCode;
};

/** Minor-unit exponent per currency. All supported currencies are 2-decimal. */
const EXPONENT: Record<CurrencyCode, number> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  CAD: 2,
  AUD: 2,
  MXN: 2,
};

const SYMBOL: Record<CurrencyCode, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  CAD: 'CA$',
  AUD: 'A$',
  MXN: 'MX$',
};

export function money(amount: number, currency: CurrencyCode = 'USD'): Money {
  if (!Number.isInteger(amount)) {
    throw new TypeError(`Money.amount must be an integer in minor units, got ${amount}`);
  }
  return { amount, currency };
}

export function zero(currency: CurrencyCode = 'USD'): Money {
  return { amount: 0, currency };
}

/** Build Money from a major-unit decimal (e.g. 123.45 -> 12345 cents). */
export function fromMajor(value: number, currency: CurrencyCode = 'USD'): Money {
  return money(roundHalfUp(value * 10 ** EXPONENT[currency]), currency);
}

/** Convert to a major-unit float. For display/serialisation only. */
export function toMajor(m: Money): number {
  return m.amount / 10 ** EXPONENT[m.currency];
}

function assertSame(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function add(...parts: Money[]): Money {
  if (parts.length === 0) return zero();
  const [head, ...rest] = parts;
  let total = head.amount;
  for (const p of rest) {
    assertSame(head, p);
    total += p.amount;
  }
  return { amount: total, currency: head.currency };
}

export function subtract(a: Money, b: Money): Money {
  assertSame(a, b);
  return { amount: a.amount - b.amount, currency: a.currency };
}

/** Multiply by a scalar (e.g. nights). Rounds half-up to whole minor units. */
export function multiply(m: Money, factor: number): Money {
  return { amount: roundHalfUp(m.amount * factor), currency: m.currency };
}

/** Take a percentage, e.g. percent(m, 12.5) for 12.5%. */
export function percent(m: Money, pct: number): Money {
  return { amount: roundHalfUp((m.amount * pct) / 100), currency: m.currency };
}

export function negate(m: Money): Money {
  return { amount: -m.amount, currency: m.currency };
}

export function isZero(m: Money): boolean {
  return m.amount === 0;
}

export function isNegative(m: Money): boolean {
  return m.amount < 0;
}

export function compare(a: Money, b: Money): number {
  assertSame(a, b);
  return a.amount - b.amount;
}

export function max(a: Money, b: Money): Money {
  return compare(a, b) >= 0 ? a : b;
}

export function min(a: Money, b: Money): Money {
  return compare(a, b) <= 0 ? a : b;
}

/**
 * Split an amount into n parts without losing or inventing a cent.
 * Remainder cents are distributed one-per-part from the front.
 * Used for instalment payment schedules.
 */
export function allocate(m: Money, parts: number): Money[] {
  if (parts <= 0) throw new RangeError('parts must be > 0');
  const base = Math.trunc(m.amount / parts);
  let remainder = m.amount - base * parts;
  const out: Money[] = [];
  for (let i = 0; i < parts; i++) {
    const extra = remainder > 0 ? 1 : remainder < 0 ? -1 : 0;
    remainder -= extra;
    out.push({ amount: base + extra, currency: m.currency });
  }
  return out;
}

/**
 * Split by integer weights (e.g. [70, 30] for a 70/30 deposit split),
 * preserving the exact total.
 */
export function allocateByWeights(m: Money, weights: number[]): Money[] {
  const total = weights.reduce((s, w) => s + w, 0);
  if (total <= 0) throw new RangeError('weights must sum to > 0');
  const out: Money[] = [];
  let assigned = 0;
  for (let i = 0; i < weights.length; i++) {
    if (i === weights.length - 1) {
      out.push({ amount: m.amount - assigned, currency: m.currency });
    } else {
      const share = Math.trunc((m.amount * weights[i]) / total);
      assigned += share;
      out.push({ amount: share, currency: m.currency });
    }
  }
  return out;
}

/** Banker-unfriendly but human-expected: 0.5 always rounds away from zero. */
export function roundHalfUp(n: number): number {
  return n < 0 ? -Math.round(-n) : Math.round(n);
}

export function format(m: Money, locale = 'en-US'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: m.currency,
    minimumFractionDigits: EXPONENT[m.currency],
  }).format(toMajor(m));
}

/** Compact display used in search cards: "$248" (no cents when whole). */
export function formatCompact(m: Money, locale = 'en-US'): string {
  const major = toMajor(m);
  if (Number.isInteger(major)) {
    return `${SYMBOL[m.currency]}${new Intl.NumberFormat(locale).format(major)}`;
  }
  return format(m, locale);
}

export function symbolFor(currency: CurrencyCode): string {
  return SYMBOL[currency];
}
