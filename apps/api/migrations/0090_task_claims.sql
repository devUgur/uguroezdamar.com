-- The validation contract of a ticket (hardening plan, H5a): a finite list of statements that can be proven, written
-- by the planner before the work begins. QA answers each one with its proof (H5b); until then every claim is open.
CREATE TABLE IF NOT EXISTS task_claims (
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  -- A1, A2, …: how the developer, QA and a rework name the claim.
  key TEXT NOT NULL,
  -- "WENN …": the situation. "DANN …": what holds in it.
  given TEXT NOT NULL,
  expect TEXT NOT NULL,
  -- The kind of proof asked for, and what exactly: the name of a test, a command, an address, a place in the code.
  evidence TEXT NOT NULL CHECK (evidence IN ('test', 'command', 'response', 'code')),
  evidence_with TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'passed', 'failed', 'unverifiable')),
  -- What QA found (H5b): the proof in its words, and when.
  proof TEXT,
  checked_at INTEGER,
  position INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, task_id, key)
);
