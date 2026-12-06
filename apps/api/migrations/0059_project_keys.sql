-- ADR 0062, N1: every project gets a short key (UGR) and every ticket a number of its own within the project, so a
-- ticket reads as UGR-42. The key is set by the API (trace/keys.ts) from the project's name and may be changed by the
-- owner; an old key stays an alias, so references in old commits still resolve. Numbers come from a counter on the
-- project, are never handed out twice and are kept when a ticket is deleted.
ALTER TABLE projects ADD COLUMN key TEXT;
ALTER TABLE projects ADD COLUMN next_number INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX IF NOT EXISTS projects_tenant_key ON projects (tenant_id, key);

CREATE TABLE IF NOT EXISTS project_key_aliases (
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, key)
);

ALTER TABLE tasks ADD COLUMN number INTEGER;
-- Existing tickets are numbered per project in the order they were created.
UPDATE tasks SET number = (
  SELECT COUNT(*) FROM tasks x
   WHERE x.tenant_id = tasks.tenant_id AND x.project_id = tasks.project_id
     AND (x.created_at < tasks.created_at OR (x.created_at = tasks.created_at AND x.id <= tasks.id))
) WHERE project_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tasks_project_number ON tasks (tenant_id, project_id, number);
UPDATE projects SET next_number = COALESCE((SELECT MAX(number) FROM tasks WHERE tasks.tenant_id = projects.tenant_id AND tasks.project_id = projects.id), 0) + 1;
