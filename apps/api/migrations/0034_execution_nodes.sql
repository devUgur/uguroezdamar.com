-- Owner-managed local execution nodes (ADR 0042). Pairing credentials are stored only as hashes and are
-- consumed atomically with node creation. No node is executable until the connection and executor gates ship.
CREATE TABLE IF NOT EXISTS node_enrollments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  project_id TEXT,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_node_enrollments_expiry ON node_enrollments(expires_at);

CREATE TABLE IF NOT EXISTS execution_nodes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  enrollment_id TEXT NOT NULL UNIQUE REFERENCES node_enrollments(id),
  name TEXT NOT NULL,
  project_id TEXT,
  public_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'paired' CHECK (status IN ('paired', 'online', 'offline', 'revoked')),
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  last_seen_at INTEGER,
  active_session_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  revoked_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_execution_nodes_tenant ON execution_nodes(tenant_id, created_at DESC);

-- IPs are not retained. The public one-time exchange keeps only a hash for a short rate-limit window.
CREATE TABLE IF NOT EXISTS node_enrollment_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_node_enrollment_attempts_window ON node_enrollment_attempts(window_start);
