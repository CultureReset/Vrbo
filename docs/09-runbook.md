# 09 — Runbook

## First run

```bash
npm install
npm run db:reset     # schema + reference data + 12 listings
npm run seed:demo    # ~81 bookings, ~40 reviews, 5 payout batches
npm run dev
```

- Web <http://localhost:3000>
- API <http://localhost:4000/api>

Sign in with any demo account (password `Password123!`) — the sign-in page lists
them and fills them in with one tap.

**Node 22.18 or newer is required.** Below that, Node cannot run the TypeScript
sources directly and `node:sqlite` may need a flag.

```bash
node -v
```

---

## Commands

### Running

| Command | What |
|---|---|
| `npm run dev` | API + web together, prefixed output, Ctrl-C stops both |
| `npm run api` | API only on :4000 |
| `npm run api:dev` | API with `--watch` |
| `npm run web` | Web dev server on :3000 |
| `npm run build` | Production build of the web app |
| `npm start` | Serve the production build |

### Database

| Command | What |
|---|---|
| `npm run db:status` | Migrations applied + row counts for every table |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Reference data + listings (refuses if users exist) |
| `npm run db:reset` | Drop everything, migrate, seed |
| `npm run seed:demo` | Bookings, reviews, payouts (refuses if bookings exist) |

### Operations

| Command | What |
|---|---|
| `npm run jobs` | List scheduled jobs with cadence |
| `npm run daily` | Run the whole daily batch once |
| `npm run daily 2027-01-15` | Run it as if it were that date |
| `npm run modules` | Which implementation serves each extension point |
| `npm run stats` | Marketplace-wide numbers |
| `npm test` | The test suite |

Individual jobs:

```bash
node packages/core/src/cli.ts job expire-pending-requests
node packages/core/src/cli.ts job run-payouts 2027-03-01
```

---

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `VRBO_DB_PATH` | `data/vrbo.db` | SQLite file location |
| `PORT` | `4000` | API port |
| `HOST` | `0.0.0.0` | API bind address |
| `VRBO_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | CORS allow-list for credentialed requests |
| `VRBO_PUBLIC_URL` | `http://localhost:4000/api` | Base for generated iCal export URLs |
| `VRBO_QUIET` | — | `1` silences per-request logging |
| `VRBO_API_ORIGIN` | `http://localhost:4000` | Where the web app proxies `/api/*` |

---

## Scheduled jobs

Nothing runs on a timer in this build — trigger them explicitly. Each is
idempotent, so running the batch twice changes nothing the second time.

| Job | Suggested cadence | Effect |
|---|---|---|
| `expire-pending-requests` | every 15 min | Lapses unanswered requests, releases held nights |
| `capture-due-payments` | daily | Charges balance instalments now due |
| `advance-stays` | hourly | `confirmed` → `checked_in` → `completed` |
| `publish-lapsed-reviews` | daily | Publishes reviews past the 14-day window |
| `run-payouts` | daily | Builds payout batches |
| `purge-expired-sessions` | daily | Deletes expired sessions |

In production, cron or a scheduler calling `POST /api/admin/jobs/daily`, or the
CLI, is enough. They are also individually runnable from **Admin → Jobs**.

### Fast-forwarding the demo

To watch the lifecycle advance without waiting:

```bash
npm run daily 2027-06-01
```

Stays that started before that date become `completed`, reviews publish, payouts
build. `simulateThrough` in the scheduler walks day by day if you need every
intermediate state.

---

## Troubleshooting

**`No migrations applied. Run npm run db:reset first.`**
The API refuses to start against an empty database. Run `npm run db:reset`.

**`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`**
Node's strip-only loader hit a construct that emits code. The three culprits are
`enum`, `namespace`, and constructor parameter properties
(`constructor(readonly x: T)`). Use a string-literal union with a `const` array,
or assign the field explicitly in the body.

**`Cannot find package '@vrbo/shared'`**
Workspace links are missing, or you are running a file from outside the repo.
`npm install` at the root, and run scripts from the repo root.

**`SQLITE_BUSY` / `database is locked`**
Two processes writing at once — usually a stray API instance.

```bash
ps -eo pid,args | grep 'apps/api/src/server.ts' | grep -v grep
```

**Port already in use**

```bash
ps -eo pid,args | grep -E 'next-server|apps/api/src/server.ts' | grep -v grep
kill <pid>
```

**Web app shows 500s for `/_next/static/...` chunks**
A `next start` server is serving a `.next` directory that was rebuilt underneath
it. Stop the server, rebuild, start again.

**Foreign keys not enforcing**
They are enabled per connection in `openDatabase`. A raw `sqlite3` session
needs `PRAGMA foreign_keys = ON` itself.

**Every quote returns `unavailable`**
The calendar window has not been opened for those dates. `ensureAvailabilityRange`
handles this on demand, but a stay outside `booking_window_days` is refused by
design — check the listing's stay rules.

**Photos do not load**
Demo photos come from `picsum.photos`, which needs outbound network. The layout
holds its shape regardless, since every image sits in an aspect-ratio box.

---

## Inspecting data

```bash
npm run db:status
sqlite3 data/vrbo.db          # if you have the CLI
```

```sql
-- What is on the calendar for a property this month?
SELECT date, status, rate_override, booking_id
FROM availability_days
WHERE property_id = 'prp_…' AND date LIKE '2026-08%'
ORDER BY date;

-- Do payouts reconcile?
SELECT p.reference, p.net_amount,
       (SELECT SUM(amount) FROM payout_lines l WHERE l.payout_id = p.id) AS line_sum
FROM payouts p;

-- Who did what to a booking?
SELECT at, action, actor_role FROM audit_events
WHERE entity_type = 'booking' AND entity_id = 'bkg_…' ORDER BY at;
```

Or from the app: **Admin → Audit**, and the History block on any reservation.

---

## Health and verification

```bash
curl -s localhost:4000/api/health
curl -s localhost:4000/api | node -pe 'JSON.parse(require("fs").readFileSync(0)).routes.length'
node docs/e2e-smoke.mjs        # full flow: book, manage, cancel, admin, iCal
npm test
```

`docs/e2e-smoke.mjs` exercises the platform end to end over HTTP — sign-in for
three roles, search, quoting and its arithmetic invariants, booking, double-book
rejection, permission boundaries (traveler blocked from partner, scoped staff
seeing only assigned listings, accountant blocked from writes, cross-account
access refused), calendar edits, cancellation and refund, admin stats, and the
iCal feed.

---

## Backup and reset

The whole database is one file.

```bash
cp data/vrbo.db data/vrbo-$(date +%F).db      # back up (stop the API first)
rm -rf data/ && npm run db:reset && npm run seed:demo   # start clean
```

WAL mode means `-wal` and `-shm` files may sit alongside it; copy all three, or
stop the API first so they are checkpointed.

---

## Toward production

Not exhaustive, but the things that actually matter:

**Payments.** `capturePayment` in `core/payments/service.ts` is the seam. The
schedule, idempotency keys, capture ordering and refund splitting around it are
already real; the processor call is not.

**Photos.** Replace the URL field with an upload pipeline — presigned upload,
resize, CDN.

**Email and push.** The booking service already emits system messages at every
lifecycle point; hook a transport onto those.

**Database.** Move to Postgres via the `Db` interface (see
[08 — Extending](08-extending.md)).

**Sessions.** Set `secure: true` on the cookie behind HTTPS.

**Rate limiting.** `rateLimited()` exists in `shared/errors.ts`; nothing calls it
yet. Sign-in and search are the endpoints that need it.

**Search at scale.** The two-stage design caps stage two at 300 candidates. Past
a few thousand listings, stage one needs a real index (Postgres full-text,
OpenSearch) — the interface does not change.

**Secrets.** Nothing is hard-coded, but there is no secret manager either.
