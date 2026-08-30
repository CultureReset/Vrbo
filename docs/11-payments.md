# 11 — Payments and the processor

`capturePayment` used to be the seam where a real processor would go. This
turns that seam into an interface with two implementations: a **simulator**
(the default, so the platform runs with no keys at all) and a **Stripe
adapter**.

---

## What crosses the line, and what does not

The split matters more than the interface:

| | |
|---|---|
| **Ours** | the payment schedule, idempotency keys, capture ordering, which charge a refund lands against, the booking ledger |
| **Theirs** | moving the money, holding the instrument, 3-D Secure |

Everything that is easy to get subtly and expensively wrong stays on our side
and is tested. The processor is handed a single amount and a reference. That
is why swapping providers is a config change rather than a rewrite.

```bash
# No keys: the simulator. Nothing is charged, everything works.
node apps/api/src/server.ts
# → Payments: simulated (simulated — no card is charged)

# One environment variable, and it is live.
STRIPE_SECRET_KEY=sk_live_… STRIPE_WEBHOOK_SECRET=whsec_… node apps/api/src/server.ts
# → Payments: stripe
```

`configurePaymentProviderFromEnv()` runs once at boot. There is no other
switch, and no code path that checks which processor it is talking to — only
`provider.live`, and only so the UI can honestly say whether a card was
charged.

---

## Sync ledger, async network

This is the structural decision in the module, and it is the reason
`payments/` is two files.

`service.ts` holds the **ledger** — the schedule, the ordering, the totals. It
is **synchronous**, so it can run inside the same transaction as the booking
that created it. A reservation and its payment schedule are written atomically
or not at all.

`charge.ts` holds everything that **talks to a processor**. It is async, and it
never runs inside a transaction:

> Call the processor, *then* write what happened. Never the reverse, and never
> both inside one transaction — a rolled-back transaction cannot un-charge a
> card.

So `schedulePayments` inline-captures only when the provider is the simulator
(`!getPaymentProvider().live`). With a live processor it writes the schedule
and stops; `chargeDuePayments` picks it up out of band.

Refunds work the same way: `refundPayments` records `completed` against the
simulator and `pending` against a live processor, and `submitPendingRefunds`
sends the pending ones.

---

## Idempotency, twice over

A retried charge that creates a second charge is the worst bug in this file, so
it is prevented at two levels:

1. **Our check.** An already-captured payment returns `{ status: 'skipped' }`
   immediately, without a network call.
2. **Theirs.** The payment row id is sent as Stripe's `Idempotency-Key` header.
   A retry that somehow gets past the first check returns the *original*
   charge rather than making a new one.

```
Idempotency-Key: pay_01J…      # our row id, not a random uuid
metadata[reference]: pay_01J…  # so the webhook can find its way back
```

That `metadata[reference]` is what closes the loop: Stripe echoes it on every
webhook, so an inbound event resolves to exactly one payment row.

---

## Webhooks: at-least-once in, exactly-once applied

Processors guarantee at-least-once delivery. The same event **will** arrive
twice — that is not an edge case, it is the contract.

`payment_events.event_id` is `UNIQUE`, and `handleWebhook` inserts that row
**before doing any work**:

```
parse + verify signature
  ↓
SELECT … WHERE event_id = ?   → found?  return { handled: false }
  ↓
INSERT INTO payment_events    ← the UNIQUE constraint is the guarantee
  ↓
apply the effect (capture / fail / settle refund)
  ↓
UPDATE … SET processed_at
```

Insert-first is what turns at-least-once into exactly-once. An event that
throws mid-apply records the error on its row and re-raises, so it is visible
rather than lost.

The webhook route is `POST /api/webhooks/payments` and takes **no session** —
the signature *is* the authentication.

### Signature verification is not optional

`verifyStripeSignature` checks the HMAC **and** the timestamp:

```
t=1735689600,v1=<hmac-sha256 of "timestamp.payload">
```

Without the timestamp window, a captured webhook can be replayed forever — the
signature over an unchanged body stays valid indefinitely. The tolerance is 300
seconds. Comparison is `timingSafeEqual`, not `===`.

---

## The `payments` table, extended

Migration `0003_payment_provider.sql` adds:

| column | notes |
|---|---|
| `provider` | `'simulated'` by default — which processor took this one |
| `provider_ref` | Their id. A refund needs it to land on the right charge. |
| `instrument_token` | A token. **Never a PAN**, never a CVV, never an expiry. |
| `brand` | For display: "Visa ···· 4242" |
| `client_secret` | Set only while 3-D Secure is outstanding; cleared on capture |

and the same `provider` / `provider_ref` pair on `refunds`.

Nothing in this repository ever stores a card number. The instrument is a
provider-side token from the moment it exists, which is what keeps the
database out of PCI scope.

---

## Failure paths

The simulator is deterministic rather than random, so demos and tests are
reproducible, and it can be steered into every path a real processor produces:

| instrument token | outcome |
|---|---|
| *(anything else)* | `succeeded` |
| `tok_decline` | `failed` / `card_declined` |
| `tok_insufficient` | `failed` / `insufficient_funds` |
| `tok_3ds` | `requires_action` + a client secret |
| *(with `captureLater`)* | `authorized` — the deposit hold |

`captureLater` is the security deposit: authorise, never capture. A hold that
is never captured simply expires, which is what `void()` documents.

A Stripe card error surfaces as **402**, not 500 — a declined card is the
guest's problem to fix, not an outage.

---

## API

| method | path | auth |
|---|---|---|
| `POST` | `/api/webhooks/payments` | the signature |
| `GET` | `/api/webhooks/status` | none — reports the active provider |

```json
GET /api/webhooks/status
{
  "provider": "simulated",
  "live": false,
  "note": "Simulated processor — no card is charged. Set STRIPE_SECRET_KEY to go live."
}
```

---

## Adding another processor

Implement `PaymentProvider` — six methods — and call `setPaymentProvider`.
Nothing else in the codebase changes:

```ts
export const adyenProvider: PaymentProvider = {
  name: 'adyen',
  live: true,
  async charge(request) { … },   // return a normalised ChargeResult
  async capture(ref, amount) { … },
  async void(ref) { … },
  async refund(request) { … },
  async payout(request) { … },
  parseWebhook(body, signature) { … },  // verify, then normalise to ProviderEvent
};
```

The contract to honour:

* `amount` is **already in minor units** on both sides. Never multiply, never
  divide. The Stripe adapter has no arithmetic in it at all, and that is
  deliberate.
* `reference` must round-trip — put it in the processor's metadata so
  `parseWebhook` can return it.
* `parseWebhook` **must throw** on a bad signature. That throw becomes a 400.
* `providerRef` must be stored, because a refund needs the charge it belongs to.

---

## Tests

`packages/core/src/payments/provider.test.ts` — 18 tests. The Stripe half runs
against a stubbed `fetch`, so there is no key and no network, and the
assertions are on the **wire format** rather than on a mock's call log:

* amounts are sent verbatim in minor units (`123456`, never re-scaled)
* the idempotency key is the payment row id
* `metadata[reference]` is present, so the webhook can find the payment
* the statement descriptor is truncated to Stripe's 22-character limit
* a deposit hold sends `capture_method=manual` and comes back `authorized`
* a card error surfaces as 402 with the processor's code
* a refund carries the original `payment_intent`
* a valid signature verifies; a tampered body, a wrong secret, a malformed
  header and an hour-old timestamp all fail with 400
* a redelivered webhook leaves exactly one `payment_events` row and applies
  once
* a declined charge fails the payment rather than capturing it
* 3-D Secure parks the payment and returns a client secret without capturing
* charging an already-captured payment is a no-op
