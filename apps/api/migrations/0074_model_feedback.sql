-- What became of a model's work (ADR 0066, Nachtrag): the QA's verdict on an implementation, shared among the models
-- that wrote it. One row per implementation step and model, so a step is never counted twice.

CREATE TABLE model_feedback (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  step_id TEXT NOT NULL,
  -- '' marks a step that was decided but had no cloud model call (a machine's CLI): looked at, nothing to credit.
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,
  -- accepted | rework | owner | failed
  outcome TEXT NOT NULL,
  -- Share of the step's output tokens this model wrote, 0 to 1.
  share REAL NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, step_id, provider_id, model)
);
CREATE INDEX idx_model_feedback_model ON model_feedback(tenant_id, provider_id, model);

-- The verdicts as decaying counts beside the reliability (half-life 14 days); judged_at is when the last one came.
ALTER TABLE model_stats ADD COLUMN good REAL NOT NULL DEFAULT 0;
ALTER TABLE model_stats ADD COLUMN bad REAL NOT NULL DEFAULT 0;
ALTER TABLE model_stats ADD COLUMN judged_at INTEGER;
