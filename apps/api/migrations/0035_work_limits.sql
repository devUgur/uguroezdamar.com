-- Limits the owner sets (office master plan, phase 1): money per day and per ticket, and how many tickets the team
-- implements at the same time. One row for the tenant (scope_id '') and one per project that differs from it.
-- NULL keeps the default of the code (work/limits.ts).
CREATE TABLE work_limits (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  scope TEXT NOT NULL CHECK (scope IN ('tenant', 'project')),
  scope_id TEXT NOT NULL DEFAULT '',
  daily_usd REAL,
  ticket_usd REAL,
  max_parallel INTEGER,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, scope, scope_id)
);

-- The cost of one ticket is summed on every stage of its runs.
CREATE INDEX idx_model_calls_task ON model_calls(tenant_id, task_id);
