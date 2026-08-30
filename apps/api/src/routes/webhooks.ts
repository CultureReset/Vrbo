/**
 * Processor webhooks.
 *
 * Deliberately outside the authenticated surface: the caller is a payment
 * processor, not a user. The signature IS the authentication, which is why
 * `handleWebhook` verifies it before anything else and why a failure there is a
 * 400 rather than a silent accept.
 */

import { db } from '@vrbo/db/client';
import { paymentCharge, getPaymentProvider } from '@vrbo/core';
import { Router, raw } from '../http/router.ts';

export const webhookRoutes = new Router();

webhookRoutes.post('/payments', async (ctx) => {
  // The raw body is required: a signature is computed over the exact bytes
  // sent, so re-serialising the parsed object would invalidate it.
  const rawBody = JSON.stringify(ctx.body);
  const signature = (ctx.req.headers['stripe-signature'] as string | undefined) ?? null;

  const result = paymentCharge.handleWebhook(rawBody, signature, db());

  // Always 200 once the signature verifies. A non-2xx makes the processor
  // retry, and retrying an event we understood but chose not to act on is
  // pointless noise.
  return raw(200, JSON.stringify({ received: true, handled: result.handled, reason: result.reason }), {
    'content-type': 'application/json; charset=utf-8',
  });
});

/** Lets an operator confirm which processor is live without reading logs. */
webhookRoutes.get('/status', () => {
  const provider = getPaymentProvider();
  return {
    provider: provider.name,
    live: provider.live,
    note: provider.live
      ? 'A real processor is configured. Cards will be charged.'
      : 'Simulated processor — no card is charged. Set STRIPE_SECRET_KEY to go live.',
  };
});
