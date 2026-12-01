-- Scores of workflow steps (ADR 0056, E1). When a step ends, rule-based scorers rate it from what the platform
-- recorded, without a model call: did the handoff exist, did an implementation leave a pull request, a commit and a
-- green verification, was the QA verdict structured, how many attempts did the step take. One row per step and scorer;
-- `score` runs from 0 to 1, `reason` says what was missing.
CREATE TABLE step_scores (
  tenant_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  step TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  scorer TEXT NOT NULL,
  score REAL NOT NULL,
  reason TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, step_id, scorer)
);
CREATE INDEX idx_step_scores_run ON step_scores (tenant_id, run_id);
CREATE INDEX idx_step_scores_agent ON step_scores (tenant_id, agent_id, scorer, created_at);
