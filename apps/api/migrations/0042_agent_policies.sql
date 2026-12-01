-- Limits of one employee (ADR 0054): the highest autonomy level an agent works with, for every project or for one.
-- A project's level is the frame; a row here can only narrow it for this agent. No row: the project's level applies.
-- '' stands for "every project", because a primary key cannot hold NULL on every database.
CREATE TABLE agent_policies (
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  project_id TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL CHECK (level IN ('manual', 'balanced', 'high', 'max')),
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, agent_id, project_id)
);
