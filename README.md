# Vrbo Replica — Vacation Rental Marketplace + PMS

A complete, working replica of a whole-home vacation rental platform: the traveler
site, the partner (host) dashboard with a full property management system, the
marketplace operator console, and the REST API and domain engine underneath all
three.

Everything is modular. The commercial rules — how a nightly rate resolves, which
discounts stack, what the tax base is, when money is taken, how search ranks — are
each a **named module you can replace with one function call**. See
[docs/08-extending.md](docs/08-extending.md).

---

## Quick start

```bash
npm install          # links the workspace packages
npm run db:reset     # creates the schema and loads demo data
npm run seed:demo    # creates demo reservations, reviews and payouts
npm run dev          # API on :4000, web on :3000
```

Then open <http://localhost:3000>.

**Requires Node 22.18 or newer.** The backend runs TypeScript directly through
Node's built-in type stripping and stores data in `node:sqlite` — there is no
build step, no database server, and no native dependency to compile.

### Demo accounts

All use the password `Password123!`

| Role | Email | What it shows |
|---|---|---|
| Traveler | `jordan@example.com` | Trips, saved lists, messages, reviews |
| Host — property manager | `priya@coastalescapes.example` | 3 coastal listings, full PMS |
| Host — individual owner | `marla@whitfieldstays.example` | 2 listings, simpler account |
| Staff — scoped access | `coord@summitstays.example` | Coordinator on 2 of 3 listings |
| Staff — accountant | `books@coastalescapes.example` | Payout access, no listing edits |
| Admin | `admin@vrbo.local` | Marketplace console, module registry |

The sign-in page lists these and fills them in with one tap.

---

## What's in the box

```
apps/
  api/          REST API — zero-dependency Node HTTP server, 143 routes
  web/          Next.js app: traveler site + partner dashboard + admin console
packages/
  shared/       Domain types, money, calendar dates, errors, password hashing
  db/           Schema, migrations, seed, repositories (every SQL statement)
  core/         Domain engine: pricing, availability, bookings, payouts, search
android/
  shared/       Kotlin data layer — models, JSON, HTTP, repositories (JVM, tested)
  app/          The Compose app: every screen, traveler + host + housekeeping
docs/           The documentation set — start with 01-architecture.md
```

### The three faces of the platform

| Surface | Route prefix | Who uses it |
|---|---|---|
| Traveler site | `/`, `/search`, `/stays/…`, `/book/…`, `/trips`, `/saved`, `/inbox` | Guests |
| Partner dashboard + PMS | `/host/…` | Owners, property managers, their staff |
| Operator console | `/admin` | Marketplace staff |

All three talk to the same API and the same domain engine. There is one pricing
implementation, one availability model, one booking state machine.

---

## Documentation

| Document | What it covers |
|---|---|
| [01 — Architecture](docs/01-architecture.md) | How the layers fit together, and why |
| [02 — Data model](docs/02-data-model.md) | Every table, every column, what it's for |
| [03 — Traveler frontend](docs/03-traveler-frontend.md) | Every screen and section, what does what |
| [04 — Partner dashboard & PMS](docs/04-partner-pms.md) | Onboarding, listing editor, calendar, reservations, earnings |
| [05 — API reference](docs/05-api-reference.md) | Every endpoint, with payloads |
| [06 — Business rules](docs/06-business-rules.md) | Pricing ladder, fees, taxes, cancellation, payouts |
| [07 — Mobile & Android UX](docs/07-mobile-ux.md) | The mobile interaction model, in detail |
| [08 — Extending](docs/08-extending.md) | Swapping modules, adding fields, adding a surface |
| [09 — Runbook](docs/09-runbook.md) | Commands, jobs, troubleshooting |
| [10 — Housekeeping](docs/10-housekeeping.md) | Turnovers, checklists, cleaners, the task board |
| [11 — Payments](docs/11-payments.md) | The processor seam, idempotency, webhooks, going live |
| [12 — The Android app](docs/12-android-app.md) | Every screen, every button, and shipping to Play |

---

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API + web together, with reload |
| `npm run api` | API only, on :4000 |
| `npm run web` | Web only, on :3000 |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Load reference data and listings |
| `npm run db:reset` | Drop, migrate, seed |
| `npm run seed:demo` | Create demo bookings, reviews, payouts |
| `npm run db:status` | Migration state and row counts |
| `npm test` | Run the test suite |
| `npm run jobs` | List scheduled jobs |
| `npm run daily` | Run the daily job batch once |
| `npm run stats` | Marketplace-wide numbers |
| `npm run build` | Production build of the web app |

---

## How it hangs together

```
      Traveler site        Partner dashboard         Admin console
           │                      │                        │
           └──────────────┬───────┴────────────────────────┘
                          │  HTTP (JSON, session cookie)
                    ┌─────▼──────┐
                    │  apps/api  │   routing, auth, RBAC, validation
                    └─────┬──────┘
                          │
                  ┌───────▼────────┐
                  │ packages/core  │   pricing · availability · bookings
                  │                │   payments · payouts · search · jobs
                  │  ┌──────────┐  │
                  │  │ modules  │  │ ← the swappable commercial rules
                  │  └──────────┘  │
                  └───────┬────────┘
                          │
                   ┌──────▼──────┐
                   │ packages/db │   repositories — the only SQL in the codebase
                   └──────┬──────┘
                          │
                     ┌────▼────┐
                     │ SQLite  │
                     └─────────┘
```

Each layer only knows about the one below it. The API writes no SQL; the core
writes no SQL; the frontend knows no business rules. Swapping the database means
reimplementing `packages/db`, and nothing above it changes.

---

## Design decisions worth knowing

**Money is always an integer of minor units.** Never a float. Splits use an
allocation function that provably preserves the total to the cent.

**Stay dates are civil dates, not timestamps.** A booking is `2026-06-01` to
`2026-06-04`, stored as text. This removes the entire class of "the reservation
moved a day when the server timezone changed" bugs.

**Availability is the lock.** Nights are held in the same transaction that
creates the reservation. There is no separate lock table that can drift out of
step with what the calendar shows.

**The quote is frozen onto the booking.** Later rate changes, new promotions or
edited fees never alter a reservation that already exists.

**Taxes are never host revenue.** They are collected from the guest and remitted.
The marketplace service fee is charged to the guest, not deducted from the host.

**Occupancy excludes owner-blocked nights.** A week the owner kept for themselves
is not a week they failed to sell.

---

## Tests

```bash
npm test
```

48 tests covering the parts that cost money when they're wrong: money
arithmetic and allocation, calendar-date maths across DST and leap years, the
full pricing ladder, discount strategies, tax bases and exemptions, the booking
state machine, double-booking prevention, atomic re-dating, and refund
calculation at every policy tier.

---

## Status and scope

This is a working replica built to be read, run and extended — not a production
deployment. Specifically:

- **Payments are simulated.** `capturePayment` is the seam where a processor goes;
  the schedule, idempotency keys, capture ordering and refund splitting around it
  are all real.
- **Photos are URLs**, not an upload pipeline.
- **The map is a schematic projection**, not a tile provider — no API key needed.
- **Email and push notifications** are modelled as in-app messages and system
  events rather than being sent.

Everything else — the pricing engine, availability model, booking lifecycle,
permission model, payout ledger, iCal sync, search ranking — is complete and
enforced end to end.
