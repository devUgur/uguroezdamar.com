-- The quota of a plan (ADR 0059, Z1): what the platform's runs used of each account's five-hour window and week, and what
-- it learned from each time the plan said "limit". An account is a CLI and the owner's name for its sign-in (ADR 0057);
-- machines signed in under the same name share it. Units are the API list price of what was used, in dollars: one scale
-- across models, in which Opus weighs more than Sonnet and cached input little.

-- Use per account and hour (epoch hour), for the rolling week. At most 168 rows per account are read.
CREATE TABLE coder_usage_hourly (
  tenant_id TEXT NOT NULL,
  coder TEXT NOT NULL,
  account TEXT NOT NULL,
  hour INTEGER NOT NULL,
  units REAL NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, coder, account, hour)
);

-- One row per account. Times in epoch milliseconds.
-- session_start/session_units: the current five-hour window as the platform saw it begin with its own first run.
-- session_ceiling/week_ceiling: the units at which the plan said "limit", averaged over the hits; null until the first.
-- session_resets_at/week_resets_at: known reset times, from the CLI's own words; a week's repeats every seven days.
-- paused_until: no new run on this account before then.
CREATE TABLE coder_quota (
  tenant_id TEXT NOT NULL,
  coder TEXT NOT NULL,
  account TEXT NOT NULL,
  session_start INTEGER,
  session_units REAL NOT NULL DEFAULT 0,
  session_ceiling REAL,
  session_resets_at INTEGER,
  week_ceiling REAL,
  week_resets_at INTEGER,
  hits INTEGER NOT NULL DEFAULT 0,
  last_hit_at INTEGER,
  last_hit_window TEXT CHECK (last_hit_window IN ('session', 'week')),
  paused_until INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, coder, account)
);
