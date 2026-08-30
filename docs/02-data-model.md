# 02 — Data model

Every table, every column, and what it is for.

Schema source: [`packages/db/src/migrations/0001_init.sql`](../packages/db/src/migrations/0001_init.sql)
Repositories: [`packages/db/src/repositories/`](../packages/db/src/repositories/)

## Conventions

| Convention | Why |
|---|---|
| IDs are prefixed text (`usr_`, `prp_`, `bkg_`) generated in the app | Logs and support tickets become readable without a lookup |
| Money is `INTEGER` minor units (cents) | Floats cannot represent money; never `REAL` |
| Booleans are `INTEGER` 0/1 | SQLite has no boolean type |
| Timestamps are `TEXT` ISO-8601 UTC | Sorts lexicographically, no timezone ambiguity |
| **Stay dates are `TEXT` `YYYY-MM-DD`** | A stay is a pair of civil dates, not instants — see below |
| Closed lists use `CHECK` constraints | Bad data cannot enter even through a SQL console |
| Arrays are CSV or JSON text | Documented per column in the codec |

### Why stay dates are not timestamps

A booking is "the nights of 1–3 June at this property", not "18:00 UTC on 1 June".
Storing it as a timestamp means a server timezone change, a DST transition, or a
guest in another country can shift the reservation by a day. Every date-typed
column here is a civil date, and all arithmetic goes through
`packages/shared/src/dates.ts`.

**Check-in is inclusive, check-out is exclusive.** A stay `2026-06-01` →
`2026-06-04` occupies three nights: 06-01, 06-02, 06-03. Two stays where one
checks out the morning the next checks in do *not* overlap — this is what makes
back-to-back bookings work.

### The codec layer

SQL columns are snake_case scalars; domain objects are camelCase with booleans,
arrays and nested objects. [`packages/db/src/codecs.ts`](../packages/db/src/codecs.ts)
declares only the columns whose representation differs, so there is exactly one
definition of "how is this stored". Everything else round-trips untouched.

---

## Identity

### `users`
Every human. A single user is commonly both a traveler and a host.

| Column | Type | Purpose |
|---|---|---|
| `id` | TEXT PK | `usr_…` |
| `email` | TEXT UNIQUE NOCASE | Login identity |
| `password_hash` | TEXT | `scrypt$N$r$p$salt$hash` — parameters travel with the hash so cost can be raised later without invalidating credentials |
| `first_name`, `last_name` | TEXT | Public display uses first name + last initial only |
| `phone`, `avatar_url` | TEXT | |
| `roles` | TEXT (CSV) | `traveler`, `host`, `admin` — a set, not one value |
| `locale`, `currency` | TEXT | Display preferences |
| `email_verified_at`, `phone_verified_at` | TEXT | |
| `identity_verified_at` | TEXT | Government-ID check; shown as a badge, can gate instant booking |
| `status` | TEXT CHECK | `active` · `suspended` · `deleted` |
| `last_login_at` | TEXT | |

### `sessions`
| Column | Purpose |
|---|---|
| `token` PK | Opaque 32-byte base64url. Not a JWT — revocation must be immediate |
| `user_id` → users | CASCADE |
| `user_agent`, `ip` | For a "signed-in devices" screen |
| `expires_at` | 30 days; a scheduled job purges past rows |

---

## Partner accounts

The **Account** is the business entity. Listings hang off the Account, never off
a User. That single decision is what lets a property manager hold hundreds of
listings and invite staff without re-keying anything, and it is why every
partner API route resolves an account before doing anything.

### `accounts`
| Column | Purpose |
|---|---|
| `id` PK | `acc_…` |
| `display_name` | Public-facing brand shown on listings |
| `legal_name` | Invoices and tax reporting |
| `type` CHECK | `individual` · `company` · `property_manager` |
| `onboarding_status` CHECK | `not_started` · `in_progress` · `in_review` · `complete` |
| `onboarding_step` | Where the wizard resumes |
| `payout_method_id` | The default destination for earnings |
| `tax_id_last4` | Display only |
| `commission_pct` | REAL — marketplace commission withheld per booking |
| `status` CHECK | `pending` · `active` · `suspended` · `closed` |

### `account_members`
Which users may act on which account, and how much they may do.

| Column | Purpose |
|---|---|
| `account_id`, `user_id` | UNIQUE together |
| `role` CHECK | `owner` · `manager` · `coordinator` · `accountant` · `read_only` |
| `property_ids` | **CSV. Empty string means every property on the account.** A non-empty list scopes the member to exactly those listings |
| `invited_at`, `accepted_at` | Invitation state |

Role capabilities are enforced in `packages/db/src/repositories/accounts.ts`:

| Role | Write listings/calendar | Payouts | Team |
|---|---|---|---|
| `owner` | yes | yes | yes |
| `manager` | yes | no | no |
| `coordinator` | yes (scoped listings) | no | no |
| `accountant` | no | yes | no |
| `read_only` | no | no | no |

### `payout_methods`
| Column | Purpose |
|---|---|
| `type` CHECK | `bank_transfer` · `paypal` · `check` |
| `last4`, `bank_name`, `account_holder` | **Display only.** Full instrument details never touch this database |
| `is_default` | One per account |
| `verified_at` | Micro-deposit verification in production |

---

## Inventory

### `properties`
The listing. One row is one bookable whole home.

**Identity and content**

| Column | Purpose |
|---|---|
| `account_id` → accounts | Owner |
| `reference` UNIQUE | Human code shown in the PMS, e.g. `CST-204` |
| `title`, `headline`, `description` | Guest-facing copy |
| `property_type` | `house`, `cabin`, `condo`, `villa`, … — a search facet |
| `space_type` CHECK | `entire_place` · `private_room` · `shared_room` |
| `status` CHECK | `draft` · `in_review` · `published` · `paused` · `rejected` · `archived` |

**Denormalised review aggregates**

| Column | Purpose |
|---|---|
| `rating_avg`, `rating_count` | Recomputed on every review publish. Search ranking reads these rather than aggregating reviews per query |

**Capacity**

| Column | Purpose |
|---|---|
| `max_guests` | Occupancy cap. **Infants do not count toward it** |
| `bedrooms`, `beds` | Derived from `bedrooms` table when that is edited |
| `bathrooms` | REAL — half-baths are real (2.5) |
| `size_sqft` | Optional |

**Location**

| Column | Purpose |
|---|---|
| `address1/2`, `city`, `region`, `postal_code`, `country` | Full address |
| `lat`, `lng` | Map placement and bounding-box search |
| `location_precision` CHECK | `exact` · `approximate`. Public listings show an approximate pin; the full address is released once a booking is confirmed |
| `timezone` | Check-in times are interpreted here |

**Commercial**

| Column | Purpose |
|---|---|
| `base_nightly_rate` | Minor units. The floor of the rate ladder |
| `cleaning_fee` | Once per stay |
| `security_deposit` | Authorised, not captured. **Excluded from the guest total** |
| `cancellation_policy_id` → cancellation_policies | |
| `instant_book` | Skip host approval |

Indexes: `account_id`, `status`, `(lat, lng)` for viewport search, `city NOCASE`.

### `property_photos`
`position` 0 is the hero image used on search cards and share previews.
Reordering rewrites positions in one transaction.

### `amenities` / `property_amenities`
`amenities` is the master catalogue (65 rows), shared by every property.
`filterable = 1` means the amenity appears as a search filter chip — which is
why accuracy matters commercially, not just cosmetically.

### `bedrooms`
One row per sleeping area. `beds` is JSON: `[{ "type": "king", "count": 1 }]`.
Editing this recomputes `properties.bedrooms` and `properties.beds`.

### `house_rules`
One row per property. Check-in/out windows, pets (allowed, fee, max), smoking,
events, quiet hours, minimum guest age, free text.

The pet fee lives here rather than in `fee_definitions` because it is
conditional on house rules — the pricing engine reads both.

---

## Rates and availability

### `availability_days` — the most important table
**One row per property per night.** This is what the PMS calendar renders and
what the booking engine locks against.

| Column | Purpose |
|---|---|
| `property_id`, `date` | Composite PK |
| `status` CHECK | `available` · `booked` · `blocked` · `hold` |
| `rate_override` | Per-date price. **Beats every rate rule** |
| `min_nights_override` | Per-date minimum stay |
| `booking_id` | Links the night to its reservation, so the grid can draw a pill |
| `note` | Host-visible. Imported blocks are prefixed `ical:` so a later sync can tell its own blocks from manual ones |

`hold` vs `booked`: a pending request holds nights so a later instant booking
cannot overtake it. Both make the night unavailable.

The seed opens 18 months. `ensureAvailabilityRange` creates rows on demand when
a host scrolls further out, so the calendar never has a hole.

### `rate_rules`
Seasonal pricing. **Evaluated in ascending `priority`; the last match wins.**
A Christmas rule at priority 100 beats a summer rule at 10.

| Column | Purpose |
|---|---|
| `start_date`, `end_date` | Inclusive window |
| `nightly_rate` | |
| `weekend_rate` | Replaces `nightly_rate` on Friday and Saturday nights within the window |
| `min_nights` | Minimum stay when the *arrival* night falls in this window |
| `priority` | Higher wins |
| `enabled` | |

### `stay_rules`
One row per property — the booking constraints.

| Column | Purpose |
|---|---|
| `min_nights`, `max_nights` | |
| `advance_notice_days` | 0 allows same-day booking |
| `booking_window_days` | How far ahead the calendar is bookable |
| `check_in_days`, `check_out_days` | CSV weekday numbers (0=Sun). Empty means any day. This is how Saturday-to-Saturday peak-season rentals work |
| `turnover_days` | Nights kept clear between reservations for deep cleaning |

### `los_discounts`
Length-of-stay discounts: "10% off 7+ nights". The engine takes the highest
applicable threshold.

### `promotions`
| Column | Purpose |
|---|---|
| `type` CHECK | `early_bird` · `last_minute` · `custom` |
| `stay_from`/`stay_to` | Stay dates the promo covers |
| `book_from`/`book_to` | Booking dates it may be claimed on |
| `within_days` | `last_minute`: fire when the stay is within N days. `early_bird`: fire when it is at least N days out |

Two independent windows matter: "20% off March stays, if you book in January" is
a different offer from "20% off if you book in March".

### `fee_definitions`
| Column | Purpose |
|---|---|
| `calculation` CHECK | `flat` · `per_night` · `per_guest` · `per_guest_per_night` · `percent_of_rent` |
| `value` | Minor units, or a percent for `percent_of_rent` |
| `taxable` | **Whether this fee enters the taxable base** |
| `applies_above_guests` | Threshold fees: "extra guest over 6" charges only the excess |
| `refundable` | |

### `tax_definitions`
| Column | Purpose |
|---|---|
| `calculation` CHECK | `percent` · `flat_per_night` · `flat_per_stay` |
| `value` | **Percentages are stored in hundredths of a percent** — 4.712% is `4712` — so fractional rates survive an integer column |
| `applies_to` | CSV subset of `rent`, `fees`, `cleaning` — the taxable base differs by jurisdiction |
| `exempt_after_nights` | Many jurisdictions stop treating a stay as transient after 30/90/182 nights |

---

## Cancellation

### `cancellation_policies`
Global catalogue: `relaxed`, `moderate`, `firm`, `strict`, `non_refundable`.

`tiers` is JSON — an ordered ladder of `{ daysBeforeCheckIn, refundPct, label }`.
The engine takes the **first tier the cancellation date qualifies for**, sorted
descending, so the most generous applicable tier always wins.

`refund_cleaning_always` — cleaning is returned whenever the stay does not happen.
`refund_service_fee` — whether the marketplace returns its own fee.

---

## Bookings

### `bookings`
| Column | Purpose |
|---|---|
| `reference` UNIQUE | `HA-7Q2F4M` — excludes I/O/0/1 so it survives being read aloud |
| `status` CHECK | `inquiry` · `pending` · `confirmed` · `checked_in` · `completed` · `cancelled` · `declined` · `expired` |
| `check_in`, `check_out`, `nights` | |
| `guests` | JSON `{ adults, children, infants, pets }` |
| **`quote`** | **JSON — the entire frozen price breakdown.** Later rate changes, new promotions or edited fees never alter a reservation that already exists. The stored quote is the contract |
| `total`, `paid_to_date`, `refunded_to_date` | Denormalised mirrors of `payments`/`refunds` |
| `host_payout`, `commission` | Computed at creation, adjusted on cancellation |
| `source` CHECK | `web` · `mobile` · `ical_import` · `manual` · `api` |
| `expires_at` | Set while `pending`; the expiry job releases held nights |
| `cancelled_by`, `cancellation_reason` | |

### `booking_guests`
Names on the reservation, captured at checkout. `is_primary` marks the lead guest.

---

## Money movement

### `payments`
| Column | Purpose |
|---|---|
| `kind` CHECK | `deposit` · `balance` · `full` |
| `status` CHECK | `scheduled` · `authorized` · `captured` · `failed` · `refunded` · `partially_refunded` · `voided` |
| `due_date` | The capture job picks these up |
| **`external_ref` UNIQUE** | **Idempotency key.** A retried capture finds the existing row instead of charging twice |

### `refunds`
Refunds attach to a **payment**, not just a booking, because a processor refunds
against a specific charge. `refundPayments` walks captured payments newest-first
and splits across them.

### `payouts` / `payout_lines`
| Column | Purpose |
|---|---|
| `gross_amount`, `commission_amount`, `adjustment_amount`, `net_amount` | |
| `period_start`, `period_end`, `scheduled_for` | |
| `status` CHECK | `scheduled` · `processing` · `paid` · `failed` · `on_hold` |

`payout_lines.kind`: `booking_rent`, `booking_fees`, `commission`,
`refund_clawback`, `adjustment`, `tax_withheld`. Amounts are **signed** — credits
positive, deductions negative.

**Invariant: lines always sum to `net_amount`.** `runPayout` asserts this before
writing the batch and throws if it fails. A payout that does not reconcile is
worse than no payout.

---

## Messaging

### `conversations`
**One thread per traveler + property**, reused across their stays, so a repeat
guest talks to the same host in the same place rather than starting over.
`booking_id` attaches the thread to a reservation once one exists.

`last_message_at`, `last_message_preview`, `traveler_unread`, `host_unread` are
denormalised so the inbox list is one query. They are updated in the same
transaction as the message insert — the list can never disagree with the thread.

### `messages`
`sender_role` is `traveler` · `host` · `system`. `system_event` carries a
machine-readable tag (`booking_confirmed`) so the UI renders a card instead of a
chat bubble for lifecycle events.

---

## Reviews

### `reviews`
**Double-blind.** A review is written after checkout but `published_at` stays
NULL until both sides submit, or the 14-day window closes. That is what stops
retaliatory scoring, and it is why publication is separate from creation.

| Column | Purpose |
|---|---|
| `direction` CHECK | `guest_to_host` · `host_to_guest` |
| `overall` CHECK 1–5 | |
| `categories` | JSON — cleanliness, accuracy, checkIn, communication, location, value |
| `response`, `response_at` | One public host response per review |
| `status` CHECK | `pending` · `published` · `hidden` · `flagged` |
| UNIQUE `(booking_id, direction)` | One review per side per stay |

Publishing recomputes `properties.rating_avg` and `rating_count`.

---

## Traveler extras

`wishlists` / `wishlist_items` — named lists. `savedPropertyIds` returns every
saved id in one query so a whole result page renders correct hearts.

`saved_searches` — stored `SearchParams` JSON with an alerts flag.

---

## Channel sync

### `channel_connections`
How the PMS avoids double-booking across listing sites.

| Column | Purpose |
|---|---|
| `direction` CHECK | `import` · `export` · `both` |
| `ical_url` | Their feed. Their booked nights get blocked here |
| `export_token` | Secret path segment for this property's outbound `.ics` — the only credential on that URL, so it is high-entropy and rotatable |
| `last_synced_at`, `last_sync_status`, `last_sync_error` | Surfaced in the channel settings UI |

**Reservations taken here always win over an imported block.** A collision is
reported as `skipped` rather than silently overwriting a real booking.

---

## Audit

### `audit_events`
Append-only. `changes` is a shallow JSON diff `{ field: { from, to } }`.

`recordAudit` **never throws** — an audit failure must not roll back the business
operation it was recording.

---

## Entity relationships

```
users ──< account_members >── accounts ──< properties
  │                              │            │
  │                              │            ├──< property_photos
  │                              │            ├──< property_amenities >── amenities
  │                              │            ├──< bedrooms
  │                              │            ├──1 house_rules
  │                              │            ├──1 stay_rules
  │                              │            ├──< availability_days
  │                              │            ├──< rate_rules
  │                              │            ├──< los_discounts
  │                              │            ├──< promotions
  │                              │            ├──< fee_definitions
  │                              │            ├──< tax_definitions
  │                              │            └──< channel_connections
  │                              │
  │                              └──< payout_methods ──< payouts ──< payout_lines
  │                                                          │
  └──< bookings >─────────────────────────────────────────────┘
        ├──< booking_guests
        ├──< payments ──< refunds
        ├──< reviews
        └──1 conversations ──< messages

properties ──1 cancellation_policies (catalogue)
```

---

## Working with the schema

```bash
npm run db:status     # migrations applied + row counts for every table
npm run db:migrate    # apply pending migrations
npm run db:reset      # drop everything, migrate, seed
```

**Adding a change:** drop a new `NNNN_name.sql` into
`packages/db/src/migrations/`. Never edit a migration that has been applied.
The runner applies each file once, in filename order, inside its own transaction.

Row counts after a full seed (`db:reset` + `seed:demo`):

```
availability_days   ~6,500      properties            12
property_amenities     385      accounts               5
rate_rules             159      users                 15
property_photos        130      bookings             ~81
amenities               65      payments             ~82
promotions              19      reviews              ~40
```
