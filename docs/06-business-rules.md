# 06 — Business rules

Everything about money and eligibility, and where each rule lives.

## The pricing ladder

One implementation, in [`packages/core/src/pricing/quote.ts`](../packages/core/src/pricing/quote.ts).
The listing page, the search card, checkout, the PMS reservation editor and the
stored booking record all call it. There is no second implementation to drift.

```
   nightly rates  →  discounts  →  fees  →  taxes  →  service fee
```

Displayed in that order too, because the order *is* the explanation.

### 1. Nightly rates — layered, cheapest layer first

| Layer | Source | Beats |
|---|---|---|
| 1. Base | `properties.base_nightly_rate` | — |
| 2. Rate rules | `rate_rules`, ascending `priority`, **last match wins** | base |
| 3. Date override | `availability_days.rate_override` | everything |

Within a matching rule, `weekend_rate` replaces `nightly_rate` on **Friday and
Saturday nights**.

Every night records which layer priced it (`source`, `sourceId`), so the PMS rate
inspector can explain any price back to the host.

```
Aug 1–15   $580   rate_rule "Summer peak 2026"
Aug 16–31  $320   rate_rule "Shoulder 2026"
Sep 3      $450   date_override
```

### 2. Discounts

Two kinds, both percentages off the rent subtotal.

**Length-of-stay** — `los_discounts`, "10% off 7+ nights". The engine takes the
**highest applicable threshold**, not the sum.

**Promotions** — `promotions`, with two independent windows: the *stay* dates it
covers and the *booking* dates it may be claimed on. "20% off March stays, if you
book in January" is a different offer from "20% off if you book in March".

| Type | Fires when |
|---|---|
| `early_bird` | Lead time ≥ `within_days` (default 120) |
| `last_minute` | Lead time ≤ `within_days` and ≥ 0 |
| `custom` | Whenever both windows match |

**Strategy** — `discountStrategy`, default `best_single`:

- **`best_single`** — the guest gets the single largest applicable discount. This
  is what most marketplaces do, because stacking a 30-night discount onto an
  early-bird promotion routinely prices a stay below the host's floor.
- **`stacked`** — every qualifying discount applies in sequence, each to what is
  left after the previous one.

Switchable at runtime in **Admin → Modules**.

### 3. Fees

The cleaning fee (a first-class property field) plus every enabled
`fee_definitions` row.

| Calculation | Formula |
|---|---|
| `flat` | `value` |
| `per_night` | `value × nights` |
| `per_guest` | `value × billableGuests` |
| `per_guest_per_night` | `value × billableGuests × nights` |
| `percent_of_rent` | `value% of rent after discount` |

`applies_above_guests` makes a fee a **threshold** fee: with a threshold of 6 and
8 guests, only 2 are billable. Below the threshold the fee does not apply at all.

**Billable guests are adults + children.** Infants are never charged and never
count toward occupancy — that is the industry convention and it is what the guest
picker tells the traveler.

The **pet fee** lives on `house_rules` rather than `fee_definitions`, because it
is conditional on pets being allowed at all.

### 4. Taxes

```
taxable base = (rent after discount if 'rent' in applies_to)
             + (cleaning              if 'cleaning' in applies_to)
             + (taxable fees          if 'fees'     in applies_to)
```

**Only fees the host marked `taxable` enter the base.** That flag materially
changes the guest total, which is why it is prominent in the fee editor.

| Calculation | Formula |
|---|---|
| `percent` | `base × value / 10000` — **stored in hundredths of a percent**, so 4.712% is `4712` and fractional rates survive an integer column |
| `flat_per_night` | `value × nights` |
| `flat_per_stay` | `value` |

**Long-stay exemption** — `exempt_after_nights`. Many jurisdictions stop treating
a stay as transient after 30, 90 or 182 nights. Exempt taxes still appear as a
zero line labelled "(exempt)", so the guest can see the rule applied rather than
wondering where a tax went.

Seeded examples: Florida 6% + 5% county (exempt after 182 nights), Hawaii 10.25%
TAT + 4.712% GET + 3% county, Colorado 2.9% + 8.2% city (city applies to fees
too), Savannah 8% plus a flat $5/night excise.

### 5. Marketplace service fee

`(rent after discount + fees) × serviceFeePct`, default 12%, optionally capped.

Charged to the **guest**. It is not deducted from the host and it is not host
revenue.

---

## Who gets what

```
Guest pays  =  rent − discounts + fees + taxes + service fee

Host gross  =  rent − discounts + fees          ← no taxes, no service fee
Commission  =  host gross × account.commission_pct
Host net    =  host gross − commission

Marketplace =  service fee + commission
Jurisdiction=  taxes
```

The **security deposit is excluded from the total**. It is authorised before
arrival and released after checkout.

Two invariants, asserted in tests:

- `total == subtotal + discountTotal + feeTotal + taxTotal + serviceFee`
- `total == sum(lines)` — what is displayed is what is charged

---

## Payment schedule

`depositPaymentScheduler`, driven by lead time.

| Lead time | Schedule |
|---|---|
| < `depositThresholdDays` (60) | **Full amount at booking** |
| ≥ 60 days | **`depositPct` (50%) now**, balance `balanceDueDaysBeforeCheckIn` (30) before arrival |

The balance date is clamped so it is never scheduled before the booking was made.

The split uses `allocateByWeights`, which provably preserves the total to the
cent: $7,910.23 splits to $3,955.12 + $3,955.11, never $3,955.115 twice.

A **pending request takes no money.** The schedule starts only when the host
accepts.

`capture-due-payments` charges instalments as they come due. Every payment
carries a deterministic `external_ref` — a retried capture finds the existing row
instead of charging twice.

---

## Cancellation and refunds

[`packages/core/src/booking/cancellation.ts`](../packages/core/src/booking/cancellation.ts)

The policy ladder decides what share of the **rent** comes back. Cleaning and the
service fee are governed separately.

### Tier selection
Tiers are sorted descending by `daysBeforeCheckIn`; the engine takes the **first
tier the cancellation date qualifies for**, so the most generous applicable tier
always wins. Boundaries are inclusive: at exactly 60 days, the 60-day tier
applies.

### The seeded ladders

| Policy | 60+ days | 30–59 | 14–29 | 7–13 | < 7 |
|---|---|---|---|---|---|
| **Relaxed** | 100% | 100% | 100% | 50% | 0% |
| **Moderate** | 100% | 100% | 50% | 0% | 0% |
| **Firm** | 100% | 50% | 0% | 0% | 0% |
| **Strict** | 100% | 0% | 0% | 0% | 0% |
| **No refund** | 0% | 0% | 0% | 0% | 0% |

### What each component does

| Component | Rule |
|---|---|
| **Rent** | `rent × refundPct` |
| **Cleaning** | Returned in full when `refund_cleaning_always` — a stay that does not happen incurs no cleaning |
| **Other fees** | Track the rent refund |
| **Tax** | Refunded **in proportion to the taxable amount actually returned** — you do not owe occupancy tax on a night nobody occupied |
| **Service fee** | Returned only if `refund_service_fee`, or the host cancelled |

**A host cancellation always refunds the guest in full**, regardless of the
listing's policy. The guest did nothing wrong and has to rebook at short notice.

The refund never exceeds `booking.total`, and `totalRefund + guestForfeits`
always equals it exactly — tested at every tier and lead time.

Cancelling also releases the nights immediately and **voids** unpaid scheduled
instalments, so a cancelled booking cannot later charge a balance.

---

## Availability and stay rules

[`packages/core/src/availability/rules.ts`](../packages/core/src/availability/rules.ts)

`validateStay` returns **every** reason a stay cannot be booked, not the first —
the booking form shows them all at once instead of making the guest discover them
one refresh at a time. The order matters: the UI shows the first as the headline.

| Code | Rule |
|---|---|
| `invalid_range` | Check-out must be at least one night after check-in |
| `not_bookable` | Listing is not published |
| `max_guests` | adults + children > `max_guests` (infants excluded) |
| `pets_not_allowed` | Pets requested where not allowed, or over `max_pets` |
| `unavailable` | Any night is booked, blocked or held. Names the first date |
| `min_nights` | The **strictest** of: stay rule, any rate rule covering the arrival night, and a per-date override |
| `max_nights` | Over `max_nights` |
| `advance_notice` | Inside `advance_notice_days`, or in the past |
| `booking_window` | Beyond `booking_window_days` |
| `check_in_day` / `check_out_day` | Weekday restrictions — Saturday-to-Saturday rentals |
| `turnover` | An adjacent night is occupied and `turnover_days > 0` |

Hosts booking on a guest's behalf pass `bypassStayRules`, which skips lead time,
day-of-week, min/max and turnover — but **never** availability. A host may waive
their own policies; they may not double-book.

---

## Booking lifecycle

```
inquiry ──► pending ──► confirmed ──► checked_in ──► completed
              │            │
              ├─► declined ├─► cancelled
              └─► expired  └─► cancelled
```

Transitions are declared as a table in
[`packages/core/src/booking/service.ts`](../packages/core/src/booking/service.ts);
anything else throws 422.

| Transition | Effects |
|---|---|
| → `pending` | Nights held (`hold`). `expires_at` set. **No money taken** |
| → `confirmed` | Re-checks availability, nights → `booked`, payment schedule starts, system message |
| → `declined` / `expired` | Nights released |
| → `cancelled` | Refund computed and issued, nights released, unpaid instalments voided, host payout adjusted |
| → `checked_in` / `completed` | By the `advance-stays` job |

`hold` versus `booked` matters: a pending request holds nights so a later instant
booking cannot overtake it while the host is deciding.

### Two rules govern everything here

1. **Nights are held in the same transaction that creates the reservation.**
   Availability is the lock; there is no separate lock table to fall out of step.
2. **The quote is frozen onto the booking at creation.** Later rate changes, new
   promotions or edited fees never alter a reservation that already exists.

---

## Payouts

[`packages/core/src/payouts/service.ts`](../packages/core/src/payouts/service.ts)

**A booking becomes payable `payoutReleaseDaysAfterCheckIn` (default 1) after
check-in** — not at booking. The marketplace holds the money until the guest has
arrived and not immediately complained.

A booking is included when it is confirmed/checked-in/completed, past the release
date, has money actually collected, and is not already in a payout batch.

Lines per booking:

| Kind | Sign | Amount |
|---|---|---|
| `booking_rent` | + | rent after discount |
| `booking_fees` | + | fees |
| `commission` | − | `host gross × commission_pct` |
| `refund_clawback` | − | what was refunded to the guest |

**Invariant: lines sum to `net_amount`.** `runPayout` asserts it before writing
and throws if it fails. A payout that does not reconcile is worse than no payout.

---

## Search ranking

[`packages/core/src/search/ranking.ts`](../packages/core/src/search/ranking.ts)

Ranking is a product decision, so it is a module rather than a SQL `ORDER BY`.
Every term is named and bounded, and the breakdown travels with each result — the
admin ranking debugger can explain why A outranked B.

| Term | Weight | What it measures |
|---|---|---|
| `quality` | 0.32 | Rating, **shrunk toward a 4.3 prior with weight 8** — a 5.0 from two guests should not beat a 4.8 from ninety |
| `popularity` | 0.18 | Review volume, log-scaled so 400 reviews does not swamp 40 |
| `value` | 0.20 | Price relative to the **median of the current result set** |
| `fit` | 0.18 | Match against the filters actually applied |
| `conversion` | 0.08 | Instant Book, photo depth |
| `freshness` | 0.04 | A visibility grace period for unreviewed listings |

Search runs in two stages. Stage one narrows with SQL — the cheap, indexable
predicates. Stage two prices and scores the survivors in memory, because a real
quote depends on seasonal rules, discounts and per-night availability that no
single query can express. Stage one is deliberately generous: it must never drop
a listing stage two would have kept.

---

## Reviews

**Double-blind.** A review is written after checkout but stays unpublished until
both sides submit, or the 14-day window closes. That is what stops retaliatory
scoring.

- Only a `completed` stay can be reviewed, only by its two parties, once each.
- The write window is 90 days after checkout.
- Publishing recomputes the property's rating — **re-aggregated, never
  incremented**, which costs a query and removes a class of drift bugs.
- Hosts get one public response per review.

---

## Where to change these rules

| Rule | Where |
|---|---|
| Service fee, commission, deposit policy, request expiry, payout delay, discount strategy | `DEFAULT_CONFIG` in `packages/core/src/modules/registry.ts`, or live in **Admin → Modules** |
| Rate layering | `layeredRateResolver` in `pricing/engines.ts` |
| Which discounts apply | `standardDiscountEngine` |
| Fee calculations | `standardFeeEngine` |
| Tax base | `standardTaxEngine` |
| Payment timing | `depositPaymentScheduler` |
| Ranking | `relevanceRanking` in `search/ranking.ts` |
| Refund ladders | `CANCELLATION_POLICIES` in `packages/db/src/seed/catalog.ts` |
| Eligibility rules | `validateStay` in `availability/rules.ts` |
| Allowed transitions | `TRANSITIONS` in `booking/service.ts` |

Replacing any of the first seven is a single `registerModule()` call — see
[08 — Extending](08-extending.md).
