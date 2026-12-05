-- The autopilot (ADR 0067): per project, the platform itself takes the next step the situation computes, where Ugur
-- would otherwise click: draft and approve the goal, approve plan, design and review patch, answer questions with
-- their proposal after a grace period, start sprints and tickets, and plan the next initiative from PRODUCT.md.
-- The hard limits of ADR 0040 stay (CI/CD, release to main, new repositories, merging in the platform's repository).

CREATE TABLE project_autopilot (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  -- How long a question waits for Ugur before the autopilot answers it with its proposal.
  grace_minutes INTEGER NOT NULL DEFAULT 30,
  -- At most this many initiatives the autopilot starts per project and day (circuit breaker against endless planning).
  initiatives_per_day INTEGER NOT NULL DEFAULT 2,
  -- Set by the circuit breaker; Ugur resumes by switching the autopilot on again.
  paused_at INTEGER,
  paused_reason TEXT,
  -- One tick per project at a time: the cron of the worker and a manual run never act twice.
  lease_until INTEGER,
  -- What the last tick did or why it waited, for the office.
  last_note TEXT,
  last_tick_at INTEGER,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id)
);

-- Every step the autopilot took or tried, newest last: what it did, on what, and how it ended.
CREATE TABLE autopilot_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  -- answer | approve_goal | revise_goal | approve_design | approve_plan | approve_review | skip_review | retry |
  -- start_sprint | start_task | start_goal | next_initiative | pause
  move TEXT NOT NULL,
  target_id TEXT,
  -- done | failed
  outcome TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX idx_autopilot_log_project ON autopilot_log(tenant_id, project_id, created_at);
