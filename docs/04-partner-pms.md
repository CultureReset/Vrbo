# 04 — Partner dashboard & PMS

The business side: how a customer is added, how they configure a listing, and
how they run it day to day.

Source: [`apps/web/src/app/host/`](../apps/web/src/app/host/) ·
[`apps/api/src/routes/partner.ts`](../apps/api/src/routes/partner.ts) ·
[`packages/core/src/onboarding/service.ts`](../packages/core/src/onboarding/service.ts)

## Route map

| Route | Purpose |
|---|---|
| `/host/onboarding` | Create the account, then a resumable setup checklist |
| `/host` | Dashboard — what needs you today |
| `/host/calendar` | PMS calendar: month grid and portfolio rows |
| `/host/reservations` | Reservation list |
| `/host/reservations/[id]` | Reservation detail and every action on it |
| `/host/listings` | All listings |
| `/host/listings/[id]` | Listing editor — nine sections |
| `/host/inbox` | Guest messages |
| `/host/earnings` | Payouts and revenue |
| `/host/reviews` | Reviews and responses |
| `/host/performance` | Occupancy, RevPAN, year-on-year |
| `/host/settings` | Business details, team, payout methods |

The shell (`host/layout.tsx`) gives a sidebar from 900px and a horizontally
scrolling segmented control below it, plus an account switcher for users who
manage more than one partner account.

---

## Adding a customer

### Phase 1 — create the account

`POST /api/partner/onboarding/start` with `{ displayName, type, legalName }`.

`startOnboarding` does four things in one transaction:

1. Creates the **Account** (the business entity that will own listings).
2. Adds the creating user as **owner** — without this the account is orphaned.
3. Grants that user the `host` role.
4. Creates a **draft listing** so every later step has something real to edit.

Three fields, one screen. Asking for more before anything exists is where
sign-ups die.

### Phase 2 — the setup checklist

The wizard is a resumable checklist over that real draft listing. Every step
PATCHes the same `properties` row, so a partner can leave at any point and come
back exactly where they were — there is no separate half-built draft format to
reconcile.

Each step **declares its own completion check** in
`packages/core/src/onboarding/service.ts`:

| Step | Complete when | Blocker shown otherwise |
|---|---|---|
| `account_type` | Display name set | "Add the name guests will see." |
| `property_basics` | Capacity and bedrooms set | "Set the guest capacity and bedroom count." |
| `location` | City, country and a real pin | "Add the address and drop the map pin." |
| `layout` | At least one sleeping area | "Describe at least one sleeping area." |
| `amenities` | 4 or more selected | "Select at least four amenities." |
| `photos` | 5 or more | "Add N more photo(s)." |
| `title_description` | Title ≥ 12 chars, description ≥ 120 | Specific to whichever is short |
| `pricing` | Base nightly rate > 0 | "Set a base nightly rate." |
| `availability` | Minimum stay set | "Set your minimum stay." |
| `policies` | Cancellation policy chosen | "Choose a cancellation policy." |
| `payout` | Payout method on file | "Add a payout method." |
| `review` | *(optional)* | — |

`progress()` runs every check and returns the list. **That one function powers
three things**: the checklist UI, the progress bar, and the server-side guard.
They cannot disagree.

`publishListing` re-runs the checks and refuses with the specific blockers in the
error body, so the UI can jump straight to the gap. Adding a step is one entry in
the `STEPS` array — the UI renders whatever it exports.

---

## `/host` — Dashboard

Ordered by urgency, not by information architecture.

| Section | Why it is where it is |
|---|---|
| **Setup progress** | Only while incomplete |
| **Booking requests** | First — they expire. Accept/Decline inline, no navigation |
| **Headline stats** | Revenue (with YoY delta), occupancy, bookings, average nightly |
| **Arriving this week** | Guest name, listing, dates |
| **Revenue by month** | Twelve-month bar chart |
| **Your listings** | Occupancy, revenue, RevPAN, rating per listing |
| **Unread messages** | Route into the inbox |

A host checking this between other jobs should be able to act on everything that
needs them without scrolling.

---

## `/host/calendar` — The PMS calendar

Two modes, because hosts do two different jobs here.

### Month mode — one property
A month grid with the **resolved nightly rate on every cell**, so the seasonal
ladder is visible at a glance. Colour encodes status:

| Colour | Status |
|---|---|
| White | Available |
| Blue | Booked |
| Amber | Held (a pending request) |
| Grey | Blocked by the host |

Above the grid: occupancy, nights booked, revenue, nights open for that month.

**Selection is range-based.** Tap a start date, tap an end date, and the range
editor opens. Nights occupied by a reservation are not selectable — those are
edited from the booking.

### The range editor
`PATCH /api/partner/properties/:id/calendar` with `{ from, to, … }`. `to` is
exclusive on the wire, matching the nights-occupied convention everywhere else.

| Field | Effect |
|---|---|
| **Availability** | Open or block the range |
| **Nightly rate override** | Beats seasonal rules for these nights only |
| **Minimum stay override** | Nights required when a stay *starts* on these dates |
| **Note** | Host-visible only |
| **Reset** | Clears status, overrides and note |

The endpoint **refuses to block a range containing a reservation** and names the
booking, so a careless drag cannot wipe a stay.

Everything written here is read by the booking engine immediately — a block
applied in the calendar stops a booking on the next request.

### Rows mode — the whole portfolio
One row per listing, 30 nights across, scrolling horizontally with a frozen name
column. This is the view a manager scans for gaps.

---

## `/host/reservations`

Filters: All · Requests · Upcoming · Completed · Cancelled, plus search by
confirmation code. Cards on phones, a table from 768px — same data, different
density.

### Reservation detail

Every action a host can take, each showing its consequence before it commits.

| Action | Endpoint | Behaviour |
|---|---|---|
| **Accept** | `POST …/confirm` | Re-checks availability inside the transaction, flips holds to booked, starts the payment schedule |
| **Decline** | `POST …/decline` | Releases the held nights |
| **Cancel** | `POST …/cancel` | **Host cancellations refund the guest in full**, regardless of the listing's policy — the guest did nothing wrong and has to rebook at short notice |
| **Change dates** | `POST …/dates` | Releases old nights, re-quotes, takes new nights, all in one transaction. A rejection leaves the reservation untouched |
| **Add a charge** | `POST …/charge` | Out-of-band charge, e.g. damage after checkout |
| **Message** | → thread | |

The page also shows the payout maths — guest total, commission, host net,
collected to date — the full frozen guest breakdown, every payment with status,
and the audit history for that booking.

---

## `/host/listings/[id]` — The listing editor

**The public listing page and this editor render the same `PropertyDetail`
payload.** The editor simply makes editable what the public page displays as
text. That is why a change here appears there with no mapping layer, and no way
for the two to drift apart.

Each section saves independently. A host editing one field on a phone should
never have to scroll to a page-level save button, and a failure in one section
must not discard work in another.

| Section | What it edits | Endpoint |
|---|---|---|
| **Setup** | Read-only checklist and publish gate | `GET …/properties/:id` |
| **Basics** | Title, headline, description, type, capacity, baths, size | `PATCH …/properties/:id` |
| **Location** | Address, city/region/postal/country, lat/lng, timezone | `PATCH …/properties/:id` |
| **Rooms** | Sleeping areas and their beds; recomputes bedroom/bed counts | `PUT …/bedrooms` |
| **Amenities** | The whole set, grouped by category | `PUT …/amenities` |
| **Photos** | Add, caption, reorder, delete. Position 0 is the cover | `POST/PATCH/DELETE …/photos`, `PUT …/photos/order` |
| **Pricing** | Base rate, cleaning, deposit, LOS discounts, fees, taxes | `PATCH …`, `PUT …/los-discounts`, `PUT …/fees/:code` |
| **Rules** | Instant Book, stay rules, arrival days, house rules, policy | `PATCH …/stay-rules`, `PATCH …/house-rules` |
| **Channels** | iCal import/export per channel | `…/channels` |

### Pricing section in detail

**Base pricing** — the floor of the ladder. Seasonal rate rules and per-date
overrides both beat it.

**Length-of-stay discounts** — "from N nights, save X%". The engine applies the
highest applicable threshold.

**Extra fees** — name, calculation (`flat`, `per_night`, `per_guest`,
`per_guest_per_night`, `percent_of_rent`), amount, and **whether it is taxable**.
That last flag decides whether the fee enters the tax base, which materially
changes the guest total.

**Taxes** — read-only in this build, showing rate, base and status, with the
reminder that taxes are collected from the guest and remitted, never host revenue.

### Rules section in detail

| Control | Effect on the booking engine |
|---|---|
| **Instant Book** | Bookings land `confirmed` instead of `pending` |
| **Min / max nights** | Rejects stays outside the range |
| **Advance notice** | 0 allows same-day booking |
| **Booking window** | How far ahead the calendar is bookable |
| **Turnover gap** | Nights kept clear between reservations |
| **Arrival days** | Restricts which weekdays a stay may start — this is how Saturday-to-Saturday peak rentals work |
| **House rules** | Check-in/out windows, pets (with fee and max), smoking, events, minimum age, free text |

Every one of these is enforced in `validateStay`, and every rejection produces a
specific message the guest sees on the listing page.

---

## `/host/earnings`

Answers three questions: what have I been paid, what is coming next, and which
bookings make it up.

**Next payout** is the live preview from the payout engine, not a stored
estimate. It shows accommodation + fees, minus commission, equalling the net, and
covers only bookings whose earnings have been released.

**Release timing:** the day after each guest checks in
(`payoutReleaseDaysAfterCheckIn`), not at booking. The marketplace holds the
money until the guest has arrived.

"Release this payout now" runs the batch immediately. History shows every payout
with gross, commission, net and status.

The footnote is load-bearing: taxes are remitted to the jurisdiction and never
appear in a payout; the marketplace service fee is charged to the guest, not
deducted from the host.

---

## `/host/performance`

**RevPAN — revenue per available night — is the headline**, not raw revenue. It
is the only figure that compares a studio to a six-bedroom house, or a busy month
to a quiet one, without misleading.

**Occupancy excludes host-blocked nights from the denominator.** A week the owner
kept for themselves is not a week they failed to sell, and counting it as such
makes the number useless for pricing decisions.

Also: year-on-year pacing over the same window, and a per-listing table with
sellable nights, sold, blocked, occupancy, average nightly, RevPAN, revenue and
rating.

---

## `/host/settings`

### Business
Display name (what guests see), legal name, account type, support contacts. Plus
read-only commercial terms: commission rate, payout currency, tax ID on file.

### Team
The visible face of the permission model. The descriptions shown here are the
rules the API actually enforces:

| Role | Listings & calendar | Payouts | Team |
|---|---|---|---|
| **Owner** | yes | yes | yes |
| **Manager** | yes | no | no |
| **Coordinator** | yes, on assigned listings only | no | no |
| **Accountant** | read only | yes | no |
| **Read only** | read only | no | no |

Inviting by email creates a shell user if the address is new. **Listing access**
selects specific properties; selecting none grants all of them.

Try it: sign in as `coord@summitstays.example` — two of three listings visible,
the third returns 403.

### Payouts
Add and remove payout methods, mark a default. Only owners and accountants can
reach this. The build stores only the last four digits — a production deployment
would hold the instrument at a processor and keep a token.

---

## Channel sync

How the PMS avoids double-booking across listing sites.

**Export:** every property has an `.ics` feed at `/api/ical/:token.ics`
containing every reservation and host block. The token is the only credential on
that URL, so it is high-entropy and rotatable.

**Import:** point a connection at another site's feed. Their booked nights become
`blocked` here, marked with an `ical:` note prefix so a later sync can tell its
own blocks from a host's manual ones and release only the former.

**Reservations taken here always win.** If an imported feed claims a night this
platform has actually sold, the collision is reported as `skipped` rather than
silently overwriting a real booking — an operator resolves it.

Sync runs on demand from the channel settings, or on a schedule.

---

## The operator console — `/admin`

| Tab | Contents |
|---|---|
| **Overview** | GBV, commission earned, listings, users, accounts, bookings, top destinations |
| **Accounts** | Every partner account with listings, team size, bookings, revenue, commission |
| **Modules** | Which implementation serves each extension point, and live commercial configuration |
| **Jobs** | Every scheduled job, individually runnable |
| **Audit** | The append-only event log |

The Modules tab is the interesting one: it exposes the module registry and lets
an operator retune the service fee, default commission, deposit policy, request
expiry, payout release delay and discount strategy — and see the effect on the
next quote immediately. Existing bookings keep their frozen quote.
