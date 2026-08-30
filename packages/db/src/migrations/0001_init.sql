-- ============================================================================
-- 0001_init — core schema
--
-- Conventions used throughout:
--   * IDs are prefixed text (usr_, prp_, bkg_ ...) generated in the app layer.
--   * Money is INTEGER minor units (cents). Never REAL.
--   * Booleans are INTEGER 0/1.
--   * Timestamps are TEXT ISO-8601 UTC ('2026-06-01T12:00:00.000Z').
--   * Stay dates are TEXT 'YYYY-MM-DD' civil dates, never timestamps.
--   * Small closed lists are enforced with CHECK constraints so bad data
--     cannot enter even through a direct SQL console.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------

CREATE TABLE users (
  id                    TEXT PRIMARY KEY,
  email                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash         TEXT NOT NULL,
  first_name            TEXT NOT NULL,
  last_name             TEXT NOT NULL,
  phone                 TEXT,
  avatar_url            TEXT,
  -- CSV of roles: a single user is commonly 'traveler,host'.
  roles                 TEXT NOT NULL DEFAULT 'traveler',
  locale                TEXT NOT NULL DEFAULT 'en-US',
  currency              TEXT NOT NULL DEFAULT 'USD',
  email_verified_at     TEXT,
  phone_verified_at     TEXT,
  identity_verified_at  TEXT,
  status                TEXT NOT NULL DEFAULT 'active'
                          CHECK (status IN ('active','suspended','deleted')),
  last_login_at         TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE TABLE sessions (
  token       TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_agent  TEXT,
  ip          TEXT,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expiry ON sessions(expires_at);

-- ---------------------------------------------------------------------------
-- Partner accounts
--
-- The Account is the business entity. Listings hang off the Account, never
-- off a User, which is what lets a property manager hold many listings and
-- invite staff without re-keying anything.
-- ---------------------------------------------------------------------------

CREATE TABLE accounts (
  id                 TEXT PRIMARY KEY,
  display_name       TEXT NOT NULL,
  legal_name         TEXT,
  type               TEXT NOT NULL DEFAULT 'individual'
                       CHECK (type IN ('individual','company','property_manager')),
  currency           TEXT NOT NULL DEFAULT 'USD',
  onboarding_status  TEXT NOT NULL DEFAULT 'not_started'
                       CHECK (onboarding_status IN ('not_started','in_progress','in_review','complete')),
  onboarding_step    TEXT NOT NULL DEFAULT 'account_type',
  payout_method_id   TEXT,
  tax_id_last4       TEXT,
  support_email      TEXT,
  support_phone      TEXT,
  -- Marketplace commission withheld from each booking, in percent.
  commission_pct     REAL NOT NULL DEFAULT 5.0,
  status             TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','active','suspended','closed')),
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE TABLE account_members (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          TEXT NOT NULL DEFAULT 'owner'
                  CHECK (role IN ('owner','manager','coordinator','accountant','read_only')),
  -- CSV of property ids. Empty string = every property on the account.
  property_ids  TEXT NOT NULL DEFAULT '',
  invited_at    TEXT NOT NULL,
  accepted_at   TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (account_id, user_id)
);
CREATE INDEX idx_members_user ON account_members(user_id);

CREATE TABLE payout_methods (
  id              TEXT PRIMARY KEY,
  account_id      TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  type            TEXT NOT NULL CHECK (type IN ('bank_transfer','paypal','check')),
  currency        TEXT NOT NULL DEFAULT 'USD',
  -- Display tail only. Full instrument details never touch this database.
  last4           TEXT NOT NULL,
  bank_name       TEXT,
  account_holder  TEXT NOT NULL,
  country         TEXT NOT NULL DEFAULT 'US',
  is_default      INTEGER NOT NULL DEFAULT 0,
  verified_at     TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_payout_methods_account ON payout_methods(account_id);

-- ---------------------------------------------------------------------------
-- Cancellation policies — global catalogue, referenced by properties
-- ---------------------------------------------------------------------------

CREATE TABLE cancellation_policies (
  id                      TEXT PRIMARY KEY,
  code                    TEXT NOT NULL UNIQUE,
  label                   TEXT NOT NULL,
  description             TEXT NOT NULL,
  -- JSON array of { daysBeforeCheckIn, refundPct, label }, evaluated in order.
  tiers                   TEXT NOT NULL,
  refund_cleaning_always  INTEGER NOT NULL DEFAULT 1,
  refund_service_fee      INTEGER NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------

CREATE TABLE properties (
  id                    TEXT PRIMARY KEY,
  account_id            TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reference             TEXT NOT NULL UNIQUE,
  title                 TEXT NOT NULL,
  headline              TEXT,
  description           TEXT NOT NULL DEFAULT '',
  property_type         TEXT NOT NULL DEFAULT 'house',
  space_type            TEXT NOT NULL DEFAULT 'entire_place'
                          CHECK (space_type IN ('entire_place','private_room','shared_room')),
  status                TEXT NOT NULL DEFAULT 'draft'
                          CHECK (status IN ('draft','in_review','published','paused','rejected','archived')),

  -- Denormalised review aggregates. Recomputed whenever a review publishes;
  -- search ranking reads these instead of aggregating on every query.
  rating_avg            REAL,
  rating_count          INTEGER NOT NULL DEFAULT 0,

  max_guests            INTEGER NOT NULL DEFAULT 2,
  bedrooms              INTEGER NOT NULL DEFAULT 1,
  beds                  INTEGER NOT NULL DEFAULT 1,
  bathrooms             REAL NOT NULL DEFAULT 1,
  size_sqft             INTEGER,

  address1              TEXT NOT NULL DEFAULT '',
  address2              TEXT,
  city                  TEXT NOT NULL DEFAULT '',
  region                TEXT NOT NULL DEFAULT '',
  postal_code           TEXT NOT NULL DEFAULT '',
  country               TEXT NOT NULL DEFAULT 'US',
  lat                   REAL NOT NULL DEFAULT 0,
  lng                   REAL NOT NULL DEFAULT 0,
  -- Public listings show an approximate pin until a booking is confirmed.
  location_precision    TEXT NOT NULL DEFAULT 'approximate'
                          CHECK (location_precision IN ('exact','approximate')),
  timezone              TEXT NOT NULL DEFAULT 'America/New_York',

  currency              TEXT NOT NULL DEFAULT 'USD',
  base_nightly_rate     INTEGER NOT NULL DEFAULT 0,
  cleaning_fee          INTEGER NOT NULL DEFAULT 0,
  security_deposit      INTEGER NOT NULL DEFAULT 0,
  cancellation_policy_id TEXT REFERENCES cancellation_policies(id),
  instant_book          INTEGER NOT NULL DEFAULT 0,

  published_at          TEXT,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_properties_account ON properties(account_id);
CREATE INDEX idx_properties_status ON properties(status);
-- Geo bounding-box queries for the map view.
CREATE INDEX idx_properties_geo ON properties(lat, lng);
CREATE INDEX idx_properties_city ON properties(city COLLATE NOCASE);

CREATE TABLE property_photos (
  id           TEXT PRIMARY KEY,
  property_id  TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  url          TEXT NOT NULL,
  caption      TEXT,
  room         TEXT,
  -- position 0 is the hero image used on cards and share previews.
  position     INTEGER NOT NULL DEFAULT 0,
  width        INTEGER NOT NULL DEFAULT 1600,
  height       INTEGER NOT NULL DEFAULT 1067,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX idx_photos_property ON property_photos(property_id, position);

-- Master amenity catalogue, shared by every property.
CREATE TABLE amenities (
  id          TEXT PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  label       TEXT NOT NULL,
  category    TEXT NOT NULL,
  filterable  INTEGER NOT NULL DEFAULT 0,
  icon        TEXT NOT NULL DEFAULT 'dot'
);

CREATE TABLE property_amenities (
  property_id  TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  amenity_id   TEXT NOT NULL REFERENCES amenities(id) ON DELETE CASCADE,
  note         TEXT,
  PRIMARY KEY (property_id, amenity_id)
);

CREATE TABLE bedrooms (
  id           TEXT PRIMARY KEY,
  property_id  TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  position     INTEGER NOT NULL DEFAULT 0,
  -- JSON array of { type, count }.
  beds         TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX idx_bedrooms_property ON bedrooms(property_id, position);

CREATE TABLE house_rules (
  property_id      TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  check_in_from    TEXT NOT NULL DEFAULT '16:00',
  check_in_to      TEXT NOT NULL DEFAULT '21:00',
  check_out_by     TEXT NOT NULL DEFAULT '10:00',
  pets_allowed     INTEGER NOT NULL DEFAULT 0,
  pet_fee          INTEGER NOT NULL DEFAULT 0,
  max_pets         INTEGER NOT NULL DEFAULT 0,
  smoking_allowed  INTEGER NOT NULL DEFAULT 0,
  events_allowed   INTEGER NOT NULL DEFAULT 0,
  children_welcome INTEGER NOT NULL DEFAULT 1,
  quiet_hours_from TEXT,
  quiet_hours_to   TEXT,
  minimum_age      INTEGER,
  additional_rules TEXT
);

-- ---------------------------------------------------------------------------
-- Rates, availability and stay rules
-- ---------------------------------------------------------------------------

-- One row per property per night. This is the table the PMS calendar grid
-- renders and the booking engine locks against to prevent double-booking.
CREATE TABLE availability_days (
  property_id          TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  date                 TEXT NOT NULL,
  status               TEXT NOT NULL DEFAULT 'available'
                         CHECK (status IN ('available','booked','blocked','hold')),
  rate_override        INTEGER,
  min_nights_override  INTEGER,
  booking_id           TEXT,
  note                 TEXT,
  PRIMARY KEY (property_id, date)
);
CREATE INDEX idx_availability_date ON availability_days(date, status);
CREATE INDEX idx_availability_booking ON availability_days(booking_id);

-- Seasonal pricing. Rules are evaluated in ascending priority; the last
-- matching rule wins, so a Christmas rule at priority 100 beats summer at 10.
CREATE TABLE rate_rules (
  id            TEXT PRIMARY KEY,
  property_id   TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  start_date    TEXT NOT NULL,
  end_date      TEXT NOT NULL,
  nightly_rate  INTEGER NOT NULL,
  weekend_rate  INTEGER,
  min_nights    INTEGER,
  priority      INTEGER NOT NULL DEFAULT 0,
  enabled       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_rate_rules_property ON rate_rules(property_id, priority);

CREATE TABLE stay_rules (
  property_id          TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  min_nights           INTEGER NOT NULL DEFAULT 1,
  max_nights           INTEGER NOT NULL DEFAULT 365,
  advance_notice_days  INTEGER NOT NULL DEFAULT 0,
  booking_window_days  INTEGER NOT NULL DEFAULT 540,
  -- CSV of weekday numbers (0=Sun). Empty = any day permitted.
  check_in_days        TEXT NOT NULL DEFAULT '',
  check_out_days       TEXT NOT NULL DEFAULT '',
  turnover_days        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE los_discounts (
  id           TEXT PRIMARY KEY,
  property_id  TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  min_nights   INTEGER NOT NULL,
  discount_pct REAL NOT NULL,
  enabled      INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_los_property ON los_discounts(property_id, min_nights);

CREATE TABLE promotions (
  id           TEXT PRIMARY KEY,
  property_id  TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  type         TEXT NOT NULL CHECK (type IN ('early_bird','last_minute','custom')),
  discount_pct REAL NOT NULL,
  stay_from    TEXT NOT NULL,
  stay_to      TEXT NOT NULL,
  book_from    TEXT NOT NULL,
  book_to      TEXT NOT NULL,
  within_days  INTEGER,
  enabled      INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX idx_promotions_property ON promotions(property_id);

CREATE TABLE fee_definitions (
  id                   TEXT PRIMARY KEY,
  property_id          TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code                 TEXT NOT NULL,
  label                TEXT NOT NULL,
  calculation          TEXT NOT NULL
                         CHECK (calculation IN ('flat','per_night','per_guest_per_night','per_guest','percent_of_rent')),
  -- Minor units for flat calculations, percent value for percent_of_rent.
  value                INTEGER NOT NULL DEFAULT 0,
  taxable              INTEGER NOT NULL DEFAULT 1,
  applies_above_guests INTEGER,
  refundable           INTEGER NOT NULL DEFAULT 0,
  enabled              INTEGER NOT NULL DEFAULT 1,
  UNIQUE (property_id, code)
);

CREATE TABLE tax_definitions (
  id                   TEXT PRIMARY KEY,
  property_id          TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  code                 TEXT NOT NULL,
  label                TEXT NOT NULL,
  calculation          TEXT NOT NULL
                         CHECK (calculation IN ('percent','flat_per_night','flat_per_stay')),
  value                INTEGER NOT NULL DEFAULT 0,
  -- CSV subset of rent,fees,cleaning describing the taxable base.
  applies_to           TEXT NOT NULL DEFAULT 'rent',
  exempt_after_nights  INTEGER,
  enabled              INTEGER NOT NULL DEFAULT 1,
  UNIQUE (property_id, code)
);

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------

CREATE TABLE bookings (
  id                   TEXT PRIMARY KEY,
  reference            TEXT NOT NULL UNIQUE,
  property_id          TEXT NOT NULL REFERENCES properties(id),
  account_id           TEXT NOT NULL REFERENCES accounts(id),
  traveler_id          TEXT NOT NULL REFERENCES users(id),
  status               TEXT NOT NULL DEFAULT 'pending'
                         CHECK (status IN ('inquiry','pending','confirmed','checked_in','completed','cancelled','declined','expired')),
  check_in             TEXT NOT NULL,
  check_out            TEXT NOT NULL,
  nights               INTEGER NOT NULL,
  -- JSON { adults, children, infants, pets }.
  guests               TEXT NOT NULL DEFAULT '{}',
  currency             TEXT NOT NULL DEFAULT 'USD',

  -- Frozen quote. Prices must never drift after a booking is taken, so the
  -- entire computed breakdown is snapshotted here as JSON.
  quote                TEXT NOT NULL DEFAULT '{}',
  total                INTEGER NOT NULL DEFAULT 0,
  paid_to_date         INTEGER NOT NULL DEFAULT 0,
  refunded_to_date     INTEGER NOT NULL DEFAULT 0,
  host_payout          INTEGER NOT NULL DEFAULT 0,
  commission           INTEGER NOT NULL DEFAULT 0,

  source               TEXT NOT NULL DEFAULT 'web'
                         CHECK (source IN ('web','mobile','ical_import','manual','api')),
  guest_message        TEXT,
  expires_at           TEXT,
  confirmed_at         TEXT,
  cancelled_at         TEXT,
  cancelled_by         TEXT,
  cancellation_reason  TEXT,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX idx_bookings_property_dates ON bookings(property_id, check_in, check_out);
CREATE INDEX idx_bookings_traveler ON bookings(traveler_id, status);
CREATE INDEX idx_bookings_account ON bookings(account_id, status);
CREATE INDEX idx_bookings_status_checkin ON bookings(status, check_in);

CREATE TABLE booking_guests (
  id          TEXT PRIMARY KEY,
  booking_id  TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  first_name  TEXT NOT NULL,
  last_name   TEXT NOT NULL,
  email       TEXT,
  phone       TEXT,
  is_primary  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_booking_guests_booking ON booking_guests(booking_id);

-- ---------------------------------------------------------------------------
-- Money movement
-- ---------------------------------------------------------------------------

CREATE TABLE payments (
  id              TEXT PRIMARY KEY,
  booking_id      TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('deposit','balance','full')),
  status          TEXT NOT NULL DEFAULT 'scheduled'
                    CHECK (status IN ('scheduled','authorized','captured','failed','refunded','partially_refunded','voided')),
  amount          INTEGER NOT NULL,
  currency        TEXT NOT NULL DEFAULT 'USD',
  method          TEXT NOT NULL DEFAULT 'card'
                    CHECK (method IN ('card','bank_transfer','paypal','manual')),
  last4           TEXT,
  due_date        TEXT NOT NULL,
  captured_at     TEXT,
  failed_at       TEXT,
  failure_reason  TEXT,
  -- Idempotency key. A retried capture must never double-charge.
  external_ref    TEXT NOT NULL UNIQUE,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX idx_payments_booking ON payments(booking_id);
CREATE INDEX idx_payments_due ON payments(status, due_date);

CREATE TABLE refunds (
  id            TEXT PRIMARY KEY,
  payment_id    TEXT NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  booking_id    TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  amount        INTEGER NOT NULL,
  currency      TEXT NOT NULL DEFAULT 'USD',
  reason        TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','completed','failed')),
  processed_at  TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_refunds_booking ON refunds(booking_id);

CREATE TABLE payouts (
  id                 TEXT PRIMARY KEY,
  account_id         TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  payout_method_id   TEXT REFERENCES payout_methods(id),
  status             TEXT NOT NULL DEFAULT 'scheduled'
                       CHECK (status IN ('scheduled','processing','paid','failed','on_hold')),
  currency           TEXT NOT NULL DEFAULT 'USD',
  gross_amount       INTEGER NOT NULL DEFAULT 0,
  commission_amount  INTEGER NOT NULL DEFAULT 0,
  adjustment_amount  INTEGER NOT NULL DEFAULT 0,
  net_amount         INTEGER NOT NULL DEFAULT 0,
  period_start       TEXT NOT NULL,
  period_end         TEXT NOT NULL,
  scheduled_for      TEXT NOT NULL,
  paid_at            TEXT,
  reference          TEXT NOT NULL UNIQUE,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX idx_payouts_account ON payouts(account_id, status);

CREATE TABLE payout_lines (
  id          TEXT PRIMARY KEY,
  payout_id   TEXT NOT NULL REFERENCES payouts(id) ON DELETE CASCADE,
  booking_id  TEXT REFERENCES bookings(id),
  kind        TEXT NOT NULL
                CHECK (kind IN ('booking_rent','booking_fees','commission','refund_clawback','adjustment','tax_withheld')),
  label       TEXT NOT NULL,
  -- Signed: credits positive, deductions negative. Lines sum to net_amount.
  amount      INTEGER NOT NULL
);
CREATE INDEX idx_payout_lines_payout ON payout_lines(payout_id);

-- ---------------------------------------------------------------------------
-- Messaging
-- ---------------------------------------------------------------------------

CREATE TABLE conversations (
  id                   TEXT PRIMARY KEY,
  property_id          TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  account_id           TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  traveler_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id           TEXT REFERENCES bookings(id),
  subject              TEXT NOT NULL DEFAULT '',
  last_message_at      TEXT NOT NULL,
  last_message_preview TEXT NOT NULL DEFAULT '',
  traveler_unread      INTEGER NOT NULL DEFAULT 0,
  host_unread          INTEGER NOT NULL DEFAULT 0,
  status               TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','archived')),
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX idx_conversations_traveler ON conversations(traveler_id, last_message_at);
CREATE INDEX idx_conversations_account ON conversations(account_id, last_message_at);

CREATE TABLE messages (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id        TEXT NOT NULL,
  sender_role      TEXT NOT NULL CHECK (sender_role IN ('traveler','host','system')),
  body             TEXT NOT NULL,
  -- Machine-readable tag ('booking_confirmed') so the UI can render a card
  -- instead of a chat bubble for lifecycle events.
  system_event     TEXT,
  read_at          TEXT,
  attachments      TEXT NOT NULL DEFAULT '[]',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);
CREATE INDEX idx_messages_conversation ON messages(conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------

CREATE TABLE reviews (
  id            TEXT PRIMARY KEY,
  booking_id    TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  property_id   TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  author_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  direction     TEXT NOT NULL CHECK (direction IN ('guest_to_host','host_to_guest')),
  overall       INTEGER NOT NULL CHECK (overall BETWEEN 1 AND 5),
  -- JSON { cleanliness, accuracy, checkIn, communication, location, value }.
  categories    TEXT,
  title         TEXT,
  body          TEXT NOT NULL DEFAULT '',
  -- Double-blind: stays NULL until both sides submit or the window closes.
  published_at  TEXT,
  response      TEXT,
  response_at   TEXT,
  status        TEXT NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending','published','hidden','flagged')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  UNIQUE (booking_id, direction)
);
CREATE INDEX idx_reviews_property ON reviews(property_id, status);

-- ---------------------------------------------------------------------------
-- Traveler extras
-- ---------------------------------------------------------------------------

CREATE TABLE wishlists (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_wishlists_user ON wishlists(user_id);

CREATE TABLE wishlist_items (
  wishlist_id  TEXT NOT NULL REFERENCES wishlists(id) ON DELETE CASCADE,
  property_id  TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  added_at     TEXT NOT NULL,
  PRIMARY KEY (wishlist_id, property_id)
);

CREATE TABLE saved_searches (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  params          TEXT NOT NULL DEFAULT '{}',
  alerts_enabled  INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Channel sync — how the PMS avoids double-booking across listing sites
-- ---------------------------------------------------------------------------

CREATE TABLE channel_connections (
  id                TEXT PRIMARY KEY,
  property_id       TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel           TEXT NOT NULL,
  direction         TEXT NOT NULL DEFAULT 'both'
                      CHECK (direction IN ('import','export','both')),
  ical_url          TEXT,
  -- Secret path segment for this property's outbound .ics feed.
  export_token      TEXT NOT NULL,
  last_synced_at    TEXT,
  last_sync_status  TEXT,
  last_sync_error   TEXT,
  enabled           INTEGER NOT NULL DEFAULT 1,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX idx_channels_property ON channel_connections(property_id);

-- ---------------------------------------------------------------------------
-- Audit — append-only
-- ---------------------------------------------------------------------------

CREATE TABLE audit_events (
  id           TEXT PRIMARY KEY,
  at           TEXT NOT NULL,
  actor_id     TEXT,
  actor_role   TEXT NOT NULL DEFAULT 'system',
  action       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  -- JSON shallow diff { field: { from, to } }.
  changes      TEXT,
  ip           TEXT
);
CREATE INDEX idx_audit_entity ON audit_events(entity_type, entity_id, at);
CREATE INDEX idx_audit_actor ON audit_events(actor_id, at);
