-- Which coding CLI did a run on a machine, and behind which account (ADR 0056). `account` is the owner's own name for
-- the sign-in on that machine, never a credential; `account_mode` says whether it is a plan ('subscription', no cost per
-- token) or an API key ('api', billed per token). All three are NULL for runs in the cloud and for runs from before.
ALTER TABLE runs ADD COLUMN coder TEXT;
ALTER TABLE runs ADD COLUMN account TEXT;
ALTER TABLE runs ADD COLUMN account_mode TEXT;
CREATE INDEX idx_runs_account ON runs(tenant_id, account, started_at DESC);
