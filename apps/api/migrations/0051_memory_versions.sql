-- Every version of an employee's working memory (audit of 02.12.2026, step 4). The memory is one document per employee
-- and project that goes into every run there; until now a new version replaced the old one without a trace. Now the
-- owner can read what an agent wrote down, correct it and go back to an earlier version. `written_by` is the agent's
-- id for its own notes, or the owner's sign-in for a correction.
CREATE TABLE working_memory_versions (
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  content TEXT NOT NULL,
  written_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, agent_id, project_id, version)
);
