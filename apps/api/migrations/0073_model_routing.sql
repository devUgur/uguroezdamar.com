-- Model routing (ADR 0066): the tenant's routing policy, what the platform learned about each model, and a key's free tier.

CREATE TABLE tenant_routing (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  -- manual | auto | free
  mode TEXT NOT NULL DEFAULT 'manual',
  -- balanced | quality | speed | cost
  priority TEXT NOT NULL DEFAULT 'balanced',
  -- Free mode: a paid model may answer once every free one failed.
  paid_fallback INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 6,
  -- Thompson sampling: sometimes try a less proven model.
  explore INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- One row per tenant, provider and model; model '' is the provider as a whole (refused key).
-- ok, failed and bad_output are counts that decay with a half-life of three days (apps/api/src/models/health.ts).
CREATE TABLE model_stats (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,
  ok REAL NOT NULL DEFAULT 0,
  failed REAL NOT NULL DEFAULT 0,
  bad_output REAL NOT NULL DEFAULT 0,
  -- Exponentially weighted means in milliseconds.
  latency_ms INTEGER,
  first_token_ms INTEGER,
  -- Failures in a row; the cooldown doubles with each.
  streak INTEGER NOT NULL DEFAULT 0,
  -- Milliseconds since the epoch until which the model is skipped.
  cooldown_until INTEGER,
  last_status INTEGER,
  last_error TEXT,
  -- Smallest prompt (estimated tokens) the model refused as too long.
  context_limit INTEGER,
  no_tools INTEGER NOT NULL DEFAULT 0,
  calls INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, provider_id, model)
);

-- The owner says this key is on the provider's free tier: all its models count 0 $ and may serve the free mode.
-- NULL: as the provider is configured.
ALTER TABLE provider_credentials ADD COLUMN free_tier INTEGER;
