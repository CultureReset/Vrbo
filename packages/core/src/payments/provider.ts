/**
 * Payment provider abstraction.
 *
 * `capturePayment` used to be the seam where a processor would go. This turns
 * that seam into a real interface with two implementations: a simulator (the
 * default, so the platform runs with no keys) and a Stripe adapter.
 *
 * What stays on our side of the line matters as much as what crosses it:
 *
 *   Ours       the payment schedule, idempotency keys, capture ordering,
 *              which charge a refund lands against, and the booking ledger
 *   Theirs     moving the money, holding the instrument, 3-D Secure
 *
 * That split is why swapping providers is a config change rather than a
 * rewrite — the sequencing logic that is easy to get subtly wrong never moves.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';
import type { CurrencyCode } from '@vrbo/shared/types';
import { AppError } from '@vrbo/shared/errors';

// ---------------------------------------------------------------------------
// The interface
// ---------------------------------------------------------------------------

/** A payment instrument as we are willing to hold it: a token, never a PAN. */
export type PaymentInstrument = {
  /** Provider-side token, e.g. a Stripe PaymentMethod id. */
  token: string;
  brand: string | null;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
};

export type ChargeRequest = {
  /** Our payment row id — becomes the provider's idempotency key. */
  reference: string;
  amount: number;
  currency: CurrencyCode;
  instrument: PaymentInstrument | null;
  /** Shown on the cardholder's statement. */
  descriptor: string;
  /** Free-form context echoed back on webhooks. */
  metadata: Record<string, string>;
  /**
   * Authorise now, capture later. Used for the security-deposit hold, which
   * must never actually take the money.
   */
  captureLater?: boolean;
};

export type ChargeResult = {
  /** Provider-side id, stored so a later refund can reference this charge. */
  providerRef: string;
  status: 'succeeded' | 'requires_action' | 'authorized' | 'failed';
  /** Populated when the issuer wants 3-D Secure. */
  clientSecret?: string;
  failureCode?: string;
  failureMessage?: string;
  last4?: string | null;
  brand?: string | null;
};

export type RefundRequest = {
  reference: string;
  /** The `providerRef` of the charge being refunded. */
  chargeRef: string;
  amount: number;
  currency: CurrencyCode;
  reason: string;
  metadata: Record<string, string>;
};

export type RefundResult = {
  providerRef: string;
  status: 'succeeded' | 'pending' | 'failed';
  failureMessage?: string;
};

export type PayoutRequest = {
  reference: string;
  amount: number;
  currency: CurrencyCode;
  /** Provider-side destination, e.g. a Stripe connected account id. */
  destination: string;
  metadata: Record<string, string>;
};

export type PayoutResult = {
  providerRef: string;
  status: 'paid' | 'pending' | 'failed';
  failureMessage?: string;
};

/** A normalised provider event, whatever shape the webhook arrived in. */
export type ProviderEvent = {
  id: string;
  type:
    | 'charge.succeeded'
    | 'charge.failed'
    | 'charge.refunded'
    | 'payout.paid'
    | 'payout.failed'
    | 'unknown';
  /** Our reference, recovered from the provider's metadata. */
  reference: string | null;
  providerRef: string | null;
  amount: number | null;
  raw: unknown;
};

export type PaymentProvider = {
  name: string;
  /** False for the simulator, so the UI can say so honestly. */
  live: boolean;

  charge(request: ChargeRequest): Promise<ChargeResult>;
  /** Captures a previously authorised charge. */
  capture(providerRef: string, amount?: number): Promise<ChargeResult>;
  /** Releases an authorisation without taking the money. */
  void(providerRef: string): Promise<void>;
  refund(request: RefundRequest): Promise<RefundResult>;
  payout(request: PayoutRequest): Promise<PayoutResult>;

  /** Verifies a webhook signature and normalises the payload. */
  parseWebhook(rawBody: string, signature: string | null): ProviderEvent;
};

// ---------------------------------------------------------------------------
// Simulator — the default
// ---------------------------------------------------------------------------

/**
 * Behaves like a processor without one. Deterministic rather than random, so
 * tests and demos are reproducible, and it can be steered into every failure
 * path a real processor produces:
 *
 *   instrument token 'tok_decline'      → hard decline
 *   instrument token 'tok_3ds'          → requires_action
 *   instrument token 'tok_insufficient' → insufficient funds
 */
export const simulatedProvider: PaymentProvider = {
  name: 'simulated',
  live: false,

  async charge(request: ChargeRequest): Promise<ChargeResult> {
    const token = request.instrument?.token ?? 'tok_visa';

    if (token === 'tok_decline') {
      return {
        providerRef: `sim_${request.reference}`,
        status: 'failed',
        failureCode: 'card_declined',
        failureMessage: 'The card was declined.',
      };
    }
    if (token === 'tok_insufficient') {
      return {
        providerRef: `sim_${request.reference}`,
        status: 'failed',
        failureCode: 'insufficient_funds',
        failureMessage: 'The card has insufficient funds.',
      };
    }
    if (token === 'tok_3ds') {
      return {
        providerRef: `sim_${request.reference}`,
        status: 'requires_action',
        clientSecret: `sim_secret_${request.reference}`,
      };
    }

    return {
      providerRef: `sim_${request.reference}`,
      status: request.captureLater ? 'authorized' : 'succeeded',
      last4: request.instrument?.last4 ?? '4242',
      brand: request.instrument?.brand ?? 'visa',
    };
  },

  async capture(providerRef: string): Promise<ChargeResult> {
    return { providerRef, status: 'succeeded' };
  },

  async void(): Promise<void> {
    // An authorisation that is never captured simply expires.
  },

  async refund(request: RefundRequest): Promise<RefundResult> {
    return { providerRef: `sim_re_${request.reference}`, status: 'succeeded' };
  },

  async payout(request: PayoutRequest): Promise<PayoutResult> {
    return { providerRef: `sim_po_${request.reference}`, status: 'paid' };
  },

  parseWebhook(rawBody: string): ProviderEvent {
    const parsed = JSON.parse(rawBody) as {
      id?: string;
      type?: string;
      reference?: string;
      providerRef?: string;
      amount?: number;
    };
    return {
      id: parsed.id ?? 'sim_evt',
      type: (parsed.type as ProviderEvent['type']) ?? 'unknown',
      reference: parsed.reference ?? null,
      providerRef: parsed.providerRef ?? null,
      amount: parsed.amount ?? null,
      raw: parsed,
    };
  },
};

// ---------------------------------------------------------------------------
// Stripe
// ---------------------------------------------------------------------------

export type StripeConfig = {
  secretKey: string;
  webhookSecret?: string;
  apiBase?: string;
  /** Stripe Connect account for host payouts, when using destination charges. */
  platformAccount?: string;
};

/**
 * Stripe adapter built on the REST API with `fetch` — no SDK dependency, which
 * keeps the API service's zero-dependency property intact.
 *
 * Two details that are easy to get wrong and are handled here:
 *
 *  - **Idempotency.** Our payment row id goes in the `Idempotency-Key` header,
 *    so a retried request returns the original charge instead of a second one.
 *  - **`amount` is already in minor units** on both sides, so nothing is
 *    multiplied or divided anywhere in this file.
 */
export function createStripeProvider(config: StripeConfig): PaymentProvider {
  const base = config.apiBase ?? 'https://api.stripe.com/v1';

  async function post<T>(path: string, form: Record<string, string>, idempotencyKey?: string): Promise<T> {
    const response = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.secretKey}`,
        'content-type': 'application/x-www-form-urlencoded',
        ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
      },
      body: new URLSearchParams(form).toString(),
    });

    const body = (await response.json()) as { error?: { code?: string; message?: string } };

    if (!response.ok) {
      throw new AppError(
        body.error?.code ?? 'payment_failed',
        body.error?.message ?? 'The payment could not be processed.',
        response.status === 402 ? 402 : 502,
      );
    }
    return body as T;
  }

  const flatten = (metadata: Record<string, string>) =>
    Object.fromEntries(Object.entries(metadata).map(([k, v]) => [`metadata[${k}]`, v]));

  type StripeIntent = {
    id: string;
    status: string;
    client_secret?: string;
    last_payment_error?: { code?: string; message?: string };
    charges?: { data: { payment_method_details?: { card?: { last4?: string; brand?: string } } }[] };
  };

  return {
    name: 'stripe',
    live: true,

    async charge(request: ChargeRequest): Promise<ChargeResult> {
      const intent = await post<StripeIntent>(
        '/payment_intents',
        {
          amount: String(request.amount),
          currency: request.currency.toLowerCase(),
          confirm: 'true',
          // Off-session: the guest is not present when the balance is taken.
          off_session: 'true',
          capture_method: request.captureLater ? 'manual' : 'automatic',
          statement_descriptor_suffix: request.descriptor.slice(0, 22),
          ...(request.instrument ? { payment_method: request.instrument.token } : {}),
          ...flatten({ ...request.metadata, reference: request.reference }),
        },
        request.reference,
      );

      const card = intent.charges?.data?.[0]?.payment_method_details?.card;

      const status: ChargeResult['status'] =
        intent.status === 'succeeded'
          ? 'succeeded'
          : intent.status === 'requires_capture'
            ? 'authorized'
            : intent.status === 'requires_action' || intent.status === 'requires_confirmation'
              ? 'requires_action'
              : 'failed';

      return {
        providerRef: intent.id,
        status,
        clientSecret: intent.client_secret,
        failureCode: intent.last_payment_error?.code,
        failureMessage: intent.last_payment_error?.message,
        last4: card?.last4 ?? null,
        brand: card?.brand ?? null,
      };
    },

    async capture(providerRef: string, amount?: number): Promise<ChargeResult> {
      const intent = await post<StripeIntent>(
        `/payment_intents/${providerRef}/capture`,
        amount === undefined ? {} : { amount_to_capture: String(amount) },
        `capture_${providerRef}`,
      );
      return { providerRef: intent.id, status: intent.status === 'succeeded' ? 'succeeded' : 'failed' };
    },

    async void(providerRef: string): Promise<void> {
      await post(`/payment_intents/${providerRef}/cancel`, {}, `cancel_${providerRef}`);
    },

    async refund(request: RefundRequest): Promise<RefundResult> {
      const refund = await post<{ id: string; status: string }>(
        '/refunds',
        {
          payment_intent: request.chargeRef,
          amount: String(request.amount),
          ...flatten({ ...request.metadata, reference: request.reference }),
        },
        request.reference,
      );
      return {
        providerRef: refund.id,
        status: refund.status === 'succeeded' ? 'succeeded' : refund.status === 'pending' ? 'pending' : 'failed',
      };
    },

    async payout(request: PayoutRequest): Promise<PayoutResult> {
      // Connect transfer: money moves from the platform balance to the host.
      const transfer = await post<{ id: string }>(
        '/transfers',
        {
          amount: String(request.amount),
          currency: request.currency.toLowerCase(),
          destination: request.destination,
          ...flatten({ ...request.metadata, reference: request.reference }),
        },
        request.reference,
      );
      return { providerRef: transfer.id, status: 'pending' };
    },

    parseWebhook(rawBody: string, signature: string | null): ProviderEvent {
      if (config.webhookSecret) {
        if (!signature) throw new AppError('bad_signature', 'Missing webhook signature.', 400);
        verifyStripeSignature(rawBody, signature, config.webhookSecret);
      }

      const event = JSON.parse(rawBody) as {
        id: string;
        type: string;
        data: { object: { id?: string; amount?: number; metadata?: Record<string, string> } };
      };

      const object = event.data.object;
      const typeMap: Record<string, ProviderEvent['type']> = {
        'payment_intent.succeeded': 'charge.succeeded',
        'payment_intent.payment_failed': 'charge.failed',
        'charge.refunded': 'charge.refunded',
        'transfer.paid': 'payout.paid',
        'transfer.failed': 'payout.failed',
      };

      return {
        id: event.id,
        type: typeMap[event.type] ?? 'unknown',
        reference: object.metadata?.reference ?? null,
        providerRef: object.id ?? null,
        amount: object.amount ?? null,
        raw: event,
      };
    },
  };
}

/**
 * Verifies Stripe's `t=…,v1=…` signature header.
 *
 * The timestamp check is not optional: without it a captured webhook can be
 * replayed forever, since the signature over an unchanged body stays valid.
 */
export function verifyStripeSignature(payload: string, header: string, secret: string, toleranceSec = 300): void {
  const parts = Object.fromEntries(
    header.split(',').map((part) => {
      const [k, ...rest] = part.split('=');
      return [k.trim(), rest.join('=')];
    }),
  );

  const timestamp = Number(parts.t);
  const provided = parts.v1;
  if (!timestamp || !provided) throw new AppError('bad_signature', 'Malformed webhook signature.', 400);

  if (Math.abs(Date.now() / 1000 - timestamp) > toleranceSec) {
    throw new AppError('bad_signature', 'Webhook timestamp is outside the tolerance window.', 400);
  }

  const expected = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');

  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new AppError('bad_signature', 'Webhook signature did not verify.', 400);
  }
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

let active: PaymentProvider = simulatedProvider;

export function setPaymentProvider(provider: PaymentProvider): void {
  active = provider;
}

export function getPaymentProvider(): PaymentProvider {
  return active;
}

/**
 * Installs Stripe when `STRIPE_SECRET_KEY` is present, otherwise leaves the
 * simulator in place. Called once at boot, so a deployment switches processor
 * by setting an environment variable and nothing else.
 */
export function configurePaymentProviderFromEnv(env: NodeJS.ProcessEnv = process.env): PaymentProvider {
  if (env.STRIPE_SECRET_KEY) {
    active = createStripeProvider({
      secretKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      platformAccount: env.STRIPE_PLATFORM_ACCOUNT,
    });
  }
  return active;
}
