-- Structure plan S7, ADR 0072: the project factory and what follows a deployment.

-- One run of the factory: a plan the owner approves as a whole, then its steps (factory/runs.ts). `kind` says whether it
-- builds a project or takes one down. The approval is of exactly `plan_hash`; a plan that changed needs a new one.
CREATE TABLE factory_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('provision', 'teardown')),
  project_id TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'running', 'waiting', 'done', 'failed', 'cancelled')),
  step TEXT,
  spec TEXT NOT NULL,
  plan TEXT NOT NULL,
  plan_hash TEXT NOT NULL,
  note TEXT,
  created_by TEXT,
  approved_by TEXT,
  approved_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_factory_runs_project ON factory_runs(tenant_id, project_id, created_at);

-- The inventory: every resource the factory made for a project, written before the provider is asked (state
-- 'planned'), so nothing exists that the platform does not know of. The teardown walks this list and nothing else.
CREATE TABLE project_resources (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  project_id TEXT,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  external_id TEXT,
  url TEXT,
  state TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'created', 'removed', 'archived', 'kept', 'failed')),
  note TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  removed_at INTEGER
);
CREATE UNIQUE INDEX idx_project_resources_run ON project_resources(tenant_id, run_id, kind, name);
CREATE INDEX idx_project_resources_project ON project_resources(tenant_id, project_id, position);

-- A dev environment that does not run (structure plan 2.6, SD8): one open row per app and slot, with the deployment
-- that failed as evidence and the ticket that repairs it. While a row is open, the project merges nothing but that
-- ticket (environments/incidents.ts, workflow/complete.ts).
CREATE TABLE deployment_incidents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  app TEXT NOT NULL,
  slot TEXT NOT NULL,
  deployment_id INTEGER NOT NULL,
  sha TEXT,
  log_url TEXT,
  task_id TEXT,
  opened_at INTEGER NOT NULL DEFAULT (unixepoch()),
  closed_at INTEGER
);
CREATE UNIQUE INDEX idx_deployment_incidents_open ON deployment_incidents(tenant_id, project_id, app, slot) WHERE closed_at IS NULL;
CREATE INDEX idx_deployment_incidents_project ON deployment_incidents(tenant_id, project_id, opened_at);
