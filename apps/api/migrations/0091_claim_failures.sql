-- How often QA found a claim not met (hardening plan, H5c): the rework a claim cost, kept when the next round passes it.
ALTER TABLE task_claims ADD COLUMN failures INTEGER NOT NULL DEFAULT 0;
