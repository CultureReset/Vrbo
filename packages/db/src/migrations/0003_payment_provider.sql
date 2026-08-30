-- ============================================================================
-- 0003_payment_provider — columns a real processor needs
--
-- `external_ref` stays what it always was: OUR idempotency key, generated
-- before we call anyone. `provider_ref` is THEIR id for the resulting charge,
-- which is what a later refund has to be issued against.
-- ============================================================================

ALTER TABLE payments ADD COLUMN provider TEXT NOT NULL DEFAULT 'simulated';
-- The processor's charge id (e.g. a Stripe PaymentIntent). NULL until charged.
ALTER TABLE payments ADD COLUMN provider_ref TEXT;
-- Tokenised instrument. Never a card number — this is a reference to one held
-- at the processor.
ALTER TABLE payments ADD COLUMN instrument_token TEXT;
ALTER TABLE payments ADD COLUMN brand TEXT;
-- Set when the issuer wants 3-D Secure; the client completes the challenge.
ALTER TABLE payments ADD COLUMN client_secret TEXT;

ALTER TABLE refunds ADD COLUMN provider TEXT NOT NULL DEFAULT 'simulated';
ALTER TABLE refunds ADD COLUMN provider_ref TEXT;

CREATE INDEX idx_payments_provider_ref ON payments(provider_ref);

-- Every provider event we have already handled. A processor guarantees
-- at-least-once delivery, so the same webhook WILL arrive twice; this table is
-- what makes handling it exactly-once.
CREATE TABLE payment_events (
  id           TEXT PRIMARY KEY,
  provider     TEXT NOT NULL,
  -- The provider's event id. UNIQUE is the whole point of this table.
  event_id     TEXT NOT NULL UNIQUE,
  type         TEXT NOT NULL,
  reference    TEXT,
  provider_ref TEXT,
  amount       INTEGER,
  payload      TEXT NOT NULL,
  received_at  TEXT NOT NULL,
  processed_at TEXT,
  error        TEXT
);
CREATE INDEX idx_payment_events_reference ON payment_events(reference);
