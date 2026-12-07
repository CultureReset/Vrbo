# Vrbo

**What it is.** A from-scratch replica of a Vrbo-style whole-home vacation rental platform: a traveler website, a partner (host) dashboard with a property management system (PMS), a marketplace admin console, a REST API, a domain engine, and a native Android app. It is a generic rental-marketplace build and is not part of the A NEXT GENT / NODE product line.

**What it does.** Travelers search stays, see a frozen price quote, book, pay on a schedule, message hosts and review. Hosts and their staff manage listings, rates, calendar, reservations, payouts, housekeeping turnovers and reviews. The admin console shows marketplace numbers and which commercial-rule module is active. Data lives in SQLite (`node:sqlite`); there is no database server.

**Status.** Working prototype, built in one burst. All 5 commits are dated 2026-08-30 and none are newer. Payments run through a simulator by default, with a Stripe adapter written but unproven against a live account. The tests I ran here did not pass because `npm install` had not linked the workspaces (see Gaps).

## Where it fits

Standalone. It does not call Ghost, Paperclip, the approval gateway or any other A NEXT GENT service. It is closest in spirit to the booking and availability ideas in the wider product (nightly availability, a booking state machine), but shares no code with those repos that I could see.

## How it works

1. `apps/api/src/server.ts` is a dependency-free Node HTTP server (default port 4000). It uses a small router in `apps/api/src/http/router.ts`, session auth and role checks in `http/auth.ts`, and param parsing in `http/params.ts`.
2. Route files group the API: `routes/public.ts` (search, listings, quotes), `auth.ts`, `traveler.ts` (trips, saved, inbox, bookings), `partner.ts` (the largest: listings, rates, calendar, reservations, payouts, staff), `housekeeping.ts`, `admin.ts`, and `webhooks.ts` (payment processor events, signature-verified). Route handlers hold no SQL and no business rules.
3. `packages/core` is the domain engine: `pricing/quote.ts` builds a quote from a rate ladder, `availability/` holds the calendar and stay rules, `booking/service.ts` runs the booking state machine and `booking/cancellation.ts` computes refunds by policy tier. `payments/` splits the payment schedule from the provider (`provider.ts` has a simulator and a Stripe adapter over `fetch`; `STRIPE_SECRET_KEY` switches it on in `configurePaymentProviderFromEnv`). `payouts/`, `reviews/`, `messaging/`, `search/` (ranking), `ical/`, `analytics/`, `onboarding/`, `housekeeping/` and `jobs/scheduler.ts` (7 named jobs, run on demand) complete it.
4. `packages/core/src/modules/registry.ts` lists the swappable commercial rules (service fee, discounts, tax base, search ranking and so on). Each is replaced with `registerModule(name, impl)`.
5. `packages/db` owns all SQL: three migrations, repositories per area, and seed data (12 listings). `packages/shared` has money (integer minor units), civil-date maths, errors, ids and password hashing.
6. `apps/web` (Next.js) calls the API through `src/lib/api.ts`. The Android app in `android/` calls the same API through its own Kotlin client.

Design rules stated in the docs: money is integer minor units; stay dates are civil dates, not timestamps; nights are held in the same transaction as the reservation; the quote is frozen onto the booking; taxes are not host revenue.

## What's inside

| Path | Contents |
|---|---|
| `apps/api/` | The REST API server (about 190 route registrations across 7 route files) |
| `apps/web/` | Next.js app: traveler pages (`search`, `stays/[id]`, `book/[id]`, `trips`, `saved`, `inbox`, `account`, `login`, `signup`), host pages (`host/*`: calendar, earnings, housekeeping, inbox, listings, onboarding, performance, reservations, reviews, settings), `admin/`; PWA manifest and icon |
| `packages/shared/` | Types, money, dates, errors, ids, passwords, with unit tests |
| `packages/db/` | `migrations/0001_init.sql`, `0002_housekeeping.sql`, `0003_payment_provider.sql`; repositories; seed catalog and properties; CLI (`migrate`, `seed`, `reset`, `status`) |
| `packages/core/` | The domain engine described above, plus `cli.ts` and `seed-demo.ts` |
| `android/shared/` | Kotlin JVM data layer: models, JSON, HTTP client, repositories, UI state, with 6 test files including a contract test against the live API |
| `android/app/` | Jetpack Compose app: auth, home, search, listing, booking, trips, saved, inbox, account, host dashboard, calendar, listings, reservations, housekeeping screens |
| `docs/` | 12 numbered docs (architecture, data model, frontend, PMS, API reference, business rules, mobile UX, extending, runbook, housekeeping, payments, Android) and `e2e-smoke.mjs` |
| `scripts/dev.mjs` | Starts API and web together |

Database: 38 tables in the migrations, including users, sessions, accounts, properties, availability_days, rate_rules, bookings, payments, refunds, payouts, conversations, messages, reviews, wishlists, tasks, task_templates and audit_events.

## Run / deploy

Needs Node 22.18 or newer (it runs TypeScript directly and uses `node:sqlite`).

```
npm install
npm run db:reset        # schema + reference data + 12 listings
npm run seed:demo       # demo bookings, reviews, payouts
npm run dev             # API :4000, web :3000
```

Other commands: `npm run api`, `api:dev`, `web`, `build`, `start`, `db:migrate`, `db:seed`, `db:status`, `jobs`, `daily`, `modules`, `stats`, `npm test` (`node --test "packages/**/*.test.ts"`).

Env var names: `PORT`, `HOST`, `VRBO_ALLOWED_ORIGINS`, `VRBO_API_ORIGIN`, `VRBO_DB_PATH`, `VRBO_PUBLIC_URL`, `VRBO_QUIET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PLATFORM_ACCOUNT`. The demo accounts and their shared password are listed in `docs/09-runbook.md` and on the sign-in page; they are demo seed data only.

Android: Gradle project in `android/` (`app` and `shared` modules); see `docs/12-android-app.md`. No Dockerfile, CI or hosted deployment config is in the repo.

## Last month

Nothing. No commits since 2026-11-07. The whole history is 5 commits on 2026-08-30 (the only branch besides one other head):

- Built the modular marketplace and PMS (web, API, core, db).
- Added housekeeping and a payment-processor seam.
- Added the Android shared data layer, tested against the live API.
- Added the Android Compose app, every screen.
- Documented the Android app.

## Gaps and risks

- `npm test` here failed 4 of 21 test files with `Cannot find package '@vrbo/db'`, because workspaces were not linked (I did not run `npm install`). 17 passed. Run `npm install` first.
- Stripe adapter is tested only against a stubbed API base in `provider.test.ts`; the default is a simulator.
- Photos are URLs, the map is a schematic, and notifications are in-app messages only (per the previous README).
- Jobs are run explicitly (`npm run daily`); there is no scheduler process.
- Demo credentials with a shared password are seeded, so never use the seed data in production.
- Test files contain fake Stripe-style test strings (`provider.test.ts`); no real secrets were noticed.
