-- The owner's mandate for the Assistent (ADR 0073): which classes of action run on his word in a conversation,
-- without a separate approval. Without a row the default of policy/mandate.ts applies.
CREATE TABLE IF NOT EXISTS owner_mandates (
  tenant_id TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0,
  classes TEXT NOT NULL DEFAULT '[]',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
