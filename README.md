# vrbo

A self-contained vacation-rental marketplace and property-management system, styled after Vrbo, running on its own SQLite database with demo data.

## What it is

An independent side project (package name `vrbo-replica`, not affiliated with the brand it imitates). It has a traveler website for searching and booking whole-home stays, a host (partner) dashboard with calendar, reservations, payouts and housekeeping, an admin console, and an Android app. Listings are invented demo properties and payments are simulated unless a Stripe key is supplied.

## How it works

- `apps/api/src/server.ts`: zero-dependency Node HTTP server. Route files in `apps/api/src/routes/`: `public`, `traveler`, `partner`, `admin`, `auth`, `housekeeping`, `webhooks`.
- `apps/web/`: Next.js app. Pages under `src/app/`: `search`, `stays`, `book`, `trips`, `saved`, `inbox`, `account`, `login`, `signup`, `host`, `admin`.
- `packages/db/`: SQLite through `node:sqlite`, migrations in `src/migrations/`, repositories, and demo seed data in `src/seed/`.
- `packages/core/src/`: business rules as named modules (pricing, availability, booking, payments, payouts, ical, search, reviews, housekeeping, jobs, messaging, onboarding, analytics) plus a CLI (`cli.ts`) and demo seeding (`seed-demo.ts`).
- `packages/shared/`: shared types.
- `android/`: `shared` (Kotlin data layer) and `app` (Compose UI). Notes in `docs/12-android-app.md`.
- `docs/`: numbered design docs (architecture, data model, API reference, business rules, runbook, payments, extending).

## Run it

```
npm install
npm run db:reset     # schema and demo data
npm run seed:demo    # demo reservations, reviews, payouts
npm run dev          # API on :4000, web on :3000
npm test             # node --test on packages/**/*.test.ts
```

Requires Node 22.18 or newer (TypeScript is run directly, no build step for the API). Other scripts: `api`, `web`, `build`, `start`, `db:migrate`, `db:status`, `jobs`, `daily`, `stats`.

Env var names (all optional): `PORT`, `HOST`, `VRBO_DB_PATH`, `VRBO_ALLOWED_ORIGINS`, `VRBO_API_ORIGIN`, `VRBO_PUBLIC_URL`, `VRBO_QUIET`, and `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` to turn on real Stripe instead of simulated payments. I did not install or run the project while writing this.

## Status

Stalled: a large, apparently complete but unconnected project with one commit on a single branch (`claude/vrbo-platform-replica-4nsvps`, no main) and no link to the rest of the estate.

## Where it fits

```mermaid
flowchart LR
  Traveler([Traveler]) --> Web[apps/web Next.js :3000]
  Host([Host]) --> Web
  Admin([Admin]) --> Web
  Android[android app] --> API
  Web -->|/api| API[apps/api HTTP server :4000]
  API --> Core[packages/core rules]
  Core --> DB[(SQLite via packages/db)]
  Core -.optional.-> Stripe[Stripe]
```

## Related repos

None. It shares no code, API URL or package name with the `gcr-*` or Gulf Coast Radar repos; the only link is the Gulf-coast flavour of the fake listings.
