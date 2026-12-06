-- How the platform spends the plans on the owner's machines (ADR 0059, Z2): the share of each week it leaves for the
-- owner's own use, and the hours of the day in which it starts runs nobody watches (in the owner's time zone). One row per
-- tenant; without one the defaults apply (30 %, from 6 o'clock for 18 hours). The owner's conversations are never held back.
CREATE TABLE plan_policy (
  tenant_id TEXT PRIMARY KEY,
  reserve_percent INTEGER NOT NULL CHECK (reserve_percent BETWEEN 0 AND 90),
  window_start_hour INTEGER NOT NULL CHECK (window_start_hour BETWEEN 0 AND 23),
  window_hours INTEGER NOT NULL CHECK (window_hours BETWEEN 1 AND 24),
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
