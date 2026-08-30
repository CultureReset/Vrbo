/**
 * Domain types — the single vocabulary shared by the database, the API,
 * the traveler frontend and the partner dashboard.
 *
 * No `enum` declarations anywhere: Node's type-stripping loader does not
 * execute TypeScript enums, so every closed set is a string-literal union
 * plus a runtime `const` array when the values are needed at runtime.
 */

import type { CalendarDate } from './dates.ts';
import type { CurrencyCode, Money } from './money.ts';

export type ID = string;

/** Fields every persisted row carries. */
export type Timestamped = {
  createdAt: string;
  updatedAt: string;
};

// ---------------------------------------------------------------------------
// Identity & access
// ---------------------------------------------------------------------------

export const ROLES = ['traveler', 'host', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export type User = Timestamped & {
  id: ID;
  email: string;
  /** Never leaves the API layer. */
  passwordHash?: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  /** A user may hold several roles: a host is also a traveler. */
  roles: Role[];
  locale: string;
  currency: CurrencyCode;
  emailVerifiedAt: string | null;
  phoneVerifiedAt: string | null;
  /** Government-ID check, gates instant booking on some listings. */
  identityVerifiedAt: string | null;
  status: UserStatus;
  lastLoginAt: string | null;
};

export const USER_STATUSES = ['active', 'suspended', 'deleted'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** A public projection — everything safe to hand to another user. */
export type PublicUser = {
  id: ID;
  firstName: string;
  lastInitial: string;
  avatarUrl: string | null;
  memberSince: string;
  identityVerified: boolean;
};

export type Session = {
  token: string;
  userId: ID;
  createdAt: string;
  expiresAt: string;
  userAgent: string | null;
};

// ---------------------------------------------------------------------------
// Partner accounts — the business entity that owns listings
// ---------------------------------------------------------------------------

/**
 * An Account is the billing/legal entity. A person signs up, an Account is
 * created, and Properties hang off the Account rather than off the User —
 * that is what lets a property manager hold hundreds of listings and invite
 * staff without re-keying anything.
 */
export type Account = Timestamped & {
  id: ID;
  /** Public-facing brand shown on listings. */
  displayName: string;
  legalName: string | null;
  type: AccountType;
  currency: CurrencyCode;
  /** Onboarding gate — no listing may go live until this is 'complete'. */
  onboardingStatus: OnboardingStatus;
  onboardingStep: OnboardingStep;
  payoutMethodId: ID | null;
  taxIdLast4: string | null;
  supportEmail: string | null;
  supportPhone: string | null;
  /** Commission the marketplace takes from the host, in percent. */
  commissionPct: number;
  status: AccountStatus;
};

export const ACCOUNT_TYPES = ['individual', 'company', 'property_manager'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const ACCOUNT_STATUSES = ['pending', 'active', 'suspended', 'closed'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const ONBOARDING_STATUSES = ['not_started', 'in_progress', 'in_review', 'complete'] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

/** Ordered — the partner wizard walks these in sequence. */
export const ONBOARDING_STEPS = [
  'account_type',
  'property_basics',
  'location',
  'layout',
  'amenities',
  'photos',
  'title_description',
  'pricing',
  'availability',
  'policies',
  'payout',
  'review',
  'published',
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const MEMBER_ROLES = ['owner', 'manager', 'coordinator', 'accountant', 'read_only'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** Join row: which users may act on which account, and how much they may do. */
export type AccountMember = Timestamped & {
  id: ID;
  accountId: ID;
  userId: ID;
  role: MemberRole;
  /** Empty array = access to every property on the account. */
  propertyIds: ID[];
  invitedAt: string;
  acceptedAt: string | null;
};

export type PayoutMethod = Timestamped & {
  id: ID;
  accountId: ID;
  type: PayoutMethodType;
  currency: CurrencyCode;
  /** Display only — real digits never touch this system. */
  last4: string;
  bankName: string | null;
  accountHolder: string;
  country: string;
  isDefault: boolean;
  verifiedAt: string | null;
};

export const PAYOUT_METHOD_TYPES = ['bank_transfer', 'paypal', 'check'] as const;
export type PayoutMethodType = (typeof PAYOUT_METHOD_TYPES)[number];

// ---------------------------------------------------------------------------
// Inventory — properties and their content
// ---------------------------------------------------------------------------

export type Property = Timestamped & {
  id: ID;
  accountId: ID;
  /** Human-facing reference shown in the PMS, e.g. "ASP-204". */
  reference: string;
  title: string;
  headline: string | null;
  description: string;
  propertyType: PropertyType;
  /** 'entire_place' is the Vrbo default; whole-home is the core promise. */
  spaceType: SpaceType;
  status: ListingStatus;
  /** Denormalised for search ranking; recomputed on review write. */
  ratingAvg: number | null;
  ratingCount: number;

  // Capacity & layout
  maxGuests: number;
  bedrooms: number;
  beds: number;
  bathrooms: number; // half-baths allowed, e.g. 2.5
  sizeSqft: number | null;

  // Location
  address1: string;
  address2: string | null;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  lat: number;
  lng: number;
  /** Public listings show an approximate pin until a booking is confirmed. */
  locationPrecision: LocationPrecision;
  timezone: string;

  // Commercial
  currency: CurrencyCode;
  baseNightlyRate: number; // minor units
  cleaningFee: number; // minor units
  /** Refundable hold, authorised not captured. */
  securityDeposit: number;
  cancellationPolicyId: ID;
  instantBook: boolean;

  publishedAt: string | null;
};

export const PROPERTY_TYPES = [
  'house',
  'apartment',
  'condo',
  'villa',
  'cabin',
  'cottage',
  'bungalow',
  'townhome',
  'chalet',
  'studio',
  'loft',
  'boat',
  'tiny_home',
  'camper',
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const SPACE_TYPES = ['entire_place', 'private_room', 'shared_room'] as const;
export type SpaceType = (typeof SPACE_TYPES)[number];

export const LISTING_STATUSES = [
  'draft',
  'in_review',
  'published',
  'paused',
  'rejected',
  'archived',
] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const LOCATION_PRECISIONS = ['exact', 'approximate'] as const;
export type LocationPrecision = (typeof LOCATION_PRECISIONS)[number];

export type PropertyPhoto = Timestamped & {
  id: ID;
  propertyId: ID;
  url: string;
  caption: string | null;
  /** Which room this photo documents — drives the gallery's grouping. */
  room: string | null;
  /** 0 is the hero image used on search cards and share previews. */
  position: number;
  width: number;
  height: number;
};

/** Amenity catalogue row — the master list, shared by every property. */
export type Amenity = {
  id: ID;
  code: string;
  label: string;
  category: AmenityCategory;
  /** Surfaced as a search filter chip when true. */
  filterable: boolean;
  icon: string;
};

export const AMENITY_CATEGORIES = [
  'popular',
  'kitchen',
  'bathroom',
  'bedroom',
  'entertainment',
  'outdoor',
  'parking',
  'safety',
  'accessibility',
  'family',
  'workspace',
  'location',
] as const;
export type AmenityCategory = (typeof AMENITY_CATEGORIES)[number];

export type PropertyAmenity = {
  propertyId: ID;
  amenityId: ID;
  /** Host-supplied nuance, e.g. "Heated, open May–Sept". */
  note: string | null;
};

/** One sleeping area, so the listing can render "Bedroom 2 · 1 queen". */
export type BedroomConfig = {
  id: ID;
  propertyId: ID;
  name: string;
  position: number;
  beds: { type: BedType; count: number }[];
};

export const BED_TYPES = ['king', 'queen', 'double', 'single', 'sofa_bed', 'bunk', 'crib'] as const;
export type BedType = (typeof BED_TYPES)[number];

/** Free-text house rules plus the structured flags search filters on. */
export type HouseRules = {
  propertyId: ID;
  checkInFrom: string; // 'HH:MM'
  checkInTo: string;
  checkOutBy: string;
  petsAllowed: boolean;
  petFee: number;
  maxPets: number;
  smokingAllowed: boolean;
  eventsAllowed: boolean;
  childrenWelcome: boolean;
  quietHoursFrom: string | null;
  quietHoursTo: string | null;
  minimumAge: number | null;
  additionalRules: string | null;
};

// ---------------------------------------------------------------------------
// Rates, availability and stay rules
// ---------------------------------------------------------------------------

/**
 * Per-night state. One row per property per date. This is the table the
 * calendar grid reads and the booking engine locks against.
 */
export type AvailabilityDay = {
  propertyId: ID;
  date: CalendarDate;
  status: AvailabilityStatus;
  /** Nightly price override for this specific date, in minor units. */
  rateOverride: number | null;
  /** Per-date minimum-stay override; falls back to the stay rule. */
  minNightsOverride: number | null;
  /** Set when status is 'booked' — lets the grid link night -> reservation. */
  bookingId: ID | null;
  note: string | null;
};

export const AVAILABILITY_STATUSES = ['available', 'booked', 'blocked', 'hold'] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

/**
 * A seasonal rate rule. Rules are evaluated in ascending `priority`; the
 * last match wins, so a Christmas rule with priority 100 beats a
 * "summer" rule at priority 10.
 */
export type RateRule = Timestamped & {
  id: ID;
  propertyId: ID;
  name: string;
  startDate: CalendarDate;
  endDate: CalendarDate;
  nightlyRate: number;
  /** Optional weekend uplift applied on Fri/Sat nights within the window. */
  weekendRate: number | null;
  minNights: number | null;
  priority: number;
  enabled: boolean;
};

/** Booking constraints. One row per property. */
export type StayRule = {
  propertyId: ID;
  minNights: number;
  maxNights: number;
  /** How many days ahead a guest must book, e.g. 1 = no same-day. */
  advanceNoticeDays: number;
  /** How far into the future the calendar is bookable. */
  bookingWindowDays: number;
  /** Days of week a stay may begin. Empty = any. 0=Sun. */
  checkInDays: number[];
  checkOutDays: number[];
  /** Nights that must be kept free between reservations. */
  turnoverDays: number;
};

/** Length-of-stay discount, e.g. 10% off 7+ nights. */
export type LengthOfStayDiscount = {
  id: ID;
  propertyId: ID;
  minNights: number;
  discountPct: number;
  enabled: boolean;
};

/** Time-bound promotion, e.g. an early-bird or last-minute deal. */
export type Promotion = Timestamped & {
  id: ID;
  propertyId: ID;
  name: string;
  type: PromotionType;
  discountPct: number;
  /** Stay dates the promo applies to. */
  stayFrom: CalendarDate;
  stayTo: CalendarDate;
  /** Booking dates the promo may be claimed on. */
  bookFrom: CalendarDate;
  bookTo: CalendarDate;
  /** For last_minute: fire when the stay is within N days. */
  withinDays: number | null;
  enabled: boolean;
};

export const PROMOTION_TYPES = ['early_bird', 'last_minute', 'custom'] as const;
export type PromotionType = (typeof PROMOTION_TYPES)[number];

/** A fee the host adds on top of the nightly rate. */
export type FeeDefinition = {
  id: ID;
  propertyId: ID;
  code: string;
  label: string;
  calculation: FeeCalculation;
  /** Minor units for flat fees, percent value for percentage fees. */
  value: number;
  /** Whether the fee counts toward the taxable base. */
  taxable: boolean;
  /** Charged to every guest, or only above a guest threshold. */
  appliesAboveGuests: number | null;
  refundable: boolean;
  enabled: boolean;
};

export const FEE_CALCULATIONS = [
  'flat', // once per stay
  'per_night',
  'per_guest_per_night',
  'per_guest', // once per stay per guest
  'percent_of_rent',
] as const;
export type FeeCalculation = (typeof FEE_CALCULATIONS)[number];

/** A tax the platform or host must collect. */
export type TaxDefinition = {
  id: ID;
  propertyId: ID;
  code: string;
  label: string;
  /** Percentage of the taxable base, or a flat per-night amount. */
  calculation: TaxCalculation;
  value: number;
  /** Which components the tax applies to. */
  appliesTo: TaxBase[];
  /** Some jurisdictions exempt stays over N nights. */
  exemptAfterNights: number | null;
  enabled: boolean;
};

export const TAX_CALCULATIONS = ['percent', 'flat_per_night', 'flat_per_stay'] as const;
export type TaxCalculation = (typeof TAX_CALCULATIONS)[number];

export const TAX_BASES = ['rent', 'fees', 'cleaning'] as const;
export type TaxBase = (typeof TAX_BASES)[number];

// ---------------------------------------------------------------------------
// Cancellation
// ---------------------------------------------------------------------------

/**
 * A policy is a named ladder of refund tiers. Tiers are evaluated by how many
 * days before check-in the cancellation lands; the first tier whose
 * `daysBeforeCheckIn` threshold is met applies.
 */
export type CancellationPolicy = {
  id: ID;
  code: string;
  label: string;
  description: string;
  tiers: CancellationTier[];
  /** Cleaning fee is refunded whenever the stay does not happen. */
  refundCleaningAlways: boolean;
  /** Marketplace service fee refundability. */
  refundServiceFee: boolean;
};

export type CancellationTier = {
  /** Cancel at least this many days before check-in to earn `refundPct`. */
  daysBeforeCheckIn: number;
  refundPct: number;
  label: string;
};

// ---------------------------------------------------------------------------
// Quoting — the price breakdown shown before a booking exists
// ---------------------------------------------------------------------------

export type QuoteRequest = {
  propertyId: ID;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  guests: GuestCounts;
  currency?: CurrencyCode;
  promoCode?: string | null;
};

export type GuestCounts = {
  adults: number;
  children: number;
  infants: number;
  pets: number;
};

/** One night's resolved price plus the rule that produced it. */
export type QuoteNight = {
  date: CalendarDate;
  amount: number;
  /** Which layer set this price — shown in the PMS rate inspector. */
  source: 'base' | 'rate_rule' | 'date_override';
  sourceId: ID | null;
};

export type QuoteLine = {
  code: string;
  label: string;
  kind: QuoteLineKind;
  amount: number; // minor units, negative for discounts
  /** Human explanation rendered under the line in the price breakdown. */
  detail: string | null;
};

export const QUOTE_LINE_KINDS = ['rent', 'discount', 'fee', 'tax', 'service_fee', 'deposit'] as const;
export type QuoteLineKind = (typeof QUOTE_LINE_KINDS)[number];

export type Quote = {
  propertyId: ID;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  nights: number;
  guests: GuestCounts;
  currency: CurrencyCode;
  perNight: QuoteNight[];
  lines: QuoteLine[];
  /** Sum of nightly rates before discounts. */
  subtotal: number;
  discountTotal: number;
  feeTotal: number;
  taxTotal: number;
  serviceFee: number;
  /** What the guest pays. */
  total: number;
  /** Refundable hold, excluded from `total`. */
  securityDeposit: number;
  /** What the host nets after commission — never sent to travelers. */
  hostPayout?: number;
  averageNightly: number;
  schedule: PaymentScheduleEntry[];
  cancellation: CancellationPolicy;
  /** Populated when the stay cannot be booked; `lines` will be empty. */
  errors: QuoteError[];
};

export type QuoteError = {
  code: QuoteErrorCode;
  message: string;
  meta?: Record<string, unknown>;
};

export const QUOTE_ERROR_CODES = [
  'unavailable',
  'min_nights',
  'max_nights',
  'max_guests',
  'advance_notice',
  'booking_window',
  'check_in_day',
  'check_out_day',
  'turnover',
  'pets_not_allowed',
  'invalid_range',
  'not_bookable',
] as const;
export type QuoteErrorCode = (typeof QUOTE_ERROR_CODES)[number];

export type PaymentScheduleEntry = {
  /** 'deposit' is taken at booking; 'balance' is auto-charged later. */
  kind: 'deposit' | 'balance' | 'full';
  dueDate: CalendarDate;
  amount: number;
  label: string;
};

// ---------------------------------------------------------------------------
// Bookings
// ---------------------------------------------------------------------------

export type Booking = Timestamped & {
  id: ID;
  /** Short human code shown to both sides, e.g. "HA-7Q2F4M". */
  reference: string;
  propertyId: ID;
  accountId: ID;
  travelerId: ID;
  status: BookingStatus;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  nights: number;
  guests: GuestCounts;
  currency: CurrencyCode;

  /** Frozen copy of the quote — prices must never drift after booking. */
  quote: Quote;
  total: number;
  paidToDate: number;
  refundedToDate: number;
  hostPayout: number;
  commission: number;

  /** How the reservation entered the system. */
  source: BookingSource;
  guestMessage: string | null;
  /** Set while status is 'pending' — host must answer before it lapses. */
  expiresAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: ID | null;
  cancellationReason: string | null;
};

export const BOOKING_STATUSES = [
  'inquiry', // guest asked a question, no dates held
  'pending', // request submitted, awaiting host decision
  'confirmed',
  'checked_in',
  'completed',
  'cancelled',
  'declined',
  'expired',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_SOURCES = ['web', 'mobile', 'ical_import', 'manual', 'api'] as const;
export type BookingSource = (typeof BOOKING_SOURCES)[number];

/** Names on the reservation, captured at checkout. */
export type BookingGuest = {
  id: ID;
  bookingId: ID;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  isPrimary: boolean;
};

// ---------------------------------------------------------------------------
// Money movement
// ---------------------------------------------------------------------------

export type Payment = Timestamped & {
  id: ID;
  bookingId: ID;
  kind: PaymentScheduleEntry['kind'];
  status: PaymentStatus;
  amount: number;
  currency: CurrencyCode;
  method: PaymentMethod;
  /** Display-only card tail. */
  last4: string | null;
  dueDate: CalendarDate;
  capturedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  /** OUR idempotency key, generated before the processor is called. */
  externalRef: string;

  /** Which processor handled this — 'simulated' until one is configured. */
  provider: string;
  /** THEIR charge id. What a later refund must be issued against. */
  providerRef: string | null;
  /** Tokenised instrument held at the processor. Never a card number. */
  instrumentToken: string | null;
  brand: string | null;
  /** Set when the issuer wants 3-D Secure; the client completes the challenge. */
  clientSecret: string | null;
};

export const PAYMENT_STATUSES = [
  'scheduled',
  'authorized',
  'captured',
  'failed',
  'refunded',
  'partially_refunded',
  'voided',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ['card', 'bank_transfer', 'paypal', 'manual'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type Refund = Timestamped & {
  id: ID;
  paymentId: ID;
  bookingId: ID;
  amount: number;
  currency: CurrencyCode;
  reason: string;
  status: 'pending' | 'completed' | 'failed';
  processedAt: string | null;
  provider: string;
  providerRef: string | null;
};

/**
 * A payout batch to a host. Vrbo-style: released shortly after check-in,
 * so the ledger has to survive a cancellation that lands mid-flight.
 */
export type Payout = Timestamped & {
  id: ID;
  accountId: ID;
  payoutMethodId: ID;
  status: PayoutStatus;
  currency: CurrencyCode;
  grossAmount: number;
  commissionAmount: number;
  adjustmentAmount: number;
  netAmount: number;
  periodStart: CalendarDate;
  periodEnd: CalendarDate;
  scheduledFor: CalendarDate;
  paidAt: string | null;
  reference: string;
};

export const PAYOUT_STATUSES = ['scheduled', 'processing', 'paid', 'failed', 'on_hold'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export type PayoutLine = {
  id: ID;
  payoutId: ID;
  bookingId: ID | null;
  kind: PayoutLineKind;
  label: string;
  amount: number; // signed
};

export const PAYOUT_LINE_KINDS = [
  'booking_rent',
  'booking_fees',
  'commission',
  'refund_clawback',
  'adjustment',
  'tax_withheld',
] as const;
export type PayoutLineKind = (typeof PAYOUT_LINE_KINDS)[number];

// ---------------------------------------------------------------------------
// Messaging
// ---------------------------------------------------------------------------

export type Conversation = Timestamped & {
  id: ID;
  propertyId: ID;
  accountId: ID;
  travelerId: ID;
  bookingId: ID | null;
  subject: string;
  lastMessageAt: string;
  lastMessagePreview: string;
  travelerUnread: number;
  hostUnread: number;
  status: 'open' | 'archived';
};

export type Message = Timestamped & {
  id: ID;
  conversationId: ID;
  senderId: ID;
  senderRole: 'traveler' | 'host' | 'system';
  body: string;
  /** System messages carry a machine-readable event for rendering cards. */
  systemEvent: string | null;
  readAt: string | null;
  attachments: { url: string; name: string }[];
};

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

export type Review = Timestamped & {
  id: ID;
  bookingId: ID;
  propertyId: ID;
  authorId: ID;
  /** Guest reviewing the stay, or host reviewing the guest. */
  direction: 'guest_to_host' | 'host_to_guest';
  overall: number; // 1..5
  categories: ReviewCategories | null;
  title: string | null;
  body: string;
  /** Reviews stay hidden until both sides submit or the window closes. */
  publishedAt: string | null;
  response: string | null;
  responseAt: string | null;
  status: 'pending' | 'published' | 'hidden' | 'flagged';
};

export type ReviewCategories = {
  cleanliness: number;
  accuracy: number;
  checkIn: number;
  communication: number;
  location: number;
  value: number;
};

// ---------------------------------------------------------------------------
// Traveler extras
// ---------------------------------------------------------------------------

export type Wishlist = Timestamped & {
  id: ID;
  userId: ID;
  name: string;
  propertyIds: ID[];
};

export type SavedSearch = Timestamped & {
  id: ID;
  userId: ID;
  name: string;
  params: SearchParams;
  alertsEnabled: boolean;
};

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export type SearchParams = {
  /** Free-text destination; matched against city/region/country. */
  q?: string;
  checkIn?: CalendarDate;
  checkOut?: CalendarDate;
  adults?: number;
  children?: number;
  infants?: number;
  pets?: number;
  minPrice?: number;
  maxPrice?: number;
  bedrooms?: number;
  bathrooms?: number;
  propertyTypes?: PropertyType[];
  amenities?: string[];
  instantBook?: boolean;
  petsAllowed?: boolean;
  minRating?: number;
  /** Map viewport filter. */
  bounds?: { north: number; south: number; east: number; west: number };
  sort?: SearchSort;
  page?: number;
  pageSize?: number;
};

export const SEARCH_SORTS = [
  'recommended',
  'price_asc',
  'price_desc',
  'rating_desc',
  'distance_asc',
  'newest',
] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

/** A property as it appears in a result list — enough to render a card. */
export type SearchResult = {
  property: PropertySummary;
  /** Present only when the search carried dates. */
  quote: SearchQuoteSummary | null;
  /** Why this ranked where it did — surfaced in the admin ranking debugger. */
  score: number;
  scoreBreakdown: Record<string, number>;
};

export type PropertySummary = {
  id: ID;
  title: string;
  propertyType: PropertyType;
  city: string;
  region: string;
  country: string;
  lat: number;
  lng: number;
  maxGuests: number;
  bedrooms: number;
  bathrooms: number;
  ratingAvg: number | null;
  ratingCount: number;
  instantBook: boolean;
  photos: { url: string; caption: string | null }[];
  amenityCodes: string[];
  baseNightlyRate: number;
  currency: CurrencyCode;
};

export type SearchQuoteSummary = {
  nights: number;
  averageNightly: number;
  total: number;
  currency: CurrencyCode;
  available: boolean;
  /** Populated when unavailable, so the card can explain itself. */
  reason: QuoteErrorCode | null;
};

export type SearchResponse = {
  results: SearchResult[];
  total: number;
  page: number;
  pageSize: number;
  /** Facet counts powering the filter sheet's badges. */
  facets: SearchFacets;
  /** Bounding box of the result set, for map auto-fit. */
  bounds: { north: number; south: number; east: number; west: number } | null;
};

export type SearchFacets = {
  propertyTypes: { value: string; count: number }[];
  amenities: { value: string; count: number }[];
  priceHistogram: { bucket: number; count: number }[];
  bedrooms: { value: number; count: number }[];
};

// ---------------------------------------------------------------------------
// Channel sync (iCal) — how the PMS avoids double-bookings across sites
// ---------------------------------------------------------------------------

export type ChannelConnection = Timestamped & {
  id: ID;
  propertyId: ID;
  channel: string;
  direction: 'import' | 'export' | 'both';
  icalUrl: string | null;
  exportToken: string;
  lastSyncedAt: string | null;
  lastSyncStatus: 'ok' | 'error' | 'never' | null;
  lastSyncError: string | null;
  enabled: boolean;
};

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

/** Append-only. Every state change a human would ask "who did that?" about. */
export type AuditEvent = {
  id: ID;
  at: string;
  actorId: ID | null;
  actorRole: Role | 'system';
  action: string;
  entityType: string;
  entityId: ID;
  /** Shallow before/after diff, JSON-encoded at rest. */
  changes: Record<string, { from: unknown; to: unknown }> | null;
  ip: string | null;
};

// ---------------------------------------------------------------------------
// API envelope
// ---------------------------------------------------------------------------

export type ApiError = {
  error: {
    code: string;
    message: string;
    /** Field-level messages, keyed by dotted path, for form rendering. */
    fields?: Record<string, string>;
  };
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
};

// ---------------------------------------------------------------------------
// Composites — assembled server-side so a page renders from one round trip
// ---------------------------------------------------------------------------

/** Everything the public listing page and the listing editor both need. */
export type PropertyDetail = {
  property: Property;
  photos: PropertyPhoto[];
  amenities: (Amenity & { note: string | null })[];
  bedroomConfig: BedroomConfig[];
  houseRules: HouseRules | null;
  stayRule: StayRule | null;
  fees: FeeDefinition[];
  taxes: TaxDefinition[];
  losDiscounts: LengthOfStayDiscount[];
  promotions: Promotion[];
  cancellationPolicy: CancellationPolicy | null;
  host: HostProfile;
  reviews: ReviewSummary;
};

export type HostProfile = {
  accountId: ID;
  displayName: string;
  type: AccountType;
  memberSince: string;
  supportEmail: string | null;
  supportPhone: string | null;
  /** Listings this account has published — shown as "More from this host". */
  listingCount: number;
  owner: PublicUser | null;
};

export type ReviewSummary = {
  average: number | null;
  count: number;
  /** Category averages across every published guest review. */
  categories: ReviewCategories | null;
  /** How many reviews sit at each star value, 5 -> 1. */
  distribution: Record<string, number>;
  recent: PublicReview[];
};

export type PublicReview = {
  id: ID;
  overall: number;
  categories: ReviewCategories | null;
  title: string | null;
  body: string;
  createdAt: string;
  publishedAt: string | null;
  author: PublicUser | null;
  /** Length of the stay being reviewed, e.g. "5 nights in June 2026". */
  stayLabel: string | null;
  response: string | null;
  responseAt: string | null;
};

/** The PMS calendar payload: one entry per night with everything merged in. */
export type CalendarNight = {
  date: CalendarDate;
  status: AvailabilityStatus;
  /** Resolved price after rate rules and per-date overrides. */
  rate: number;
  rateSource: 'base' | 'rate_rule' | 'date_override';
  rateRuleName: string | null;
  minNights: number;
  bookingId: ID | null;
  bookingReference: string | null;
  guestName: string | null;
  note: string | null;
  /** True on the first night of a reservation — drives the grid's pill start. */
  isCheckIn: boolean;
  isCheckOut: boolean;
};

// ---------------------------------------------------------------------------
// Housekeeping & operations
// ---------------------------------------------------------------------------

export const STAFF_ROLES = ['cleaner', 'maintenance', 'inspector', 'manager'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/**
 * Someone who does the work. Deliberately not a platform user: most cleaners
 * never sign in. `userId` links them to an account member when they do.
 */
export type Staff = Timestamped & {
  id: ID;
  accountId: ID;
  userId: ID | null;
  name: string;
  email: string | null;
  phone: string | null;
  role: StaffRole;
  /** Empty means available for every property on the account. */
  propertyIds: ID[];
  /** Minor units per completed job. */
  defaultRate: number;
  color: string;
  active: boolean;
  notes: string | null;
};

export const TASK_KINDS = [
  'turnover',
  'deep_clean',
  'inspection',
  'maintenance',
  'restock',
  'custom',
] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const TASK_STATUSES = [
  'unassigned',
  'assigned',
  'in_progress',
  'blocked',
  'done',
  'verified',
  'cancelled',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export type ChecklistItem = {
  id: string;
  label: string;
  room: string | null;
  required: boolean;
  done: boolean;
  doneAt: string | null;
};

export type TaskTemplate = Timestamped & {
  id: ID;
  accountId: ID;
  /** null applies the template to every property on the account. */
  propertyId: ID | null;
  name: string;
  kind: TaskKind;
  items: Omit<ChecklistItem, 'done' | 'doneAt'>[];
  durationMin: number;
  active: boolean;
};

export type Task = Timestamped & {
  id: ID;
  accountId: ID;
  propertyId: ID;
  bookingId: ID | null;
  templateId: ID | null;
  staffId: ID | null;

  kind: TaskKind;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;

  dueDate: CalendarDate;
  /** 'HH:MM' window within the due date, e.g. between checkout and check-in. */
  windowFrom: string | null;
  windowTo: string | null;
  durationMin: number;

  checklist: ChecklistItem[];
  notes: string | null;
  photos: { url: string; caption: string | null }[];

  cost: number;
  /** Checkout and the next check-in fall on the same date. */
  isSameDay: boolean;

  startedAt: string | null;
  completedAt: string | null;
  verifiedAt: string | null;
  verifiedBy: ID | null;
  blockedReason: string | null;
};

export type TaskEvent = {
  id: ID;
  taskId: ID;
  at: string;
  actorId: ID | null;
  actorName: string | null;
  action: string;
  detail: string | null;
};

/** A task with the context an operations screen needs beside it. */
export type TaskWithContext = {
  task: Task;
  property: { id: ID; title: string; reference: string; city: string; region: string } | null;
  staff: { id: ID; name: string; color: string; phone: string | null } | null;
  booking: {
    id: ID;
    reference: string;
    checkOut: CalendarDate;
    guestName: string | null;
  } | null;
  /** The reservation arriving after this job, if any — the real deadline. */
  nextArrival: { id: ID; reference: string; checkIn: CalendarDate } | null;
};

export type HousekeepingBoard = {
  from: CalendarDate;
  to: CalendarDate;
  tasks: TaskWithContext[];
  staff: Staff[];
  counts: Record<TaskStatus, number>;
  /** Jobs due today or earlier that are not finished. */
  overdue: number;
  /** Same-day turnovers in the window — the ones that go wrong. */
  sameDay: number;
  unassigned: number;
};
