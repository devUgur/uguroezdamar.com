-- The decision inbox with Web Push (planning-pipeline plan, PL6): where a card reaches Ugur's phone.
-- A browser that allowed notifications; endpoint is the push service's address for it (https, an allowed host).
CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT,
  failures INTEGER NOT NULL DEFAULT 0,
  last_ok_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX push_subscriptions_endpoint ON push_subscriptions (tenant_id, endpoint);

-- Which card (or daily report) was already announced, so each goes out once.
CREATE TABLE push_sent (
  tenant_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  sent_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, card_id)
);

-- The platform's own VAPID key pair, made on first use; the private half sealed with the key store's secret.
CREATE TABLE push_keys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  private_ciphertext TEXT NOT NULL,
  private_iv TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
