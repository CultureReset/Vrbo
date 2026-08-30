/**
 * Module registry — the platform's main extension seam.
 *
 * Every commercial decision the marketplace makes (how a nightly rate is
 * resolved, which discounts stack, how tax is based, what the guest service
 * fee is, when money is taken, how search ranks) is expressed as a named
 * module with a documented interface. The default implementation of each is
 * registered at boot; swapping one is a single `registerModule` call and needs
 * no change anywhere else in the codebase.
 *
 *     import { registerModule } from '@vrbo/core';
 *     registerModule('serviceFee', myZeroFeeEngine);
 *
 * Tests use `withModules({...}, fn)` to override for one call without
 * disturbing global state.
 */

import type {
  AvailabilityDay,
  CalendarDate,
  CurrencyCode,
  FeeDefinition,
  GuestCounts,
  HouseRules,
  LengthOfStayDiscount,
  PaymentScheduleEntry,
  Promotion,
  Property,
  QuoteLine,
  QuoteNight,
  RateRule,
  SearchParams,
  SearchResult,
  TaxDefinition,
} from '@vrbo/shared/types';

// ---------------------------------------------------------------------------
// Tunable business configuration
// ---------------------------------------------------------------------------

export type PlatformConfig = {
  /** Guest-side marketplace fee, percent of (rent after discount + fees). */
  serviceFeePct: number;
  /** Cap on the guest service fee, in minor units. 0 disables the cap. */
  serviceFeeCap: number;
  /** Default host commission when an account has none set, in percent. */
  defaultCommissionPct: number;
  /** 'best_single' takes the largest applicable discount; 'stacked' applies all. */
  discountStrategy: 'best_single' | 'stacked';
  /** Stays further out than this take a deposit now and the balance later. */
  depositThresholdDays: number;
  /** Deposit share when the split applies, in percent. */
  depositPct: number;
  /** How many days before check-in the balance is charged. */
  balanceDueDaysBeforeCheckIn: number;
  /** How long a host has to answer a booking request. */
  pendingRequestTtlHours: number;
  /** Payout release delay measured from check-in. */
  payoutReleaseDaysAfterCheckIn: number;
  /** Currency used when nothing else specifies one. */
  defaultCurrency: CurrencyCode;
};

export const DEFAULT_CONFIG: PlatformConfig = {
  serviceFeePct: 12,
  serviceFeeCap: 0,
  defaultCommissionPct: 5,
  discountStrategy: 'best_single',
  depositThresholdDays: 60,
  depositPct: 50,
  balanceDueDaysBeforeCheckIn: 30,
  pendingRequestTtlHours: 24,
  payoutReleaseDaysAfterCheckIn: 1,
  defaultCurrency: 'USD',
};

let config: PlatformConfig = { ...DEFAULT_CONFIG };

export function getConfig(): PlatformConfig {
  return config;
}

export function configure(patch: Partial<PlatformConfig>): PlatformConfig {
  config = { ...config, ...patch };
  return config;
}

export function resetConfig(): void {
  config = { ...DEFAULT_CONFIG };
}

// ---------------------------------------------------------------------------
// Module interfaces
// ---------------------------------------------------------------------------

/** Context every pricing module receives. Read-only. */
export type PricingContext = {
  property: Property;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  nights: CalendarDate[];
  guests: GuestCounts;
  currency: CurrencyCode;
  availability: Map<CalendarDate, AvailabilityDay>;
  rateRules: RateRule[];
  losDiscounts: LengthOfStayDiscount[];
  promotions: Promotion[];
  fees: FeeDefinition[];
  taxes: TaxDefinition[];
  houseRules: HouseRules | null;
  /** Today, injected so quotes are reproducible in tests. */
  asOf: CalendarDate;
  config: PlatformConfig;
};

/** Resolves the price of every night in the stay. */
export type RateResolver = {
  name: string;
  resolve(ctx: PricingContext): QuoteNight[];
};

/** Produces negative-amount lines. `rent` is the pre-discount subtotal. */
export type DiscountEngine = {
  name: string;
  apply(ctx: PricingContext, rent: number): QuoteLine[];
};

/** Produces positive fee lines, excluding tax and the marketplace fee. */
export type FeeEngine = {
  name: string;
  apply(ctx: PricingContext, rentAfterDiscount: number): QuoteLine[];
};

/** Produces tax lines from the taxable components. */
export type TaxEngine = {
  name: string;
  apply(ctx: PricingContext, base: TaxableBase): QuoteLine[];
};

export type TaxableBase = {
  rent: number;
  cleaning: number;
  /** Only fees flagged `taxable`. */
  fees: number;
};

/** The marketplace's own guest-side fee. */
export type ServiceFeeEngine = {
  name: string;
  apply(ctx: PricingContext, rentAfterDiscount: number, feeTotal: number): QuoteLine | null;
};

/** Decides when the guest is charged. */
export type PaymentScheduler = {
  name: string;
  build(ctx: PricingContext, total: number): PaymentScheduleEntry[];
};

/** Orders search results. Returns a score and its breakdown for debugging. */
export type RankingStrategy = {
  name: string;
  score(result: Omit<SearchResult, 'score' | 'scoreBreakdown'>, params: SearchParams): {
    score: number;
    breakdown: Record<string, number>;
  };
};

export type ModuleMap = {
  rate: RateResolver;
  discount: DiscountEngine;
  fee: FeeEngine;
  tax: TaxEngine;
  serviceFee: ServiceFeeEngine;
  paymentSchedule: PaymentScheduler;
  ranking: RankingStrategy;
};

export type ModuleName = keyof ModuleMap;

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const registry: Partial<ModuleMap> = {};

export function registerModule<K extends ModuleName>(name: K, impl: ModuleMap[K]): void {
  registry[name] = impl;
}

export function getModule<K extends ModuleName>(name: K): ModuleMap[K] {
  const impl = registry[name];
  if (!impl) {
    throw new Error(
      `No implementation registered for module "${name}". ` +
        'Import "@vrbo/core" (which installs the defaults) before using the engines.',
    );
  }
  return impl as ModuleMap[K];
}

export function listModules(): { name: ModuleName; implementation: string }[] {
  return (Object.keys(registry) as ModuleName[]).map((name) => ({
    name,
    implementation: registry[name]?.name ?? 'unknown',
  }));
}

/** Temporarily swap modules and/or config for the duration of `fn`. */
export function withModules<T>(
  overrides: Partial<ModuleMap> & { config?: Partial<PlatformConfig> },
  fn: () => T,
): T {
  const previousModules = { ...registry };
  const previousConfig = config;
  const { config: configPatch, ...moduleOverrides } = overrides;
  Object.assign(registry, moduleOverrides);
  if (configPatch) config = { ...config, ...configPatch };
  try {
    return fn();
  } finally {
    for (const key of Object.keys(registry) as ModuleName[]) delete registry[key];
    Object.assign(registry, previousModules);
    config = previousConfig;
  }
}
