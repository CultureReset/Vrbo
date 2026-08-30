# 08 — Extending the platform

Everything commercial is a replaceable module. This is how.

## The module registry

[`packages/core/src/modules/registry.ts`](../packages/core/src/modules/registry.ts)

Seven extension points. Each has a documented interface, a default
implementation, and no other code depends on which implementation is installed.

| Module | Interface | Default | Decides |
|---|---|---|---|
| `rate` | `RateResolver` | `layeredRateResolver` | The price of every night |
| `discount` | `DiscountEngine` | `standardDiscountEngine` | Which discounts apply, and whether they stack |
| `fee` | `FeeEngine` | `standardFeeEngine` | How fees are calculated |
| `tax` | `TaxEngine` | `standardTaxEngine` | The taxable base and rates |
| `serviceFee` | `ServiceFeeEngine` | `percentageServiceFee` | The marketplace's own fee |
| `paymentSchedule` | `PaymentScheduler` | `depositPaymentScheduler` | When the guest is charged |
| `ranking` | `RankingStrategy` | `relevanceRanking` | Search result order |

Every pricing module is a **pure function of its `PricingContext`** — no database
access, no clock reads. That is what makes quotes reproducible and the whole
ladder testable.

### Replacing one

```ts
import { registerModule, type ServiceFeeEngine } from '@vrbo/core';

const zeroServiceFee: ServiceFeeEngine = {
  name: 'zero-service-fee',
  apply: () => null,          // null means "no line"
};

registerModule('serviceFee', zeroServiceFee);
```

Later registrations win, so this goes anywhere after `import '@vrbo/core'`.
`GET /api/admin/modules` (and **Admin → Modules**) shows which implementation is
live.

### Temporarily, for a test

```ts
import { withModules } from '@vrbo/core';

const quote = withModules(
  { serviceFee: { name: 'zero-fee', apply: () => null } },
  () => buildQuote(request),
);
```

Modules and config are restored afterwards, even if the function throws.

---

## Worked example: a demand-based rate resolver

Raise the rate when the surrounding fortnight is filling up.

```ts
import { registerModule, type RateResolver, type PricingContext } from '@vrbo/core';
import { layeredRateResolver } from '@vrbo/core';
import { roundHalfUp } from '@vrbo/shared/money';

const demandRateResolver: RateResolver = {
  name: 'demand-rate-resolver',

  resolve(ctx: PricingContext) {
    // Start from the normal layered result, then adjust.
    const nights = layeredRateResolver.resolve(ctx);

    const window = [...ctx.availability.values()];
    const taken = window.filter((d) => d.status !== 'available').length;
    const occupancy = window.length > 0 ? taken / window.length : 0;

    // Up to +25% as the surrounding window fills.
    const multiplier = 1 + Math.min(0.25, Math.max(0, occupancy - 0.5) * 0.5);

    return nights.map((n) =>
      // A host's explicit per-date price is a decision, not a suggestion.
      n.source === 'date_override'
        ? n
        : { ...n, amount: roundHalfUp(n.amount * multiplier) },
    );
  },
};

registerModule('rate', demandRateResolver);
```

Nothing else changes. The listing page, search cards, checkout, the PMS calendar
and new bookings all price through the new resolver, because they all call the
same engine. Existing bookings keep their frozen quote.

---

## Tuning without code

`PlatformConfig` in the same file, changeable at runtime through
`PATCH /api/admin/config` or **Admin → Modules**:

| Key | Default | Effect |
|---|---|---|
| `serviceFeePct` | 12 | Guest service fee |
| `serviceFeeCap` | 0 | Cap in minor units; 0 disables |
| `defaultCommissionPct` | 5 | Fallback host commission |
| `discountStrategy` | `best_single` | Or `stacked` |
| `depositThresholdDays` | 60 | Stays further out split into two payments |
| `depositPct` | 50 | Deposit share |
| `balanceDueDaysBeforeCheckIn` | 30 | When the balance is charged |
| `pendingRequestTtlHours` | 24 | How long a host has to answer |
| `payoutReleaseDaysAfterCheckIn` | 1 | When earnings unlock |

Changes are in-memory: immediate for new quotes, reset on restart. To make one
permanent, edit `DEFAULT_CONFIG`.

```ts
import { configure } from '@vrbo/core';
configure({ serviceFeePct: 0, discountStrategy: 'stacked' });
```

---

## Adding a field to listings

Say you want `wifiSpeedMbps`, editable by hosts and filterable in search.

**1. Migration** — new file, never edit an applied one.

```sql
-- packages/db/src/migrations/0002_wifi_speed.sql
ALTER TABLE properties ADD COLUMN wifi_speed_mbps INTEGER;
```

**2. Type** — `packages/shared/src/types.ts`, in `Property`:

```ts
wifiSpeedMbps: number | null;
```

Nothing else is needed for reads: `decode()` maps `wifi_speed_mbps` →
`wifiSpeedMbps` automatically. Only add a codec entry if the column is a
boolean, CSV or JSON.

**3. Allow it through the API** — `apps/api/src/routes/partner.ts`, add
`'wifiSpeedMbps'` to `EDITABLE_PROPERTY_FIELDS`. That allow-list is deliberate:
a PATCH cannot set a field that is not on it.

**4. Editor** — a `Field` in the Basics section of
`apps/web/src/app/host/listings/[id]/page.tsx`.

**5. Public display** — the facts row in `apps/web/src/app/stays/[id]/page.tsx`.

**6. Search filter** (optional) — a predicate in `findCandidates` in
`packages/core/src/search/service.ts`, and a parameter in
`searchParamsFrom`.

```bash
npm run db:migrate
```

---

## Adding an API endpoint

```ts
// apps/api/src/routes/partner.ts

partnerRoutes.get('/properties/:id/occupancy-forecast', (ctx) => {
  const partner = requirePartner(ctx);          // resolves the account
  assertPropertyAccess(partner, ctx.params.id); // scoped-staff check

  const from = optionalDate(ctx.query.get('from')) ?? today();
  return forecastOccupancy(ctx.params.id, from, db());
});
```

Return a plain object and it serialises as JSON with 200. Return `undefined` for
204. Throw an `AppError` for anything else:

```ts
throw badRequest('Forecast window may not exceed 365 days.', {
  from: 'Choose a nearer start date.',
});
```

Write the actual logic in `packages/core`, not in the route. Routes resolve who
is calling and coerce input; they contain no business arithmetic.

New routes appear in `GET /api` automatically.

---

## Adding a scheduled job

```ts
// packages/core/src/jobs/scheduler.ts
JOBS.push({
  name: 'remind-upcoming-arrivals',
  description: 'Messages guests arriving in three days with check-in details.',
  schedule: '0 9 * * *',
  run(asOf, db) {
    const arriving = bookingRepo.listBookings(
      { statuses: ['confirmed'], from: addDays(asOf, 3), to: addDays(asOf, 4) },
      db,
    );
    for (const booking of arriving) sendCheckInReminder(booking, db);
    return { job: 'remind-upcoming-arrivals', ran: arriving.length };
  },
});
```

It appears in `npm run jobs`, in **Admin → Jobs** with a Run button, and in the
daily batch.

**Jobs must be idempotent.** Running the batch twice in one day must change
nothing the second time — that is what makes them safe to retry and safe to
trigger by hand.

---

## Swapping the database

The contract is the `Db` type in
[`packages/db/src/client.ts`](../packages/db/src/client.ts):

```ts
type Db = {
  all<T>(sql: string, params?: SqlParam[]): T[];
  get<T>(sql: string, params?: SqlParam[]): T | undefined;
  run(sql: string, params?: SqlParam[]): { changes: number; lastInsertRowid: number | bigint };
  exec(sql: string): void;
  tx<T>(fn: () => T): T;
  close(): void;
};
```

Implement it against another engine and the ~4,000 lines above are untouched.
For Postgres:

- The repositories use `?` placeholders; either translate to `$1…$n` in the
  client or switch the repositories. The `buildInsert`/`buildUpdate` helpers give
  you one place to do it.
- The SQL is close to portable already. The migration would need
  `SERIAL`/`BOOLEAN`/`JSONB` where SQLite uses `TEXT`/`INTEGER`.
- `node:sqlite` is synchronous; most Postgres drivers are not. Either use a
  synchronous driver or make the `Db` methods async and `await` them in the
  repositories — the services above would follow.

---

## Adding a new surface

The API already serves three clients. A fourth (native app, partner API,
channel-manager integration) needs no server changes:

1. `POST /api/auth/login` → `{ token }`.
2. Send `Authorization: Bearer <token>` on every request. Cookies are for the
   web app; the header exists for exactly this.
3. Model against `packages/shared/src/types.ts` — the same types the API returns.
4. `GET /api` enumerates every route.

For a machine client you would want a scoped API key rather than a user session.
The cleanest addition: a `api_keys` table, and a branch in `resolveUser`
(`apps/api/src/http/auth.ts`) that resolves a key into a service principal. Every
route's authorisation already goes through `requireUser`/`requirePartner`, so
nothing downstream changes.

---

## Extension points at a glance

| I want to change… | Touch |
|---|---|
| Nightly pricing | `registerModule('rate', …)` |
| Discount stacking | `configure({ discountStrategy })` or `registerModule('discount', …)` |
| Fee calculations | `registerModule('fee', …)` |
| Tax base | `registerModule('tax', …)` |
| Marketplace fee | `registerModule('serviceFee', …)` |
| Payment timing | `registerModule('paymentSchedule', …)` or `configure` |
| Search order | `registerModule('ranking', …)` |
| Refund ladders | `CANCELLATION_POLICIES` in `packages/db/src/seed/catalog.ts` |
| Amenity catalogue | `AMENITIES` in the same file |
| Booking eligibility | `validateStay` in `core/availability/rules.ts` |
| Allowed transitions | `TRANSITIONS` in `core/booking/service.ts` |
| Onboarding steps | `STEPS` in `core/onboarding/service.ts` |
| Role permissions | `memberCanWrite` / `memberCanManageFinances` in `db/repositories/accounts.ts` |
| Scheduled work | `JOBS` in `core/jobs/scheduler.ts` |
| Design tokens | `:root` in `apps/web/src/app/globals.css` |
| Storage engine | `Db` in `packages/db/src/client.ts` |
