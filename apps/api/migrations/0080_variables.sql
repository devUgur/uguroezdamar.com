-- The vault (ADR 0065, structure plan S5): variables of the projects the agents work on, per stage, with shared
-- groups, the last versions, a log without values and read tokens for CI and CLI. Every value is stored encrypted
-- (AES-GCM, a key per tenant derived from PROVIDER_KEYS_SECRET, bound to tenant, owner, name and stage). No model, no
-- agent and no tool reads these tables: only apps/api/src/variables/ does (tests/api-variables-guard.test.ts).

-- A shared collection ("Sentry", "Stripe Test") that several projects include.
CREATE TABLE variable_groups (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  note TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_variable_groups_name ON variable_groups(tenant_id, lower(name));

-- Which groups a project includes, in the order they are resolved: a later group wins over an earlier one.
CREATE TABLE project_variable_groups (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  group_id TEXT NOT NULL REFERENCES variable_groups(id),
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, group_id)
);

-- One value: of a project or a group, for one stage or for all of them.
CREATE TABLE variables (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('project', 'group')),
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('all', 'development', 'preview', 'production')),
  -- secret: shown only after an explicit, logged reveal. plain: configuration the owner may read in the list.
  kind TEXT NOT NULL DEFAULT 'secret' CHECK (kind IN ('secret', 'plain')),
  -- A test value only (a sandbox key): the only ones the check step may ever get (ADR 0065, point 5; built with P5).
  is_test INTEGER NOT NULL DEFAULT 0,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  updated_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_variables_owner ON variables(tenant_id, owner_kind, owner_id, name, stage);

-- The last ten versions of a variable, the current one included, for comparing and going back.
CREATE TABLE variable_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  variable_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  kind TEXT NOT NULL,
  is_test INTEGER NOT NULL DEFAULT 0,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_variable_versions_variable ON variable_versions(tenant_id, variable_id, version);

-- Who did what to which name on which stage. Never a value.
CREATE TABLE variable_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  owner_kind TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  -- set | delete | reveal | restore | deliver | token_created | token_revoked | group_attached | group_detached
  action TEXT NOT NULL,
  -- Empty for a delivery, which hands out a whole stage at once; `detail` then says how many names.
  name TEXT,
  stage TEXT,
  actor TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_variable_audit_owner ON variable_audit(tenant_id, owner_kind, owner_id, id);

-- Read tokens for CI and CLI: one project, one stage, read only. Kept as SHA-256; the token itself is shown once.
CREATE TABLE variable_tokens (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  stage TEXT NOT NULL CHECK (stage IN ('development', 'preview', 'production')),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_variable_tokens_hash ON variable_tokens(token_hash);
CREATE INDEX idx_variable_tokens_project ON variable_tokens(tenant_id, project_id, revoked_at);
