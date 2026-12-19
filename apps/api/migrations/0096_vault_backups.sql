-- Backups of the vault (ADR 0075). A backup is one file in the blob store holding every variable of a tenant,
-- sealed to the tenant's recipient key. The API keeps the public half only, so it writes backups and opens none.

-- The key new backups of a tenant are sealed to. One per tenant; the private half never reaches the API.
CREATE TABLE vault_backup_recipients (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  -- RSA, SPKI, base64. Public by nature.
  public_key TEXT NOT NULL,
  -- SHA-256 of the SPKI bytes: says which key file opens a backup.
  fingerprint TEXT NOT NULL,
  set_by TEXT,
  set_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Which backups exist and where they lie. Never a value: the file is in the blob store, sealed.
CREATE TABLE vault_backups (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  blob_key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('schedule', 'owner')),
  variable_count INTEGER NOT NULL DEFAULT 0,
  version_count INTEGER NOT NULL DEFAULT 0,
  group_count INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  -- SHA-256 of the sealed file, to tell a copy from a changed one.
  digest TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_vault_backups_tenant ON vault_backups(tenant_id, created_at);
