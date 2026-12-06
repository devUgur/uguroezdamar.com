ALTER TABLE tasks ADD COLUMN task_type TEXT NOT NULL DEFAULT 'implementation';
ALTER TABLE tasks ADD COLUMN complexity TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE tasks ADD COLUMN risk TEXT NOT NULL DEFAULT 'low';
ALTER TABLE tasks ADD COLUMN uncertainty TEXT NOT NULL DEFAULT 'low';
ALTER TABLE tasks ADD COLUMN required_skills TEXT NOT NULL DEFAULT '[]';
ALTER TABLE tasks ADD COLUMN capabilities TEXT NOT NULL DEFAULT '[]';
ALTER TABLE tasks ADD COLUMN context_scope TEXT NOT NULL DEFAULT '[]';
ALTER TABLE tasks ADD COLUMN model_tier TEXT NOT NULL DEFAULT 'T2';
ALTER TABLE tasks ADD COLUMN reasoning TEXT NOT NULL DEFAULT 'medium';
ALTER TABLE tasks ADD COLUMN execution_mode TEXT NOT NULL DEFAULT 'cloud';
ALTER TABLE tasks ADD COLUMN review_level TEXT NOT NULL DEFAULT 'standard';
ALTER TABLE tasks ADD COLUMN max_input_tokens INTEGER;
ALTER TABLE tasks ADD COLUMN max_output_tokens INTEGER;
ALTER TABLE tasks ADD COLUMN max_cost_usd REAL;
ALTER TABLE tasks ADD COLUMN planned_confidence REAL NOT NULL DEFAULT 0.5;
ALTER TABLE tasks ADD COLUMN classification_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tasks ADD COLUMN manual_override INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN effective_alias TEXT NOT NULL DEFAULT 'coder';
ALTER TABLE tasks ADD COLUMN escalated INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN escalated_at INTEGER;

CREATE TABLE IF NOT EXISTS task_outcomes (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  task_id TEXT PRIMARY KEY REFERENCES tasks(id),
  planned_tier TEXT NOT NULL,
  effective_alias TEXT,
  quality_result TEXT NOT NULL,
  test_result TEXT,
  attempts INTEGER NOT NULL DEFAULT 1,
  rework_count INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  escalated INTEGER NOT NULL DEFAULT 0,
  recorded_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_tasks_intelligence ON tasks(tenant_id, model_tier, complexity, risk);
CREATE INDEX IF NOT EXISTS idx_task_outcomes_tenant ON task_outcomes(tenant_id, recorded_at DESC);

ALTER TABLE model_calls ADD COLUMN planned_tier TEXT;
ALTER TABLE model_calls ADD COLUMN effective_alias TEXT;
ALTER TABLE model_calls ADD COLUMN escalated INTEGER NOT NULL DEFAULT 0;

