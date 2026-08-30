# 01 — Architecture

## The shape of it

Four layers. Each knows only about the one below it.

```
┌──────────────────────────────────────────────────────────────┐
│  apps/web                                                    │
│  Traveler site · Partner dashboard + PMS · Operator console   │
│  Knows: HTTP endpoints, display formatting                    │
│  Knows nothing about: pricing rules, SQL, permissions logic    │
└───────────────────────────┬──────────────────────────────────┘
                            │  JSON over HTTP, session cookie
┌───────────────────────────▼──────────────────────────────────┐
│  apps/api                                                    │
│  Routing · authentication · RBAC · input coercion             │
│  Knows: who is calling and what they may touch                 │
│  Writes no SQL. Contains no business arithmetic.               │
└───────────────────────────┬──────────────────────────────────┘
                            │  function calls
┌───────────────────────────▼──────────────────────────────────┐
│  packages/core                                               │
│  Pricing · availability · booking lifecycle · payments ·      │
│  payouts · search · messaging · reviews · onboarding · iCal   │
│                                                              │
│    ┌────────────────────────────────────────────────┐        │
│    │  modules/registry.ts — the extension seam       │        │
│    │  rate · discount · fee · tax · serviceFee ·     │        │
│    │  paymentSchedule · ranking                      │        │
│    └────────────────────────────────────────────────┘        │
│  Writes no SQL. Composes repositories.                        │
└───────────────────────────┬──────────────────────────────────┘
                            │  function calls
┌───────────────────────────▼──────────────────────────────────┐
│  packages/db                                                 │
│  Schema · migrations · seed · repositories                    │
│  The ONLY place a SQL statement appears in the codebase.       │
└───────────────────────────┬──────────────────────────────────┘
                            │
                     ┌──────▼──────┐
                     │   SQLite    │  node:sqlite, no server
                     └─────────────┘

packages/shared — types, money, calendar dates, errors, passwords.
Imported by every layer. Depends on nothing.
```

### Why this layering earns its keep

The rule "no SQL above `packages/db`" is what makes the storage engine
replaceable. To move to Postgres you reimplement `packages/db/src/client.ts` and
the repositories against it; the ~4,000 lines above stay untouched.

The rule "no business arithmetic in `apps/api`" is what lets the same pricing
engine serve the listing page, the search card, the checkout screen, the PMS
reservation editor and the stored booking record. There is exactly one
implementation of what a stay costs.

---

## The runtime, and why it looks unusual

**No build step for the backend.** Node 22.18+ strips TypeScript types at load
time. `node apps/api/src/server.ts` just runs. This has one constraint worth
knowing: strip-only mode erases types without executing them, so TypeScript
constructs that *emit code* are unavailable — no `enum`, no `namespace`, and no
constructor parameter properties (`constructor(readonly x: T)` would leave the
field unassigned at runtime). The codebase uses string-literal unions plus
`const` arrays instead of enums, and assigns fields explicitly.

**No database server.** `node:sqlite` ships with Node. The file lives at
`data/vrbo.db`. WAL mode is on, foreign keys are enabled per connection (they are
off by default in SQLite, which makes the `REFERENCES` clauses decorative if you
forget), and there is a 5-second busy timeout.

**No backend dependencies at all.** `apps/api` has no runtime `node_modules`. The
HTTP router, cookie parsing, body reading and error envelope are about 300 lines
in `apps/api/src/http/router.ts`. Password hashing is scrypt from
`node:crypto`. This is not minimalism for its own sake — it means the API has no
supply chain to audit.

The web app does use Next.js and React. Everything else is hand-written CSS
(`apps/web/src/app/globals.css`) — no component library, no Tailwind.

---

## Request lifecycle

Following `GET /api/properties/:id/quote?checkIn=…&checkOut=…&adults=4`:

1. **`apps/api/src/server.ts`** receives it. Sets CORS headers if the origin is
   allowed, parses cookies, resolves the session token into a `User` (or null),
   reads and parses the body.
2. **Router** matches the path pattern, extracts `:id` into `ctx.params`.
3. **`routes/public.ts`** coerces the query string through `http/params.ts` —
   `date()` rejects `2026-02-31`, `guestsFrom()` normalises the guest counts.
4. **`core/pricing/quote.ts`** loads the property and its commercial
   configuration in one pass of repository reads, then runs the ladder.
5. **The module registry** supplies each engine: rate resolution, discounts,
   fees, taxes, the service fee, the payment schedule.
6. The result returns as JSON. Errors thrown as `AppError` become the documented
   envelope with the right status; anything else is logged in full and reported
   as a bare 500.

The quote endpoint always returns **200**, even when the stay cannot be booked —
the reasons come back in `errors[]` so the booking panel can explain the problem
in place rather than treating it as a request failure.

---

## Authentication and authorisation

**Sessions are opaque tokens**, stored in the `sessions` table, delivered in an
`HttpOnly` `SameSite=Lax` cookie and also accepted as `Authorization: Bearer`.
Not JWTs: revoking a session must be immediate, and a stateless token cannot be.

The web app proxies `/api/*` to the API service through a Next rewrite, so the
cookie is same-origin. Without that you would need `SameSite=None`, which
requires HTTPS even in development.

**Authorisation has three layers**, all in `apps/api/src/http/auth.ts`:

| Layer | Question | Enforced by |
|---|---|---|
| Role | Is this user a host / admin at all? | `requireRole`, `requireAdmin` |
| Account | Which partner account are they acting on? | `requirePartner` |
| Property | May they touch *this* listing? | `assertPropertyAccess` |

A membership with an empty `propertyIds` list means "every property on the
account". A non-empty list scopes the member to exactly those. `requirePartner`
also resolves *which* account when a user belongs to several, from
`?accountId=`, and refuses writes for roles that cannot make them.

The seeded coordinator `coord@summitstays.example` exists to exercise this: they
see two of Summit Stays' three listings, and the third returns 403.

---

## Where state lives

| State | Home | Notes |
|---|---|---|
| Availability | `availability_days`, one row per property per night | The booking lock |
| Prices | `properties.base_nightly_rate` + `rate_rules` + per-date overrides | Resolved, never stored pre-computed |
| A booking's price | `bookings.quote` (frozen JSON) | Never recomputed after creation |
| Money taken | `payments` + `refunds` | `bookings.paid_to_date` is a denormalised mirror |
| Money owed to hosts | `payouts` + `payout_lines` | Lines always sum to `net_amount` |
| Ratings | `properties.rating_avg` / `rating_count` | Recomputed on every review publish |
| Sessions | `sessions` | Purged by a scheduled job |
| Who did what | `audit_events` | Append-only; writes never throw |

**Denormalised fields are always recomputed from the source, never incremented.**
`recomputePropertyRating` re-aggregates; it does not adjust a running total. This
costs a query and removes a whole class of drift bugs.

---

## Concurrency

The dangerous operation is two guests booking the same nights at once.

`createBooking` runs entirely inside one transaction:

1. Build the quote (reads availability).
2. **Re-check `isRangeAvailable` inside the transaction.** This is the check that
   actually races — the quote's read happened a moment earlier.
3. Insert the booking.
4. `setAvailabilityRange` marks the nights `booked` (instant book) or `hold`
   (pending request), stamped with the booking id.

SQLite serialises writers, so the second transaction sees the first's committed
state and fails the re-check with a 409. There is no lock table to fall out of
step with the calendar, because **the calendar is the lock**.

`changeDates` has the same property in reverse: it releases the old nights,
re-quotes, and takes the new ones in one transaction. If the new range is
rejected the transaction rolls back and the reservation is untouched — there is
a test for exactly this.

Nested transactions use `SAVEPOINT`, so a repository can open one without knowing
whether a caller already did.

---

## Scheduled work

`packages/core/src/jobs/scheduler.ts` holds every clock-driven operation as a
named, individually runnable job. All are idempotent — running the daily batch
twice changes nothing the second time.

| Job | Cadence | What it does |
|---|---|---|
| `expire-pending-requests` | 15 min | Lapses requests the host never answered, releasing held nights |
| `capture-due-payments` | daily | Charges balance instalments that have come due |
| `advance-stays` | hourly | `confirmed` → `checked_in` on arrival, → `completed` after departure |
| `publish-lapsed-reviews` | daily | Publishes reviews whose 14-day double-blind window closed |
| `run-payouts` | daily | Builds payout batches for every account with released earnings |
| `purge-expired-sessions` | daily | Deletes expired session rows |

Run them by hand with `npm run daily`, or individually from the admin console
(**Admin → Jobs**), which is also how you fast-forward the demo data.

`advance-stays` handles departures before arrivals deliberately: a one-night stay
must not be checked in and then completed in the same pass under the wrong order.

---

## Error handling

`packages/shared/src/errors.ts` defines `AppError` with a code, an HTTP status
and optional per-field messages.

```ts
throw badRequest('Please correct the highlighted fields.', {
  email: 'That does not look like an email address.',
});
```

becomes

```json
{ "error": { "code": "bad_request", "message": "…", "fields": { "email": "…" } } }
```

with status 400. The frontend's `ApiError` exposes `.fields`, so forms render
inline errors without any per-endpoint mapping.

Anything that is *not* an `AppError` is a bug: it is logged in full server-side
and returned as a bare 500 with no internals.

`ValidationCollector` gathers several field errors so a form shows every problem
in one pass rather than one refresh at a time.

---

## Testing

`npm test` runs 48 tests under `node:test`. They use `@vrbo/db/testing`, which
builds a fully migrated, fully seeded database **in memory** per call — complete
isolation, no fixtures to maintain.

The tests concentrate on what costs money when it's wrong:

- money allocation preserves totals exactly, including negatives (refunds)
- calendar maths across DST boundaries, leap years and year ends
- the pricing ladder reconciles: components = lines = total = schedule
- discount strategies, tax bases, long-stay exemptions, guest-count thresholds
- the booking state machine refuses illegal transitions
- double-booking is refused; back-to-back stays are allowed
- a failed re-date leaves the reservation and the calendar untouched
- refunds never exceed the total at any policy tier or lead time

One deliberate choice: test fixtures **search for a bookable window** rather than
hard-coding dates. Arrival-day rules, minimum stays and owner-blocked nights are
all real in the seed, so a hard-coded date makes a brittle test that fails for
reasons unrelated to the thing under test.
