-- ADR 0061, R1: what the plan itself reports with each model turn (`rate_limit_event` of the CLI). A measured share of
-- a window takes the place of the estimate while that window is open. `limit_*` holds the latest event of any window,
-- also one that names none.
ALTER TABLE coder_quota ADD COLUMN session_measured REAL;
ALTER TABLE coder_quota ADD COLUMN session_measured_at INTEGER;
ALTER TABLE coder_quota ADD COLUMN week_measured REAL;
ALTER TABLE coder_quota ADD COLUMN week_measured_at INTEGER;
ALTER TABLE coder_quota ADD COLUMN limit_status TEXT CHECK (limit_status IN ('allowed', 'warning', 'rejected'));
ALTER TABLE coder_quota ADD COLUMN limit_percent REAL;
ALTER TABLE coder_quota ADD COLUMN limit_resets_at INTEGER;
ALTER TABLE coder_quota ADD COLUMN limit_at INTEGER;
