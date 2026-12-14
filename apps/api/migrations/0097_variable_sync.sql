-- Passing the vault's variables on to a hoster (ADR 0077). Vercel builds and runs an app with the variables its own
-- project holds; these tables say for which projects the platform keeps them equal to the vault, and what it wrote.

-- A project whose variables the platform keeps in step with its hoster by itself.
CREATE TABLE variable_sync_settings (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  -- 1: the clock passes changes on. 0: only when the owner asks.
  auto INTEGER NOT NULL DEFAULT 0,
  -- JSON array of the vault's stages that are passed on: development, preview, production.
  stages TEXT NOT NULL DEFAULT '["development","preview","production"]',
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id)
);

-- What the platform wrote to a hoster, per name. Never a value: `marker` names the row and version it came from.
-- Only names listed here are ever removed at the hoster again; what someone set there by hand is left alone.
CREATE TABLE variable_sync_state (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  app TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('development', 'preview', 'production')),
  name TEXT NOT NULL,
  marker TEXT NOT NULL,
  synced_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, app, stage, name)
);
