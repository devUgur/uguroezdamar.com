-- Flows that start by themselves (efficiency plan E18, ADR 0081): the CI of a project's integration branch is red, or a
-- week has passed. Which flow starts on what stands in its FLOW.md; here is what the owner switched and what started.

-- The owner's switch per project and flow. No row: the flow's own default (the project's mode, or off).
CREATE TABLE flow_switches (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  flow TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, flow)
);

-- Every start, once per cause: `ci:<commit>` or `day:<date>`. The unique key keeps two deliveries of one event, or an
-- event and the clock, from starting the same work twice.
CREATE TABLE flow_starts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  flow TEXT NOT NULL,
  cause TEXT NOT NULL,
  -- The ticket the flow runs on; NULL only between the claim and the start.
  task_id TEXT,
  -- What the report says, and the tickets the platform filed from it (JSON array of ids); NULL until it ended.
  report TEXT,
  tickets TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_flow_starts_cause ON flow_starts(tenant_id, project_id, flow, cause);
CREATE INDEX idx_flow_starts_recent ON flow_starts(tenant_id, project_id, flow, created_at);
CREATE INDEX idx_flow_starts_task ON flow_starts(tenant_id, task_id);
