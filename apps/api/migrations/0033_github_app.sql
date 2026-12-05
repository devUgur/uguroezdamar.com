-- The one GitHub App of the platform (ADR 0046), registered from apps/api/src/github/manifest.ts. Its credentials are
-- sealed with the platform key (PROVIDER_KEYS_SECRET, as the model keys of ADR 0033); one row at most.
CREATE TABLE IF NOT EXISTS github_app (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  app_id INTEGER NOT NULL,
  slug TEXT NOT NULL,
  owner_login TEXT NOT NULL,
  client_id TEXT NOT NULL,
  -- AES-GCM ciphertext and IV, base64.
  private_key TEXT NOT NULL,
  private_key_iv TEXT NOT NULL,
  webhook_secret TEXT NOT NULL,
  webhook_secret_iv TEXT NOT NULL,
  client_secret TEXT NOT NULL,
  client_secret_iv TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- The user sign-in that comes with the installation (request_oauth_on_install): for what GitHub keeps from bots, such
-- as Projects V2 on personal accounts. One per tenant, sealed; renewed before it expires.
CREATE TABLE IF NOT EXISTS github_user_tokens (
  tenant_id TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  access_token TEXT NOT NULL,
  access_token_iv TEXT NOT NULL,
  refresh_token TEXT,
  refresh_token_iv TEXT,
  expires_at INTEGER,
  refresh_expires_at INTEGER,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
