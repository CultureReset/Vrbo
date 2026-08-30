# 05 — API reference

Base URL `http://localhost:4000/api`. All bodies and responses are JSON.

`GET /api` returns this list live from the router, so it can never fall out of
date with the code.

## Conventions

**Authentication.** Session cookie (`vrbo_session`, HttpOnly, SameSite=Lax) or
`Authorization: Bearer <token>`. Both `POST /auth/login` and `POST /auth/signup`
set the cookie *and* return the token.

**Errors.**

```json
{ "error": { "code": "bad_request", "message": "…", "fields": { "email": "…" } } }
```

| Status | Meaning |
|---|---|
| 400 | Validation failure — `fields` maps to form inputs |
| 401 | Not signed in |
| 403 | Signed in, but not permitted |
| 404 | Not found, or not visible to you |
| 409 | Conflict — almost always dates just taken |
| 422 | Understood but not processable, e.g. an illegal state transition |

**Money** is always an integer of minor units. `24500` is $245.00.

**Dates** are `YYYY-MM-DD` civil dates. Check-in inclusive, check-out exclusive.

**Partner scope.** Every `/partner/*` route resolves an account. Add
`?accountId=…` when the user belongs to more than one; otherwise the first
membership is used.

---

## Auth — 6 routes

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/signup` | `{ email, password, firstName, lastName, phone? }` → 201 `{ user, token }` |
| POST | `/auth/login` | `{ email, password }` → `{ user, token }` |
| POST | `/auth/logout` | Destroys the session |
| GET | `/auth/me` | Session bootstrap: `{ user, accounts[], unread }`. Returns `user: null` when signed out, never 401 |
| PATCH | `/auth/me` | Profile fields |
| POST | `/auth/password` | `{ currentPassword, newPassword }` — signs out all other devices |

`/auth/me` is the one call the web app makes on every load. `accounts[]` carries
each partner account with the caller's role and scoped property ids, which is
what drives the host UI's permissions.

---

## Public & traveler — 31 routes

### Discovery

| Method | Path | Notes |
|---|---|---|
| GET | `/search` | The main search. See parameters below |
| GET | `/destinations?limit=8` | Popular cities with listing counts and a "from" price |
| GET | `/amenities` | The catalogue; `filterable` marks search-filter chips |
| GET | `/cancellation-policies` | The policy catalogue with refund ladders |

**`GET /search` parameters**

| Param | Notes |
|---|---|
| `q` | Destination — matched against city, region, country, title |
| `checkIn`, `checkOut` | **With dates, every result carries a real quote** and unavailable listings are removed |
| `adults`, `children`, `infants`, `pets` | Infants never count toward occupancy |
| `minPrice`, `maxPrice` | Minor units, against the **quoted** nightly, not the base rate |
| `bedrooms`, `bathrooms` | Minimums |
| `propertyTypes` | CSV |
| `amenities` | CSV of codes — **all** must be present |
| `instantBook`, `petsAllowed` | Booleans |
| `minRating` | e.g. `4.5` |
| `north`,`south`,`east`,`west` | Map viewport |
| `sort` | `recommended` · `price_asc` · `price_desc` · `rating_desc` · `distance_asc` · `newest` |
| `page`, `pageSize` | Default 1 / 24 |

Response: `{ results[], total, page, pageSize, facets, bounds }`. Each result
carries `score` and `scoreBreakdown` — the ranking terms, for debugging.

### Listings

| Method | Path | Notes |
|---|---|---|
| GET | `/properties/:id` | **The whole listing page in one response.** Optional `checkIn`/`checkOut` adds a priced quote |
| GET | `/properties/:id/availability` | `{ unavailable[], minNights{}, stayRule }` for the date picker |
| GET | `/properties/:id/checkouts?checkIn=…` | Valid check-out dates for a chosen arrival |
| GET | `/properties/:id/quote` | Prices a stay. **Always 200** |
| GET | `/properties/:id/reviews` | Paged, with the summary block |
| GET | `/properties/:id/related` | Other listings from the same host |

**`/quote` always returns 200.** An unbookable stay comes back with `errors[]`
populated and `lines[]` still computed, so the booking panel can explain the
problem in place. Error codes: `unavailable`, `min_nights`, `max_nights`,
`max_guests`, `advance_notice`, `booking_window`, `check_in_day`,
`check_out_day`, `turnover`, `pets_not_allowed`, `invalid_range`, `not_bookable`.

### Trips

| Method | Path | Notes |
|---|---|---|
| GET | `/bookings` | `{ upcoming, past, cancelled }`, or `?scope=upcoming` for one |
| POST | `/bookings` | Create. → 201 `{ booking, quote }` |
| GET | `/bookings/:id` | Detail. Address only once confirmed; includes `refundPreview` |
| POST | `/bookings/:id/cancel` | `{ reason? }` → `{ booking, refund }` |

**`POST /bookings`**

```json
{
  "propertyId": "prp_…",
  "checkIn": "2026-06-01",
  "checkOut": "2026-06-06",
  "adults": 4, "children": 0, "infants": 0, "pets": 0,
  "message": "Looking forward to it!",
  "firstName": "Jordan", "lastName": "Mitchell",
  "email": "jordan@example.com", "phone": "+1-312-555-0121"
}
```

Instant-book listings return `status: "confirmed"`; others `"pending"` with an
`expiresAt`. **409** means the nights were taken between quote and submit.

### Wishlists, messaging, reviews

| Method | Path | Notes |
|---|---|---|
| GET/POST | `/wishlists` | List with full property cards / create |
| PATCH/DELETE | `/wishlists/:id` | Rename / delete |
| POST | `/wishlists/toggle` | `{ propertyId, wishlistId? }` — creates a default list on first save |
| GET/POST/DELETE | `/saved-searches` | Stored search params |
| GET | `/inbox` | Conversation list with previews and unread counts |
| GET | `/conversations/:id` | Thread; marks it read |
| POST | `/conversations/:id/messages` | `{ body }` |
| POST | `/properties/:id/inquire` | Start a thread before booking |
| GET | `/reviews/pending` | Completed stays still awaiting a review |
| POST | `/reviews` | `{ bookingId, overall, categories?, title?, body }` |

### iCal

| Method | Path | Notes |
|---|---|---|
| GET | `/ical/:token.ics` | Public calendar feed. The token is the only credential |

---

## Partner — 66 routes

All require a host membership. Write routes additionally require a role that may
write (`owner`, `manager`, `coordinator`).

### Onboarding

| Method | Path | Notes |
|---|---|---|
| POST | `/partner/onboarding/start` | Creates account + owner membership + host role + draft listing |
| GET | `/partner/onboarding/steps` | Step definitions |
| GET | `/partner/onboarding` | Live progress with per-step blockers |
| POST | `/partner/onboarding/step` | Records where the wizard is |

### Account, team, payout methods

| Method | Path | Notes |
|---|---|---|
| GET/PATCH | `/partner/account` | Business details, membership, payout methods |
| GET | `/partner/team` | Members with their users |
| POST | `/partner/team` | Invite. **Owner only.** Creates a shell user if the email is new |
| PATCH/DELETE | `/partner/team/:id` | Change role/scope, remove. Owner only |
| GET/POST | `/partner/payout-methods` | Owner or accountant only |
| DELETE | `/partner/payout-methods/:id` | |

### Listings

| Method | Path | Notes |
|---|---|---|
| GET | `/partner/properties` | With upcoming/pending counts |
| POST | `/partner/properties` | New draft |
| GET | `/partner/properties/:id` | Full detail + channels + onboarding progress |
| PATCH | `/partner/properties/:id` | Allow-listed fields only |
| POST | `/partner/properties/:id/publish` | **Refuses with the blocker list** if setup is incomplete |
| POST | `/partner/properties/:id/unpublish` | → `paused` |
| DELETE | `/partner/properties/:id` | Archives; bookings reference it forever |

**Content:** `POST/PATCH/DELETE …/photos`, `PUT …/photos/order`,
`PUT …/amenities`, `PUT …/bedrooms`, `PATCH …/house-rules`.

**Commercial:** `PATCH …/stay-rules`, `GET/POST/PATCH/DELETE …/rate-rules`,
`PUT …/los-discounts`, `GET/POST/PATCH/DELETE …/promotions`,
`PUT/DELETE …/fees/:code`, `PUT/DELETE …/taxes/:code`.

### Calendar

| Method | Path | Notes |
|---|---|---|
| GET | `/partner/properties/:id/calendar?from&to` | Per-night status, resolved rate, rate source, min nights, booking link |
| PATCH | `/partner/properties/:id/calendar` | Bulk range edit |
| GET | `/partner/calendar?from&to` | Portfolio: one row per listing |

```json
PATCH /partner/properties/prp_…/calendar
{ "from": "2026-07-01", "to": "2026-07-08",
  "status": "blocked", "rateOverride": 45000,
  "minNightsOverride": 3, "note": "Owner use" }
```

`to` is **exclusive**. Returns **400** naming the reservation if the range
contains one. Pass `null` to clear an override.

### Reservations

| Method | Path | Notes |
|---|---|---|
| GET | `/partner/reservations` | Filter by `status`, `propertyId`, `from`/`to`, `q` |
| GET | `/partner/reservations/:id` | Detail with payments, traveler, audit |
| POST | `/partner/reservations` | Host-entered booking; bypasses lead-time rules |
| POST | `…/:id/confirm` | Re-checks availability, starts payments |
| POST | `…/:id/decline` | Releases held nights |
| POST | `…/:id/cancel` | **Full refund to the guest**, always |
| POST | `…/:id/dates` | Atomic re-date and re-price |
| POST | `…/:id/charge` | `{ amount, label }` |

### Money, reviews, inbox, channels

| Method | Path | Notes |
|---|---|---|
| GET | `/partner/dashboard` | Everything the dashboard renders in one call |
| GET | `/partner/earnings` | Overview + live next-payout preview + monthly series |
| GET | `/partner/payouts` | History with lines |
| POST | `/partner/payouts/run` | Owner or accountant only |
| GET | `/partner/reviews` | With property and booking context |
| POST | `/partner/reviews/:id/respond` | One response per review |
| GET | `/partner/inbox`, `/partner/conversations/:id` | Host side of messaging |
| POST | `/partner/conversations/:id/messages` | |
| GET/POST | `…/channels` | With computed export URLs |
| PATCH/DELETE | `…/channels/:channelId` | |
| POST | `…/channels/:channelId/sync` | Fetches the feed, or accepts pasted `{ ics }` |

---

## Admin — 15 routes

All require the `admin` role.

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/stats` | Marketplace-wide numbers |
| GET/PATCH | `/admin/users`, `/admin/users/:id` | Suspending destroys sessions immediately |
| GET/PATCH | `/admin/accounts`, `/admin/accounts/:id` | Including commission rate |
| GET | `/admin/properties` | Filter by `status` |
| POST | `/admin/properties/:id/status` | Approve or reject a listing |
| GET | `/admin/bookings` | All bookings |
| GET | `/admin/audit` | Filter by entity or actor |
| GET | `/admin/modules` | **Active module implementations + live config** |
| PATCH | `/admin/config` | Retune commercial rules at runtime |
| GET | `/admin/jobs` | |
| POST | `/admin/jobs/:name/run`, `/admin/jobs/daily` | |
| POST | `/admin/payouts/run-all` | |

**`PATCH /admin/config`** accepts `serviceFeePct`, `defaultCommissionPct`,
`depositThresholdDays`, `depositPct`, `balanceDueDaysBeforeCheckIn`,
`pendingRequestTtlHours`, `payoutReleaseDaysAfterCheckIn`, `discountStrategy`.
Changes are in-memory: immediate for new quotes, reset on restart. Existing
bookings keep their frozen quote.

---

## Worked example

```bash
BASE=http://localhost:4000/api

TOKEN=$(curl -s -X POST $BASE/auth/login -H 'content-type: application/json' \
  -d '{"email":"jordan@example.com","password":"Password123!"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

# Find something
PID=$(curl -s "$BASE/search?q=Florida&pageSize=1" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).results[0].property.id')

# Price it
curl -s "$BASE/properties/$PID/quote?checkIn=2027-03-10&checkOut=2027-03-15&adults=4" \
  | node -pe 'const q=JSON.parse(require("fs").readFileSync(0));
    q.lines.map(l=>`${l.label.padEnd(30)} ${(l.amount/100).toFixed(2)}`).join("\n")
    + `\nTOTAL ${(q.total/100).toFixed(2)}`'

# Book it
curl -s -X POST $BASE/bookings -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' \
  -d "{\"propertyId\":\"$PID\",\"checkIn\":\"2027-03-10\",\"checkOut\":\"2027-03-15\",\"adults\":4}"
```

A full end-to-end script covering all of this — traveler booking, host
management, permission checks, cancellation, admin, iCal — is in
[`docs/e2e-smoke.mjs`](e2e-smoke.mjs). Run it with `node docs/e2e-smoke.mjs`
while both servers are up.
