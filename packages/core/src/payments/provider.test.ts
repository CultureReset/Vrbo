/**
 * Payment provider tests.
 *
 * Three things are worth proving here, because each is a way to lose money:
 *
 *  1. The Stripe adapter sends the right request — amounts in minor units,
 *     never re-scaled, and an idempotency key on every mutation.
 *  2. Webhook signatures are actually verified, including the replay window.
 *  3. A redelivered webhook is applied exactly once.
 *
 * The Stripe half runs against a stubbed `fetch`, so no key and no network are
 * needed and the assertions are on the wire format rather than on a mock.
 */

import test, { after, afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createTestDatabase, type TestContext } from '@vrbo/db/testing';
import { payments as paymentRepo } from '@vrbo/db/repositories';
import { addDays, today } from '@vrbo/shared/dates';
import { isAppError } from '@vrbo/shared/errors';
import '../bootstrap.ts';
import { buildQuote } from '../pricing/quote.ts';
import { createBooking } from '../booking/service.ts';
import { chargePayment, handleWebhook } from './charge.ts';
import {
  createStripeProvider,
  getPaymentProvider,
  setPaymentProvider,
  simulatedProvider,
  verifyStripeSignature,
  configurePaymentProviderFromEnv,
  type ChargeRequest,
} from './provider.ts';

let ctx: TestContext;
const guests = { adults: 2, children: 0, infants: 0, pets: 0 };

before(() => {
  ctx = createTestDatabase();
});
after(() => ctx.close());
afterEach(() => setPaymentProvider(simulatedProvider));

/** A confirmed reservation with a real payment schedule attached. */
function bookingWithPayments(offset: number) {
  const propertyId = ctx.property('destin_condo');
  let want = 3;

  for (let i = 0; i < 200; i++) {
    const checkIn = addDays(today(), offset + i);
    const quote = buildQuote({ propertyId, checkIn, checkOut: addDays(checkIn, want), guests }, {}, ctx.db);

    if (quote.errors.length === 0) {
      const { booking } = createBooking(
        {
          propertyId,
          travelerId: ctx.user('trav_jordan'),
          checkIn,
          checkOut: addDays(checkIn, want),
          guests,
        },
        ctx.db,
      );
      return { booking, payments: paymentRepo.listPayments(booking.id, ctx.db) };
    }

    const min = quote.errors.find((e) => e.code === 'min_nights');
    if (min) want = Math.max(want, Number((min.meta as { required?: number })?.required ?? want));
  }
  throw new Error('No bookable window.');
}

// --- The simulator ---------------------------------------------------------

test('the simulator is the default and says it is not live', () => {
  const provider = getPaymentProvider();
  assert.equal(provider.name, 'simulated');
  assert.equal(provider.live, false, 'the UI must be able to say no card was charged');
});

test('the simulator can be steered into every failure path', async () => {
  const base: ChargeRequest = {
    reference: 'pay_test',
    amount: 25_000,
    currency: 'USD',
    instrument: null,
    descriptor: 'Stay',
    metadata: {},
  };
  const withToken = (token: string): ChargeRequest => ({
    ...base,
    instrument: { token, brand: null, last4: null, expMonth: null, expYear: null },
  });

  assert.equal((await simulatedProvider.charge(base)).status, 'succeeded');
  assert.equal((await simulatedProvider.charge(withToken('tok_decline'))).status, 'failed');
  assert.equal((await simulatedProvider.charge(withToken('tok_insufficient'))).failureCode, 'insufficient_funds');

  const threeDS = await simulatedProvider.charge(withToken('tok_3ds'));
  assert.equal(threeDS.status, 'requires_action');
  assert.ok(threeDS.clientSecret, '3-D Secure returns a secret for the browser to finish with');

  assert.equal((await simulatedProvider.charge({ ...base, captureLater: true })).status, 'authorized');
});

// --- Charging through the provider -----------------------------------------

test('a declined charge fails the payment rather than capturing it', async () => {
  const { payments } = bookingWithPayments(60);
  const scheduled = payments.find((p) => p.status === 'scheduled') ?? payments[0];

  // Point this payment at the declining instrument.
  paymentRepo.updatePayment(scheduled.id, { instrumentToken: 'tok_decline', status: 'scheduled' }, ctx.db);

  const outcome = await chargePayment(scheduled.id, ctx.db);
  assert.equal(outcome.status, 'failed');
  assert.equal(paymentRepo.findPayment(scheduled.id, ctx.db)!.status, 'failed');
});

test('3-D Secure parks the payment and hands back a client secret', async () => {
  const { payments } = bookingWithPayments(110);
  const scheduled = payments.find((p) => p.status === 'scheduled') ?? payments[0];
  paymentRepo.updatePayment(scheduled.id, { instrumentToken: 'tok_3ds', status: 'scheduled' }, ctx.db);

  const outcome = await chargePayment(scheduled.id, ctx.db);
  assert.equal(outcome.status, 'requires_action');
  assert.ok(outcome.clientSecret);

  const stored = paymentRepo.findPayment(scheduled.id, ctx.db)!;
  assert.notEqual(stored.status, 'captured', 'nothing is captured until the cardholder confirms');
});

test('charging an already-captured payment is a no-op', async () => {
  const { payments } = bookingWithPayments(160);
  const scheduled = payments.find((p) => p.status === 'scheduled') ?? payments[0];
  paymentRepo.updatePayment(scheduled.id, { status: 'scheduled', instrumentToken: null }, ctx.db);

  const first = await chargePayment(scheduled.id, ctx.db);
  assert.equal(first.status, 'captured');

  const second = await chargePayment(scheduled.id, ctx.db);
  assert.equal(second.status, 'skipped', 'a retry must not charge the card twice');
});

// --- Webhooks --------------------------------------------------------------

test('a redelivered webhook is applied exactly once', () => {
  const { payments } = bookingWithPayments(210);
  const scheduled = payments.find((p) => p.status === 'scheduled') ?? payments[0];
  paymentRepo.updatePayment(scheduled.id, { status: 'scheduled' }, ctx.db);

  const body = JSON.stringify({
    id: 'evt_exactly_once',
    type: 'charge.succeeded',
    reference: scheduled.externalRef,
    providerRef: 'sim_ch_1',
    amount: scheduled.amount,
  });

  const first = handleWebhook(body, null, ctx.db);
  assert.equal(first.handled, true);
  assert.equal(first.reason, 'Payment captured.');
  assert.equal(paymentRepo.findPayment(scheduled.id, ctx.db)!.status, 'captured');

  const second = handleWebhook(body, null, ctx.db);
  assert.equal(second.handled, false, 'the duplicate is recognised');
  assert.match(second.reason, /already processed/i);

  const rows = ctx.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM payment_events WHERE event_id = ?', [
    'evt_exactly_once',
  ])!;
  assert.equal(rows.n, 1, 'one stored event, however many times it arrives');
});

test('a webhook for an unknown reference is recorded but changes nothing', () => {
  const body = JSON.stringify({
    id: 'evt_orphan',
    type: 'charge.succeeded',
    reference: 'pay_does_not_exist',
  });

  const result = handleWebhook(body, null, ctx.db);
  assert.equal(result.handled, true);
  assert.match(result.reason, /no action/i);
  assert.ok(ctx.db.get('SELECT 1 FROM payment_events WHERE event_id = ?', ['evt_orphan']));
});

test('a charge.failed webhook marks the payment failed', () => {
  const { payments } = bookingWithPayments(260);
  const scheduled = payments.find((p) => p.status === 'scheduled') ?? payments[0];
  paymentRepo.updatePayment(scheduled.id, { status: 'scheduled' }, ctx.db);

  const result = handleWebhook(
    JSON.stringify({ id: 'evt_failed', type: 'charge.failed', reference: scheduled.externalRef }),
    null,
    ctx.db,
  );

  assert.equal(result.reason, 'Payment marked failed.');
  assert.equal(paymentRepo.findPayment(scheduled.id, ctx.db)!.status, 'failed');
});

// --- Stripe signatures -----------------------------------------------------

const SECRET = 'whsec_test_secret';

function sign(payload: string, timestamp = Math.floor(Date.now() / 1000)): string {
  const v1 = createHmac('sha256', SECRET).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

test('a valid Stripe signature verifies', () => {
  const payload = JSON.stringify({ id: 'evt_1', type: 'charge.succeeded' });
  assert.doesNotThrow(() => verifyStripeSignature(payload, sign(payload), SECRET));
});

test('a tampered body fails verification', () => {
  const payload = JSON.stringify({ id: 'evt_1', amount: 1000 });
  const header = sign(payload);
  const tampered = JSON.stringify({ id: 'evt_1', amount: 100_000 });

  assert.throws(
    () => verifyStripeSignature(tampered, header, SECRET),
    (err: unknown) => isAppError(err) && err.status === 400,
  );
});

test('the wrong secret fails verification', () => {
  const payload = JSON.stringify({ id: 'evt_1' });
  assert.throws(
    () => verifyStripeSignature(payload, sign(payload), 'whsec_other'),
    (err: unknown) => isAppError(err) && err.status === 400,
  );
});

test('an old signature is refused, so a capture cannot be replayed forever', () => {
  const payload = JSON.stringify({ id: 'evt_1' });
  const hourAgo = Math.floor(Date.now() / 1000) - 3600;

  assert.throws(
    () => verifyStripeSignature(payload, sign(payload, hourAgo), SECRET),
    (err: unknown) => isAppError(err) && /tolerance/i.test(err.message),
  );
});

test('a malformed signature header is refused', () => {
  assert.throws(
    () => verifyStripeSignature('{}', 'nonsense', SECRET),
    (err: unknown) => isAppError(err) && err.status === 400,
  );
});

// --- The Stripe wire format ------------------------------------------------

/** Captures what the adapter would have sent, and replies with a canned body. */
function stubFetch(reply: unknown, status = 200) {
  const calls: { url: string; headers: Record<string, string>; form: URLSearchParams }[] = [];
  const original = globalThis.fetch;

  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
      form: new URLSearchParams(String(init?.body ?? '')),
    });
    return {
      ok: status < 400,
      status,
      json: async () => reply,
    } as Response;
  }) as typeof fetch;

  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('Stripe charges are sent in minor units with an idempotency key', async () => {
  const stub = stubFetch({ id: 'pi_123', status: 'succeeded', charges: { data: [] } });

  try {
    const stripe = createStripeProvider({ secretKey: 'sk_test_x', apiBase: 'https://stripe.test/v1' });
    const result = await stripe.charge({
      reference: 'pay_abc',
      amount: 123_456, // $1,234.56
      currency: 'USD',
      instrument: { token: 'pm_card', brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
      descriptor: 'Emerald Shores Condo Retreat',
      metadata: { bookingId: 'bkg_1' },
    });

    assert.equal(result.status, 'succeeded');
    assert.equal(result.providerRef, 'pi_123');

    const [call] = stub.calls;
    assert.equal(call.url, 'https://stripe.test/v1/payment_intents');
    assert.equal(call.form.get('amount'), '123456', 'sent verbatim — never multiplied or divided');
    assert.equal(call.form.get('currency'), 'usd');
    assert.equal(call.form.get('payment_method'), 'pm_card');
    assert.equal(call.form.get('off_session'), 'true');
    assert.equal(call.form.get('capture_method'), 'automatic');
    assert.equal(
      call.form.get('statement_descriptor_suffix')!.length <= 22,
      true,
      'Stripe rejects a descriptor over 22 characters',
    );
    assert.equal(call.form.get('metadata[reference]'), 'pay_abc', 'so the webhook can find the payment');
    assert.equal(call.headers['idempotency-key'], 'pay_abc', 'a retry returns the original charge');
    assert.equal(call.headers.authorization, 'Bearer sk_test_x');
  } finally {
    stub.restore();
  }
});

test('a deposit hold authorises rather than capturing', async () => {
  const stub = stubFetch({ id: 'pi_hold', status: 'requires_capture' });

  try {
    const stripe = createStripeProvider({ secretKey: 'sk_test_x', apiBase: 'https://stripe.test/v1' });
    const result = await stripe.charge({
      reference: 'pay_hold',
      amount: 50_000,
      currency: 'USD',
      instrument: null,
      descriptor: 'Deposit',
      metadata: {},
      captureLater: true,
    });

    assert.equal(result.status, 'authorized', 'a hold must never take the money');
    assert.equal(stub.calls[0].form.get('capture_method'), 'manual');
  } finally {
    stub.restore();
  }
});

test('a card error surfaces as 402 rather than a 500', async () => {
  const stub = stubFetch({ error: { code: 'card_declined', message: 'Your card was declined.' } }, 402);

  try {
    const stripe = createStripeProvider({ secretKey: 'sk_test_x', apiBase: 'https://stripe.test/v1' });
    await assert.rejects(
      stripe.charge({
        reference: 'pay_bad',
        amount: 1000,
        currency: 'USD',
        instrument: null,
        descriptor: 'Stay',
        metadata: {},
      }),
      (err: unknown) => isAppError(err) && err.status === 402 && err.code === 'card_declined',
    );
  } finally {
    stub.restore();
  }
});

test('a refund references the original charge', async () => {
  const stub = stubFetch({ id: 're_1', status: 'succeeded' });

  try {
    const stripe = createStripeProvider({ secretKey: 'sk_test_x', apiBase: 'https://stripe.test/v1' });
    const result = await stripe.refund({
      reference: 'ref_1',
      chargeRef: 'pi_123',
      amount: 20_000,
      currency: 'USD',
      reason: 'guest_cancelled',
      metadata: {},
    });

    assert.equal(result.status, 'succeeded');
    assert.equal(stub.calls[0].form.get('payment_intent'), 'pi_123', 'refunds must land on the right charge');
    assert.equal(stub.calls[0].form.get('amount'), '20000');
  } finally {
    stub.restore();
  }
});

// --- Configuration ---------------------------------------------------------

test('the provider is chosen by environment and nothing else', () => {
  setPaymentProvider(simulatedProvider);
  assert.equal(configurePaymentProviderFromEnv({} as NodeJS.ProcessEnv).name, 'simulated');

  const live = configurePaymentProviderFromEnv({ STRIPE_SECRET_KEY: 'sk_test_x' } as NodeJS.ProcessEnv);
  assert.equal(live.name, 'stripe');
  assert.equal(live.live, true);
});
