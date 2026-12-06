-- The regression collection (audit of 02.12.2026, step 1): tasks taken from real work that can be run again and again,
-- each from the same commit, so a change of model, prompt or skill shows as a number.
--
-- A case names the project it runs in and the commit its work starts from. A round runs every active case once as an
-- ordinary ticket; such a ticket starts its branch at `base_sha` instead of the head of the target branch and is never
-- merged (`eval_round_id` marks it). What became of each case is read from the workflow's own tables.
ALTER TABLE tasks ADD COLUMN base_sha TEXT;
ALTER TABLE tasks ADD COLUMN eval_round_id TEXT;

CREATE TABLE eval_cases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  acceptance TEXT NOT NULL DEFAULT '',
  base_sha TEXT NOT NULL,
  source_task_id TEXT,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX eval_cases_project ON eval_cases (tenant_id, project_id, created_at);

CREATE TABLE eval_rounds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'closed')),
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  closed_at INTEGER
);

CREATE TABLE eval_round_cases (
  tenant_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, round_id, case_id)
);
