-- ADR 0062, N5: the rules that move tickets from Git (trace/rules.ts). trace_policy is the project's choice (JSON:
-- closeOn merge-green | merge | off, startOn branch | off, requireRef warn | off | required); NULL means the defaults.
ALTER TABLE projects ADD COLUMN trace_policy TEXT;

-- Each rule acts at most once per ticket and Git object (ref: a commit SHA, a pull request number or a branch), so a
-- webhook delivered twice changes nothing twice. A closing rule waits as pending until the CI of ci_sha is green;
-- failed is red CI, which a later green run can still turn into applied. skipped: the rule matched but the ticket
-- was in no status it may leave (the owner had moved it, or it was blocked).
CREATE TABLE IF NOT EXISTS trace_rules (
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  rule TEXT NOT NULL CHECK (rule IN ('R1', 'R2', 'R3', 'R4', 'R5', 'R7')),
  ref TEXT NOT NULL,
  ci_sha TEXT,
  state TEXT NOT NULL CHECK (state IN ('applied', 'pending', 'failed', 'skipped')),
  actor TEXT,
  note TEXT,
  evidence TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  decided_at INTEGER,
  PRIMARY KEY (tenant_id, task_id, rule, ref)
);
CREATE INDEX IF NOT EXISTS trace_rules_ci ON trace_rules (tenant_id, project_id, ci_sha, state);
