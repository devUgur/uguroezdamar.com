-- Orchestration plan O2 (03.12.2026): one row per handover from a conversation to a role (`delegate`).
-- The receiving side is a flow (planning, delivery, quick job) or a conversation of its own; what it does is
-- reported back into the conversation it came from (from_thread), written by the platform without a model.
-- depth and chain keep handovers to three levels and free of loops.
CREATE TABLE delegations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'owner',
  project_id TEXT,
  from_thread TEXT NOT NULL,
  from_agent TEXT NOT NULL,
  to_agent TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('conversation', 'planning', 'delivery', 'quick', 'review')),
  brief TEXT NOT NULL,
  thread_id TEXT,
  task_id TEXT,
  workflow_run_id TEXT,
  depth INTEGER NOT NULL DEFAULT 1,
  chain TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'waiting', 'answered', 'done', 'cancelled')),
  last_moment TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX delegations_thread ON delegations (tenant_id, thread_id);
CREATE INDEX delegations_task ON delegations (tenant_id, task_id);
CREATE INDEX delegations_from ON delegations (tenant_id, from_thread, status);
