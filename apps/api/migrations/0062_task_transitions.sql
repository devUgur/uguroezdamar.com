-- ADR 0062, N2: every change of a ticket's status in one place, with who or what caused it. work/transition.ts writes
-- a row here in the same batch as the change itself, also when one statement moves many tickets (a sprint starting).
-- source: owner (by hand on the board), workflow (the platform's own flows and the owner's actions that start them),
-- git (commits, pull requests and CI, from step N5 on). evidence is what the change rests on, e.g. a pull request.
CREATE TABLE IF NOT EXISTS task_transitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('owner', 'workflow', 'git')),
  actor TEXT,
  reason TEXT,
  evidence TEXT,
  at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS task_transitions_task ON task_transitions (tenant_id, task_id, id);
