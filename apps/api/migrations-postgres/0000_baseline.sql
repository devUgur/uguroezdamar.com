-- Generated from apps/api/migrations (SQLite end state) by apps/api/src/node/pg-schema.ts; do not edit.
-- Regenerate: pnpm --filter @ugur/node-host pg:schema (ADR 0045, R2).

CREATE TABLE departments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  sort_order BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE role_profiles (
  id TEXT PRIMARY KEY,
  department_id TEXT NOT NULL REFERENCES departments(id),
  name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  responsibilities TEXT NOT NULL DEFAULT '[]',
  capabilities TEXT NOT NULL DEFAULT '[]',
  version BIGINT NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, last_mutation_id TEXT);

CREATE TABLE agent_definitions (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL REFERENCES role_profiles(id),
  runtime_key TEXT NOT NULL UNIQUE,
  version BIGINT NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE agent_policies (
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  project_id TEXT NOT NULL DEFAULT '',
  level TEXT NOT NULL CHECK (level IN ('manual', 'balanced', 'high', 'max')),
  version BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, agent_id, project_id)
);

CREATE TABLE tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  plan TEXT NOT NULL DEFAULT 'owner',
  
  limits TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE agent_settings (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  agent_id TEXT NOT NULL,
  model_provider TEXT,
  model TEXT,
  
  reasoning_effort TEXT,
  max_steps BIGINT,
  daily_budget_usd DOUBLE PRECISION,
  version BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, agent_id)
);

CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  model_alias TEXT NOT NULL,
  tools TEXT NOT NULL DEFAULT '[]',
  daily_budget_usd DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  desk_x BIGINT,
  desk_y BIGINT,
  avatar TEXT,
  active BIGINT NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, definition_id TEXT REFERENCES agent_definitions(id), version BIGINT NOT NULL DEFAULT 1, last_mutation_id TEXT);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  repo TEXT,
  domain TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  daily_budget_usd DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, visibility TEXT NOT NULL DEFAULT 'private', default_branch TEXT NOT NULL DEFAULT 'main', write_mode TEXT NOT NULL DEFAULT 'pr-only', tenant_id TEXT NOT NULL DEFAULT 'owner', model_policy TEXT, coder TEXT, placement TEXT, profile TEXT, stage TEXT, versioning TEXT, goal_sha TEXT, goal_commit TEXT, goal_pr_url TEXT, goal_at BIGINT, goal_changed_at BIGINT, key TEXT, next_number BIGINT NOT NULL DEFAULT 1, trace_policy TEXT, summary TEXT, rank BIGINT);

CREATE TABLE sprints (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  goal TEXT,
  status TEXT NOT NULL DEFAULT 'planned',
  starts_at BIGINT,
  ends_at BIGINT,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, report TEXT);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id),
  agent_id TEXT REFERENCES agents(id),
  parent_id TEXT REFERENCES tasks(id),
  title TEXT NOT NULL,
  input TEXT,
  output TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, description TEXT, acceptance_criteria TEXT, priority TEXT NOT NULL DEFAULT 'normal', story_points DOUBLE PRECISION, created_by TEXT, completion_note TEXT, completed_by TEXT, completed_at BIGINT, tenant_id TEXT NOT NULL DEFAULT 'owner', sprint_id TEXT REFERENCES sprints(id), github_issue_number BIGINT, github_issue_url TEXT, github_issue_state TEXT, github_issue_updated_at BIGINT, kind TEXT NOT NULL DEFAULT 'task' CHECK (kind IN ('initiative', 'epic', 'story', 'task')), role TEXT, task_type TEXT NOT NULL DEFAULT 'implementation', complexity TEXT NOT NULL DEFAULT 'standard', risk TEXT NOT NULL DEFAULT 'low', uncertainty TEXT NOT NULL DEFAULT 'low', required_skills TEXT NOT NULL DEFAULT '[]', capabilities TEXT NOT NULL DEFAULT '[]', context_scope TEXT NOT NULL DEFAULT '[]', model_tier TEXT NOT NULL DEFAULT 'T2', reasoning TEXT NOT NULL DEFAULT 'medium', execution_mode TEXT NOT NULL DEFAULT 'cloud', review_level TEXT NOT NULL DEFAULT 'standard', max_input_tokens BIGINT, max_output_tokens BIGINT, max_cost_usd DOUBLE PRECISION, planned_confidence DOUBLE PRECISION NOT NULL DEFAULT 0.5, classification_version BIGINT NOT NULL DEFAULT 1, manual_override BIGINT NOT NULL DEFAULT 0, effective_alias TEXT NOT NULL DEFAULT 'coder', escalated BIGINT NOT NULL DEFAULT 0, escalated_at BIGINT, seat_id TEXT, areas TEXT, base_sha TEXT, eval_round_id TEXT, number BIGINT, design BIGINT, design_pr TEXT, serves TEXT, milestone BIGINT, criterion TEXT, owner_order BIGINT, order_id BIGINT,
  rowid BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE TABLE approvals (
  id TEXT PRIMARY KEY,
  task_id TEXT REFERENCES tasks(id),
  agent_id TEXT REFERENCES agents(id),
  action TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at BIGINT,
  decided_at BIGINT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, summary TEXT, risk TEXT, warnings TEXT, thread_id TEXT, tenant_id TEXT NOT NULL DEFAULT 'owner', args_hash TEXT);

CREATE TABLE autopilot_log (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  
  
  move TEXT NOT NULL,
  target_id TEXT,
  
  outcome TEXT NOT NULL,
  detail TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE coder_quota (
  tenant_id TEXT NOT NULL,
  coder TEXT NOT NULL,
  account TEXT NOT NULL,
  session_start BIGINT,
  session_units DOUBLE PRECISION NOT NULL DEFAULT 0,
  session_ceiling DOUBLE PRECISION,
  session_resets_at BIGINT,
  week_ceiling DOUBLE PRECISION,
  week_resets_at BIGINT,
  hits BIGINT NOT NULL DEFAULT 0,
  last_hit_at BIGINT,
  last_hit_window TEXT CHECK (last_hit_window IN ('session', 'week')),
  paused_until BIGINT,
  updated_at BIGINT NOT NULL, session_measured DOUBLE PRECISION, session_measured_at BIGINT, week_measured DOUBLE PRECISION, week_measured_at BIGINT, limit_status TEXT CHECK (limit_status IN ('allowed', 'warning', 'rejected')), limit_percent DOUBLE PRECISION, limit_resets_at BIGINT, limit_at BIGINT,
  PRIMARY KEY (tenant_id, coder, account)
);

CREATE TABLE coder_usage_hourly (
  tenant_id TEXT NOT NULL,
  coder TEXT NOT NULL,
  account TEXT NOT NULL,
  hour BIGINT NOT NULL,
  units DOUBLE PRECISION NOT NULL DEFAULT 0,
  tokens BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, coder, account, hour)
);

CREATE TABLE delegations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'owner',
  project_id TEXT,
  from_thread TEXT NOT NULL,
  from_agent TEXT NOT NULL,
  to_agent TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('conversation', 'planning', 'delivery', 'quick', 'review')),
  brief TEXT NOT NULL,
  thread_id TEXT,
  task_id TEXT,
  workflow_run_id TEXT,
  depth BIGINT NOT NULL DEFAULT 1,
  chain TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'waiting', 'answered', 'done', 'cancelled')),
  last_moment TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE deployment_incidents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  app TEXT NOT NULL,
  slot TEXT NOT NULL,
  deployment_id BIGINT NOT NULL,
  sha TEXT,
  log_url TEXT,
  task_id TEXT,
  opened_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  closed_at BIGINT
);

CREATE TABLE deployments (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  id BIGINT NOT NULL,
  environment TEXT NOT NULL,
  app TEXT,
  slot TEXT,
  stage TEXT,
  sha TEXT NOT NULL,
  ref TEXT,
  
  
  pull_number BIGINT,
  integration_head BIGINT NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('queued', 'pending', 'in_progress', 'success', 'failure', 'error', 'inactive')),
  url TEXT,
  log_url TEXT,
  creator_login TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  
  linked_at BIGINT,
  PRIMARY KEY (tenant_id, project_id, id)
);

CREATE TABLE environments (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  app TEXT NOT NULL,
  slot TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('production', 'dev', 'preview')),
  
  environment TEXT NOT NULL,
  
  url TEXT,
  ref TEXT,
  pull_number BIGINT,
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'failed', 'inactive')),
  deployment_id BIGINT,
  sha TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, app, slot)
);

CREATE TABLE eval_cases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  acceptance TEXT NOT NULL DEFAULT '',
  base_sha TEXT NOT NULL,
  source_task_id TEXT,
  note TEXT,
  active BIGINT NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE eval_round_cases (
  tenant_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  position BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, round_id, case_id)
);

CREATE TABLE eval_rounds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'closed')),
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  closed_at BIGINT
, without_skills TEXT, skill_stamps TEXT);

CREATE TABLE events (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  ts BIGINT NOT NULL DEFAULT (EXTRACT(EPOCH FROM clock_timestamp()) * 1000),
  agent_id TEXT,
  task_id TEXT,
  project_id TEXT,
  type TEXT NOT NULL,
  data TEXT,
  tokens_in BIGINT DEFAULT 0,
  tokens_out BIGINT DEFAULT 0,
  cost_usd DOUBLE PRECISION DEFAULT 0
, thread_id TEXT, tenant_id TEXT NOT NULL DEFAULT 'owner', run_id TEXT);

CREATE TABLE node_enrollments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  project_id TEXT,
  code_hash TEXT NOT NULL UNIQUE,
  expires_at BIGINT NOT NULL,
  consumed_at BIGINT,
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE execution_nodes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  enrollment_id TEXT NOT NULL UNIQUE REFERENCES node_enrollments(id),
  name TEXT NOT NULL,
  project_id TEXT,
  public_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'paired' CHECK (status IN ('paired', 'online', 'offline', 'revoked')),
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  last_seen_at BIGINT,
  active_session_id TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  revoked_at BIGINT
);

CREATE TABLE factory_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('provision', 'teardown')),
  project_id TEXT,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'running', 'waiting', 'done', 'failed', 'cancelled')),
  step TEXT,
  spec TEXT NOT NULL,
  plan TEXT NOT NULL,
  plan_hash TEXT NOT NULL,
  note TEXT,
  created_by TEXT,
  approved_by TEXT,
  approved_at BIGINT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE flow_starts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  flow TEXT NOT NULL,
  cause TEXT NOT NULL,
  
  task_id TEXT,
  
  report TEXT,
  tickets TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE flow_switches (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  flow TEXT NOT NULL,
  enabled BIGINT NOT NULL,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, flow)
);

CREATE TABLE git_commits (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  sha TEXT NOT NULL,
  
  parents TEXT,
  author_name TEXT,
  author_login TEXT,
  author_hash TEXT,
  committer_login TEXT,
  authored_at BIGINT,
  committed_at BIGINT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT,
  
  co_authors TEXT,
  
  ci_state TEXT,
  ci_url TEXT,
  run_id TEXT,
  seen_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, sha)
);

CREATE TABLE git_refs (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('branch', 'tag')),
  name TEXT NOT NULL,
  sha TEXT NOT NULL,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, kind, name)
);

CREATE TABLE git_sync_state (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  cursor BIGINT NOT NULL DEFAULT 1,
  done BIGINT NOT NULL DEFAULT 0,
  commits BIGINT NOT NULL DEFAULT 0,
  error TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, ref)
);

CREATE TABLE github_app (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY CHECK (id = 1),
  app_id BIGINT NOT NULL,
  slug TEXT NOT NULL,
  owner_login TEXT NOT NULL,
  client_id TEXT NOT NULL,
  
  private_key TEXT NOT NULL,
  private_key_iv TEXT NOT NULL,
  webhook_secret TEXT NOT NULL,
  webhook_secret_iv TEXT NOT NULL,
  client_secret TEXT NOT NULL,
  client_secret_iv TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE github_inbox (
  delivery_id TEXT PRIMARY KEY,
  event TEXT NOT NULL,
  action TEXT,
  installation_id BIGINT,
  repo TEXT,
  payload TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'received' CHECK (state IN ('received', 'processing', 'processed', 'ignored', 'failed', 'dead')),
  attempts BIGINT NOT NULL DEFAULT 0,
  last_error TEXT,
  result TEXT,
  received_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  started_at BIGINT,
  next_attempt_at BIGINT,
  finished_at BIGINT
);

CREATE TABLE github_user_tokens (
  tenant_id TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  access_token TEXT NOT NULL,
  access_token_iv TEXT NOT NULL,
  refresh_token TEXT,
  refresh_token_iv TEXT,
  expires_at BIGINT,
  refresh_expires_at BIGINT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE graph_edges (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  from_id TEXT NOT NULL,
  type TEXT NOT NULL,
  to_id TEXT NOT NULL,
  
  to_label TEXT,
  origin TEXT NOT NULL,
  evidence TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, from_id, type, to_id)
);

CREATE TABLE knowledge_chunks (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  source TEXT NOT NULL,
  heading TEXT,
  text TEXT NOT NULL,
  
  embedded BIGINT NOT NULL DEFAULT 0
, context TEXT);

CREATE TABLE knowledge_fts (
  chunk_id TEXT,
  tenant_id TEXT,
  project_id TEXT,
  heading TEXT,
  text TEXT
);
CREATE INDEX knowledge_fts_search ON knowledge_fts USING GIN (to_tsvector('simple', coalesce(heading, '') || ' ' || coalesce(text, '')));

CREATE TABLE knowledge_sources (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  
  source TEXT NOT NULL,
  version TEXT NOT NULL,
  chunks BIGINT NOT NULL DEFAULT 0,
  indexed_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, source)
);

CREATE TABLE live_presence (
  hub TEXT PRIMARY KEY,
  sockets BIGINT NOT NULL DEFAULT 0,
  office BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  last_used_at BIGINT,
  revoked_at BIGINT
);

CREATE TABLE memories (
  id TEXT PRIMARY KEY,
  agent_id TEXT,
  project_id TEXT,
  content TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, tenant_id TEXT NOT NULL DEFAULT 'owner');

CREATE TABLE model_calls (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  run_id TEXT,
  agent_id TEXT,
  project_id TEXT,
  thread_id TEXT,
  task_id TEXT,
  step BIGINT,
  
  alias TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  
  status TEXT NOT NULL,
  tokens_in BIGINT NOT NULL DEFAULT 0,
  tokens_out BIGINT NOT NULL DEFAULT 0,
  cache_read_tokens BIGINT NOT NULL DEFAULT 0,
  cache_write_tokens BIGINT NOT NULL DEFAULT 0,
  
  input_usd_per_m DOUBLE PRECISION NOT NULL DEFAULT 0,
  output_usd_per_m DOUBLE PRECISION NOT NULL DEFAULT 0,
  price_source TEXT NOT NULL DEFAULT 'catalog',
  cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  latency_ms BIGINT,
  first_token_ms BIGINT,
  
  key_source TEXT,
  strict_policy BIGINT NOT NULL DEFAULT 0,
  attempts TEXT,
  error TEXT,
  ts BIGINT NOT NULL
, planned_tier TEXT, effective_alias TEXT, escalated BIGINT NOT NULL DEFAULT 0, cache_read_usd_per_m DOUBLE PRECISION, cache_write_usd_per_m DOUBLE PRECISION, price_tier TEXT, uncached_usd DOUBLE PRECISION NOT NULL DEFAULT 0);

CREATE TABLE model_feedback (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  step_id TEXT NOT NULL,
  
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,
  
  outcome TEXT NOT NULL,
  
  share DOUBLE PRECISION NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, step_id, provider_id, model)
);

CREATE TABLE model_stats (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,
  ok DOUBLE PRECISION NOT NULL DEFAULT 0,
  failed DOUBLE PRECISION NOT NULL DEFAULT 0,
  bad_output DOUBLE PRECISION NOT NULL DEFAULT 0,
  
  latency_ms BIGINT,
  first_token_ms BIGINT,
  
  streak BIGINT NOT NULL DEFAULT 0,
  
  cooldown_until BIGINT,
  last_status BIGINT,
  last_error TEXT,
  
  context_limit BIGINT,
  no_tools BIGINT NOT NULL DEFAULT 0,
  calls BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL, good DOUBLE PRECISION NOT NULL DEFAULT 0, bad DOUBLE PRECISION NOT NULL DEFAULT 0, judged_at BIGINT,
  PRIMARY KEY (tenant_id, provider_id, model)
);

CREATE TABLE node_enrollment_attempts (
  ip_hash TEXT PRIMARY KEY,
  window_start BIGINT NOT NULL,
  attempts BIGINT NOT NULL
);

CREATE TABLE node_link_requests (
  id TEXT PRIMARY KEY,
  device_code_hash TEXT NOT NULL UNIQUE,
  user_code TEXT NOT NULL UNIQUE,
  node_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  claimed_name TEXT NOT NULL,
  claimed_platform TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'collected')),
  tenant_id TEXT,
  decided_by TEXT,
  decided_at BIGINT,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE organization_audit (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  scope TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_state TEXT,
  after_state TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM clock_timestamp()) * 1000 AS BIGINT))
);

CREATE TABLE owner_mandates (
  tenant_id TEXT PRIMARY KEY,
  enabled BIGINT NOT NULL DEFAULT 0,
  classes TEXT NOT NULL DEFAULT '[]',
  version BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, inherit BIGINT NOT NULL DEFAULT 1, verify BIGINT NOT NULL DEFAULT 1);

CREATE TABLE owner_questions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  initiative_id TEXT NOT NULL REFERENCES tasks(id),
  question TEXT NOT NULL,
  why TEXT,
  proposal TEXT,
  answer TEXT,
  asked_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  answered_at BIGINT
, kind TEXT NOT NULL DEFAULT 'text', options TEXT);

CREATE TABLE plan_policy (
  tenant_id TEXT PRIMARY KEY,
  reserve_percent BIGINT NOT NULL CHECK (reserve_percent BETWEEN 0 AND 90),
  window_start_hour BIGINT NOT NULL CHECK (window_start_hour BETWEEN 0 AND 23),
  window_hours BIGINT NOT NULL CHECK (window_hours BETWEEN 1 AND 24),
  version BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE planning_artifacts (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  initiative_id TEXT NOT NULL REFERENCES tasks(id),
  kind TEXT NOT NULL,
  version BIGINT NOT NULL,
  content TEXT NOT NULL,
  agent_id TEXT,
  thread_id TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE policy_decisions (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  run_id TEXT,
  thread_id TEXT,
  agent_id TEXT,
  project_id TEXT,
  tool TEXT NOT NULL,
  action_class TEXT NOT NULL,
  level TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('allow', 'approve', 'deny')),
  reason TEXT NOT NULL,
  detail TEXT,
  policy_version TEXT NOT NULL,
  approval_id TEXT,
  ts BIGINT NOT NULL
);

CREATE TABLE portfolio_audit (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  portfolio_project_id TEXT NOT NULL,
  repository_project_id TEXT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE portfolio_projects (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  summary TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  priority TEXT NOT NULL DEFAULT 'P2' CHECK (priority IN ('P0', 'P1', 'P2', 'P3')),
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, version BIGINT NOT NULL DEFAULT 1);

CREATE TABLE portfolio_project_repositories (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  portfolio_project_id TEXT NOT NULL REFERENCES portfolio_projects(id),
  repository_project_id TEXT NOT NULL REFERENCES projects(id),
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, portfolio_project_id, repository_project_id)
);

CREATE TABLE previews (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  alias TEXT NOT NULL,
  ref TEXT NOT NULL,
  url TEXT NOT NULL,
  version_id TEXT,
  status TEXT NOT NULL,
  commit_sha TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, alias)
);

CREATE TABLE project_apps (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  app TEXT NOT NULL,
  path TEXT,
  kind TEXT,
  target TEXT,
  
  production_url TEXT,
  dev_url TEXT,
  account TEXT,
  
  vercel_project TEXT,
  preview BIGINT NOT NULL DEFAULT 0,
  health TEXT,
  source TEXT NOT NULL CHECK (source IN ('manifest', 'observed')),
  position BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, app)
);

CREATE TABLE project_autopilot (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL,
  enabled BIGINT NOT NULL DEFAULT 0,
  
  grace_minutes BIGINT NOT NULL DEFAULT 30,
  
  initiatives_per_day BIGINT NOT NULL DEFAULT 2,
  
  paused_at BIGINT,
  paused_reason TEXT,
  
  lease_until BIGINT,
  
  last_note TEXT,
  last_tick_at BIGINT,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)), last_reason TEXT,
  PRIMARY KEY (tenant_id, project_id)
);

CREATE TABLE project_bindings (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  set_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, capability)
);

CREATE TABLE project_key_aliases (
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id),
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE project_manifests (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('present', 'absent', 'invalid')),
  ref TEXT NOT NULL,
  head_sha TEXT,
  error TEXT,
  read_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)), project_key TEXT, environment TEXT,
  PRIMARY KEY (tenant_id, project_id)
);

CREATE TABLE project_policies (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('manual', 'balanced', 'high', 'max')),
  version BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id)
);

CREATE TABLE project_repositories (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  repo TEXT NOT NULL,
  role TEXT CHECK (role IN ('web', 'api', 'mobile', 'infra', 'docs', 'library', 'other')),
  is_primary BIGINT NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  default_branch TEXT NOT NULL DEFAULT 'main',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE project_resources (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  project_id TEXT,
  kind TEXT NOT NULL,
  provider TEXT NOT NULL,
  name TEXT NOT NULL,
  external_id TEXT,
  url TEXT,
  state TEXT NOT NULL DEFAULT 'planned' CHECK (state IN ('planned', 'created', 'removed', 'archived', 'kept', 'failed')),
  note TEXT,
  position BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  removed_at BIGINT
);

CREATE TABLE variable_groups (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  name TEXT NOT NULL,
  note TEXT,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE project_variable_groups (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  group_id TEXT NOT NULL REFERENCES variable_groups(id),
  position BIGINT NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, group_id)
);

CREATE TABLE provider_credentials (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  provider_id TEXT NOT NULL,
  
  label TEXT,
  base_url TEXT,
  trains_on_data BIGINT,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_hint TEXT NOT NULL,
  
  models TEXT,
  verified_at BIGINT,
  last_error TEXT,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)), free_tier BIGINT, model_facts TEXT,
  PRIMARY KEY (tenant_id, provider_id)
);

CREATE TABLE pull_requests (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  number BIGINT NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
  draft BIGINT NOT NULL DEFAULT 0,
  head_ref TEXT,
  head_sha TEXT,
  base_ref TEXT,
  merge_commit_sha TEXT,
  author_login TEXT,
  url TEXT,
  created_at BIGINT,
  updated_at BIGINT,
  merged_at BIGINT,
  closed_at BIGINT,
  PRIMARY KEY (tenant_id, project_id, number)
);

CREATE TABLE push_keys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  private_ciphertext TEXT NOT NULL,
  private_iv TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE push_sent (
  tenant_id TEXT NOT NULL,
  card_id TEXT NOT NULL,
  sent_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, card_id)
);

CREATE TABLE push_subscriptions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  label TEXT,
  failures BIGINT NOT NULL DEFAULT 0,
  last_ok_at BIGINT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE retrieval_cases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  question TEXT NOT NULL,
  
  expected TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'confirmed', 'rejected')),
  origin TEXT NOT NULL DEFAULT 'owner' CHECK (origin IN ('owner', 'run')),
  source_run_id TEXT,
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  decided_at BIGINT
);

CREATE TABLE retrieval_rounds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  label TEXT NOT NULL,
  cases BIGINT NOT NULL,
  recall_at_8 DOUBLE PRECISION,
  mrr DOUBLE PRECISION,
  mean_ms BIGINT,
  
  with_vectors BIGINT NOT NULL DEFAULT 0,
  
  results TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, features TEXT NOT NULL DEFAULT '{}', recall_fused DOUBLE PRECISION, mrr_fused DOUBLE PRECISION);

CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  agent_id TEXT NOT NULL,
  project_id TEXT,
  thread_id TEXT,
  task_id TEXT,
  
  kind TEXT NOT NULL,
  
  status TEXT NOT NULL DEFAULT 'running',
  started_at BIGINT NOT NULL,
  ended_at BIGINT,
  steps BIGINT NOT NULL DEFAULT 0,
  stages BIGINT NOT NULL DEFAULT 0,
  model_calls BIGINT NOT NULL DEFAULT 0,
  tool_calls BIGINT NOT NULL DEFAULT 0,
  tokens_in BIGINT NOT NULL DEFAULT 0,
  tokens_out BIGINT NOT NULL DEFAULT 0,
  cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  
  outcome TEXT
, seat_id TEXT, coder TEXT, account TEXT, account_mode TEXT, order_id BIGINT);

CREATE TABLE scheduled_jobs (
  thread_key TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  due_at BIGINT NOT NULL,
  version BIGINT NOT NULL DEFAULT 1,
  lease_owner TEXT,
  lease_until BIGINT,
  attempts BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL
);

CREATE TABLE skill_sources (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  host TEXT NOT NULL DEFAULT 'github' CHECK (host IN ('github')),
  owner TEXT NOT NULL,
  repo TEXT NOT NULL,
  
  path TEXT NOT NULL DEFAULT '',
  
  ref TEXT NOT NULL,
  
  url TEXT NOT NULL,
  
  license TEXT,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE skill_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  source_id TEXT NOT NULL REFERENCES skill_sources(id),
  commit_sha TEXT NOT NULL,
  tree_sha TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  files BIGINT NOT NULL,
  bytes BIGINT NOT NULL,
  findings TEXT NOT NULL DEFAULT '[]',
  removed TEXT NOT NULL DEFAULT '[]',
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE skill_installs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  source_id TEXT NOT NULL REFERENCES skill_sources(id),
  version_id TEXT NOT NULL REFERENCES skill_versions(id),
  agent_id TEXT,
  project_id TEXT,
  enabled BIGINT NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE skill_install_overrides (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  install_id TEXT NOT NULL REFERENCES skill_installs(id),
  step TEXT NOT NULL,
  enabled BIGINT NOT NULL,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (install_id, step)
);

CREATE TABLE step_scores (
  tenant_id TEXT NOT NULL,
  step_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  step TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  scorer TEXT NOT NULL,
  score DOUBLE PRECISION NOT NULL,
  reason TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, step_id, scorer)
);

CREATE TABLE task_claims (
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  
  key TEXT NOT NULL,
  
  given TEXT NOT NULL,
  expect TEXT NOT NULL,
  
  evidence TEXT NOT NULL CHECK (evidence IN ('test', 'command', 'response', 'code')),
  evidence_with TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'passed', 'failed', 'unverifiable')),
  
  proof TEXT,
  checked_at BIGINT,
  position BIGINT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)), failures BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, task_id, key)
);

CREATE TABLE task_dependencies (
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  depends_on TEXT NOT NULL REFERENCES tasks(id),
  PRIMARY KEY (tenant_id, task_id, depends_on)
);

CREATE TABLE task_outcomes (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  task_id TEXT PRIMARY KEY REFERENCES tasks(id),
  planned_tier TEXT NOT NULL,
  effective_alias TEXT,
  quality_result TEXT NOT NULL,
  test_result TEXT,
  attempts BIGINT NOT NULL DEFAULT 1,
  rework_count BIGINT NOT NULL DEFAULT 0,
  tokens_in BIGINT NOT NULL DEFAULT 0,
  tokens_out BIGINT NOT NULL DEFAULT 0,
  cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  escalated BIGINT NOT NULL DEFAULT 0,
  recorded_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE threads (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL REFERENCES agents(id),
  project_id TEXT REFERENCES projects(id),
  title TEXT,
  model TEXT,
  created_by TEXT,
  archived BIGINT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, task_id TEXT REFERENCES tasks(id), tenant_id TEXT NOT NULL DEFAULT 'owner', seat_id TEXT);

CREATE TABLE task_reviews (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  reviewer_agent_id TEXT NOT NULL REFERENCES agents(id),
  thread_id TEXT NOT NULL UNIQUE REFERENCES threads(id),
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
  verdict TEXT CHECK (verdict IN ('pass', 'changes_requested', 'needs_human')),
  summary TEXT,
  findings TEXT NOT NULL DEFAULT '[]',
  evidence TEXT NOT NULL DEFAULT '[]',
  raw_output TEXT,
  error TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM clock_timestamp()) * 1000 AS BIGINT)),
  completed_at BIGINT
, tenant_id TEXT NOT NULL DEFAULT 'owner');

CREATE TABLE task_transitions (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('owner', 'workflow', 'git')),
  actor TEXT,
  reason TEXT,
  evidence TEXT,
  at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE tenant_installations (
  installation_id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  account TEXT NOT NULL,
  selection TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE tenant_model_defaults (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  alias TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, alias)
);

CREATE TABLE tenant_routing (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  
  mode TEXT NOT NULL DEFAULT 'manual',
  
  priority TEXT NOT NULL DEFAULT 'balanced',
  
  paid_fallback BIGINT NOT NULL DEFAULT 0,
  max_attempts BIGINT NOT NULL DEFAULT 6,
  
  explore BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE thread_messages (
  thread_key TEXT NOT NULL,
  id BIGINT NOT NULL,
  tenant_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT,
  tool_calls TEXT,
  tool_call_id TEXT,
  raw TEXT,
  ts BIGINT NOT NULL,
  PRIMARY KEY (thread_key, id)
);

CREATE TABLE thread_values (
  thread_key TEXT NOT NULL,
  key TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (thread_key, key)
);

CREATE TABLE tool_calls (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  run_id TEXT,
  agent_id TEXT,
  project_id TEXT,
  step BIGINT,
  tool TEXT NOT NULL,
  
  args_preview TEXT,
  ok BIGINT NOT NULL,
  
  approval_id TEXT,
  duration_ms BIGINT,
  result_preview TEXT,
  ts BIGINT NOT NULL
);

CREATE TABLE tool_servers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  token_ciphertext TEXT,
  token_iv TEXT,
  agents TEXT NOT NULL DEFAULT '[]',
  mode TEXT NOT NULL DEFAULT 'ask' CHECK (mode IN ('ask', 'read')),
  strict_ok BIGINT NOT NULL DEFAULT 0,
  enabled BIGINT NOT NULL DEFAULT 1,
  era TEXT,
  tools_json TEXT NOT NULL DEFAULT '[]',
  tools_at BIGINT,
  last_error TEXT,
  created_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  UNIQUE (tenant_id, name)
);

CREATE TABLE trace_rules (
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
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  decided_at BIGINT, checked_at BIGINT,
  PRIMARY KEY (tenant_id, task_id, rule, ref)
);

CREATE TABLE usage_daily (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  
  day TEXT NOT NULL,
  agent_id TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  calls BIGINT NOT NULL DEFAULT 0,
  errors BIGINT NOT NULL DEFAULT 0,
  tokens_in BIGINT NOT NULL DEFAULT 0,
  tokens_out BIGINT NOT NULL DEFAULT 0,
  cache_read_tokens BIGINT NOT NULL DEFAULT 0,
  cache_write_tokens BIGINT NOT NULL DEFAULT 0,
  cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  uncached_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  latency_ms BIGINT NOT NULL DEFAULT 0,
  timed_calls BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, day, agent_id, project_id, provider, model)
);

CREATE TABLE variable_audit (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  owner_kind TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  
  action TEXT NOT NULL,
  
  name TEXT,
  stage TEXT,
  actor TEXT NOT NULL,
  detail TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE variable_sync_settings (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  
  auto BIGINT NOT NULL DEFAULT 0,
  
  stages TEXT NOT NULL DEFAULT '["development","preview","production"]',
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id)
);

CREATE TABLE variable_sync_state (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  app TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('development', 'preview', 'production')),
  name TEXT NOT NULL,
  marker TEXT NOT NULL,
  synced_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, project_id, app, stage, name)
);

CREATE TABLE variable_tokens (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  stage TEXT NOT NULL CHECK (stage IN ('development', 'preview', 'production')),
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  last_used_at BIGINT,
  revoked_at BIGINT,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
, purpose TEXT NOT NULL DEFAULT 'ci', names TEXT, replaces TEXT);

CREATE TABLE variable_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  variable_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  kind TEXT NOT NULL,
  is_test BIGINT NOT NULL DEFAULT 0,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_version BIGINT NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE variables (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  owner_kind TEXT NOT NULL CHECK (owner_kind IN ('project', 'group')),
  owner_id TEXT NOT NULL,
  name TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('all', 'development', 'preview', 'production')),
  
  kind TEXT NOT NULL DEFAULT 'secret' CHECK (kind IN ('secret', 'plain')),
  
  is_test BIGINT NOT NULL DEFAULT 0,
  ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  key_version BIGINT NOT NULL DEFAULT 1,
  version BIGINT NOT NULL DEFAULT 1,
  note TEXT,
  updated_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE vault_backup_recipients (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  
  public_key TEXT NOT NULL,
  
  fingerprint TEXT NOT NULL,
  set_by TEXT,
  set_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE vault_backups (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  blob_key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('schedule', 'owner')),
  variable_count BIGINT NOT NULL DEFAULT 0,
  version_count BIGINT NOT NULL DEFAULT 0,
  group_count BIGINT NOT NULL DEFAULT 0,
  bytes BIGINT NOT NULL DEFAULT 0,
  
  digest TEXT NOT NULL,
  created_by TEXT,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE work_limits (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  scope TEXT NOT NULL CHECK (scope IN ('tenant', 'project')),
  scope_id TEXT NOT NULL DEFAULT '',
  daily_usd DOUBLE PRECISION,
  ticket_usd DOUBLE PRECISION,
  max_parallel BIGINT,
  version BIGINT NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, scope, scope_id)
);

CREATE TABLE work_links (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('commit', 'branch', 'pull_request', 'deployment')),
  ref TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('ref', 'close')),
  source TEXT NOT NULL CHECK (source IN ('trailer', 'message', 'branch', 'pr_title', 'pr_body', 'agent', 'manual')),
  state TEXT NOT NULL DEFAULT 'linked' CHECK (state IN ('linked', 'pending', 'applied', 'rejected')),
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
);

CREATE TABLE workflow_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  project_id TEXT,
  kind TEXT NOT NULL DEFAULT 'delivery',
  
  
  status TEXT NOT NULL CHECK (status IN ('running', 'waiting_owner', 'awaiting_acceptance', 'done', 'cancelled')),
  step TEXT NOT NULL,
  rework BIGINT NOT NULL DEFAULT 0,
  note TEXT,
  started_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT))
,
  rowid BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE TABLE workflow_steps (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES workflow_runs(id),
  step TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  attempt BIGINT NOT NULL DEFAULT 1,
  
  status TEXT NOT NULL CHECK (status IN ('running', 'waiting_approval', 'done', 'failed', 'cancelled')),
  summary TEXT,
  started_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  finished_at BIGINT
,
  rowid BIGINT GENERATED ALWAYS AS IDENTITY
);

CREATE TABLE workflow_waits (
  tenant_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  step TEXT NOT NULL,
  note TEXT,
  attempt BIGINT NOT NULL DEFAULT 1,
  branch TEXT,
  reason TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)), cause TEXT, not_before BIGINT,
  PRIMARY KEY (tenant_id, run_id)
);

CREATE TABLE working_memory (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  agent_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  content TEXT NOT NULL,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, agent_id, project_id)
);

CREATE TABLE working_memory_versions (
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  version BIGINT NOT NULL,
  content TEXT NOT NULL,
  written_by TEXT NOT NULL,
  created_at BIGINT NOT NULL DEFAULT (CAST(EXTRACT(EPOCH FROM now()) AS BIGINT)),
  PRIMARY KEY (tenant_id, agent_id, project_id, version)
);

CREATE INDEX delegations_from ON delegations (tenant_id, from_thread, status);
CREATE INDEX delegations_task ON delegations (tenant_id, task_id);
CREATE INDEX delegations_thread ON delegations (tenant_id, thread_id);
CREATE INDEX eval_cases_project ON eval_cases (tenant_id, project_id, created_at);
CREATE INDEX git_commits_time ON git_commits (tenant_id, project_id, committed_at);
CREATE INDEX github_inbox_due ON github_inbox (state, next_attempt_at);
CREATE INDEX github_inbox_received ON github_inbox (received_at);
CREATE INDEX idx_agents_definition_active ON agents(definition_id, active);
CREATE INDEX idx_approvals_status ON approvals(status, created_at);
CREATE INDEX idx_approvals_tenant ON approvals(tenant_id, status);
CREATE INDEX idx_autopilot_log_project ON autopilot_log(tenant_id, project_id, created_at);
CREATE UNIQUE INDEX idx_deployment_incidents_open ON deployment_incidents(tenant_id, project_id, app, slot) WHERE closed_at IS NULL;
CREATE INDEX idx_deployment_incidents_project ON deployment_incidents(tenant_id, project_id, opened_at);
CREATE INDEX idx_deployments_environment ON deployments (tenant_id, project_id, environment, id);
CREATE INDEX idx_events_run ON events(tenant_id, run_id) WHERE run_id IS NOT NULL;
CREATE INDEX idx_events_tenant ON events(tenant_id, id);
CREATE INDEX idx_events_tenant_agent ON events(tenant_id, agent_id, id);
CREATE INDEX idx_events_tenant_project ON events(tenant_id, project_id, id);
CREATE INDEX idx_events_tenant_thread ON events(tenant_id, thread_id, id);
CREATE INDEX idx_events_tenant_thread_type ON events(tenant_id, thread_id, type, id);
CREATE INDEX idx_execution_nodes_tenant ON execution_nodes(tenant_id, created_at DESC);
CREATE INDEX idx_factory_runs_project ON factory_runs(tenant_id, project_id, created_at);
CREATE UNIQUE INDEX idx_flow_starts_cause ON flow_starts(tenant_id, project_id, flow, cause);
CREATE INDEX idx_flow_starts_recent ON flow_starts(tenant_id, project_id, flow, created_at);
CREATE INDEX idx_flow_starts_task ON flow_starts(tenant_id, task_id);
CREATE INDEX idx_graph_edges_origin ON graph_edges (tenant_id, project_id, origin);
CREATE INDEX idx_graph_edges_to ON graph_edges (tenant_id, project_id, to_id);
CREATE INDEX idx_knowledge_chunks_pending ON knowledge_chunks(tenant_id, project_id, embedded);
CREATE INDEX idx_knowledge_chunks_source ON knowledge_chunks(tenant_id, project_id, source);
CREATE INDEX idx_memories_tenant ON memories(tenant_id, project_id);
CREATE INDEX idx_model_calls_run ON model_calls(tenant_id, run_id);
CREATE INDEX idx_model_calls_task ON model_calls(tenant_id, task_id);
CREATE INDEX idx_model_calls_tenant_ts ON model_calls(tenant_id, ts DESC);
CREATE INDEX idx_model_feedback_model ON model_feedback(tenant_id, provider_id, model);
CREATE INDEX idx_node_enrollment_attempts_window ON node_enrollment_attempts(window_start);
CREATE INDEX idx_node_enrollments_expiry ON node_enrollments(expires_at);
CREATE INDEX idx_node_link_requests_expiry ON node_link_requests(expires_at);
CREATE INDEX idx_organization_audit_entity ON organization_audit(scope, entity_id, created_at DESC);
CREATE INDEX idx_owner_questions_initiative ON owner_questions(tenant_id, initiative_id, answered_at);
CREATE INDEX idx_planning_artifacts_initiative ON planning_artifacts(tenant_id, initiative_id, kind, version DESC);
CREATE INDEX idx_policy_decisions_run ON policy_decisions(tenant_id, run_id);
CREATE INDEX idx_policy_decisions_tenant_ts ON policy_decisions(tenant_id, ts DESC);
CREATE INDEX idx_portfolio_audit_tenant_created ON portfolio_audit(tenant_id, created_at DESC);
CREATE INDEX idx_portfolio_project_repositories_repository
  ON portfolio_project_repositories(tenant_id, repository_project_id);
CREATE UNIQUE INDEX idx_portfolio_projects_tenant_name ON portfolio_projects(tenant_id, lower(name));
CREATE INDEX idx_portfolio_projects_tenant_status ON portfolio_projects(tenant_id, status, priority, updated_at DESC);
CREATE INDEX idx_project_bindings_connection ON project_bindings(tenant_id, connection_id);
CREATE UNIQUE INDEX idx_project_repositories_primary ON project_repositories(tenant_id, project_id) WHERE is_primary = 1 AND status = 'active';
CREATE INDEX idx_project_repositories_project ON project_repositories(tenant_id, project_id, status);
CREATE UNIQUE INDEX idx_project_repositories_repo ON project_repositories(tenant_id, lower(repo)) WHERE status = 'active';
CREATE INDEX idx_project_resources_project ON project_resources(tenant_id, project_id, position);
CREATE UNIQUE INDEX idx_project_resources_run ON project_resources(tenant_id, run_id, kind, name);
CREATE INDEX idx_projects_tenant ON projects(tenant_id, status);
CREATE INDEX idx_runs_account ON runs(tenant_id, account, started_at DESC);
CREATE INDEX idx_runs_order ON runs(tenant_id, order_id) WHERE order_id IS NOT NULL;
CREATE INDEX idx_runs_seat ON runs(tenant_id, seat_id, started_at DESC);
CREATE INDEX idx_runs_tenant_started ON runs(tenant_id, started_at DESC);
CREATE INDEX idx_runs_tenant_thread_started ON runs(tenant_id, thread_id, started_at DESC);
CREATE INDEX idx_scheduled_jobs_due ON scheduled_jobs(due_at);
CREATE INDEX idx_skill_installs_agent ON skill_installs(tenant_id, agent_id, project_id);
CREATE UNIQUE INDEX idx_skill_installs_scope ON skill_installs(tenant_id, source_id, COALESCE(agent_id, ''), COALESCE(project_id, ''));
CREATE UNIQUE INDEX idx_skill_sources_place ON skill_sources(tenant_id, host, lower(owner), lower(repo), path);
CREATE UNIQUE INDEX idx_skill_versions_tree ON skill_versions(tenant_id, source_id, tree_sha);
CREATE INDEX idx_sprints_project ON sprints(tenant_id, project_id, status);
CREATE INDEX idx_step_scores_agent ON step_scores (tenant_id, agent_id, scorer, created_at);
CREATE INDEX idx_step_scores_run ON step_scores (tenant_id, run_id);
CREATE INDEX idx_task_outcomes_tenant ON task_outcomes(tenant_id, recorded_at DESC);
CREATE INDEX idx_task_reviews_task_created ON task_reviews(task_id, created_at DESC);
CREATE INDEX idx_task_reviews_tenant ON task_reviews(tenant_id);
CREATE UNIQUE INDEX idx_tasks_github_issue ON tasks(project_id, github_issue_number) WHERE github_issue_number IS NOT NULL;
CREATE INDEX idx_tasks_intelligence ON tasks(tenant_id, model_tier, complexity, risk);
CREATE INDEX idx_tasks_order ON tasks(tenant_id, order_id) WHERE order_id IS NOT NULL;
CREATE INDEX idx_tasks_parent ON tasks(tenant_id, parent_id);
CREATE INDEX idx_tasks_project_status_updated ON tasks(project_id, status, updated_at DESC);
CREATE INDEX idx_tasks_sprint ON tasks(tenant_id, sprint_id);
CREATE INDEX idx_tasks_tenant ON tasks(tenant_id, status);
CREATE INDEX idx_tenant_installations_tenant ON tenant_installations(tenant_id);
CREATE INDEX idx_threads_seat ON threads(tenant_id, seat_id, updated_at DESC);
CREATE INDEX idx_threads_task_updated ON threads(task_id, archived, updated_at DESC);
CREATE INDEX idx_threads_tenant ON threads(tenant_id, archived, updated_at);
CREATE INDEX idx_threads_tenant_agent ON threads(tenant_id, agent_id, archived, updated_at DESC);
CREATE INDEX idx_tool_calls_run ON tool_calls(tenant_id, run_id);
CREATE INDEX idx_tool_calls_tool_ts ON tool_calls (tool, ts);
CREATE INDEX idx_trace_rules_waiting ON trace_rules (state, created_at);
CREATE INDEX idx_variable_audit_owner ON variable_audit(tenant_id, owner_kind, owner_id, id);
CREATE UNIQUE INDEX idx_variable_groups_name ON variable_groups(tenant_id, lower(name));
CREATE UNIQUE INDEX idx_variable_tokens_hash ON variable_tokens(token_hash);
CREATE INDEX idx_variable_tokens_project ON variable_tokens(tenant_id, project_id, revoked_at);
CREATE UNIQUE INDEX idx_variable_versions_variable ON variable_versions(tenant_id, variable_id, version);
CREATE UNIQUE INDEX idx_variables_owner ON variables(tenant_id, owner_kind, owner_id, name, stage);
CREATE INDEX idx_vault_backups_tenant ON vault_backups(tenant_id, created_at);
CREATE UNIQUE INDEX idx_workflow_runs_open_task ON workflow_runs(tenant_id, task_id) WHERE status IN ('running', 'waiting_owner', 'awaiting_acceptance');
CREATE INDEX idx_workflow_runs_tenant_updated ON workflow_runs(tenant_id, updated_at DESC);
CREATE INDEX idx_workflow_steps_run ON workflow_steps(tenant_id, run_id, started_at);
CREATE INDEX idx_workflow_steps_status ON workflow_steps(status, tenant_id);
CREATE UNIQUE INDEX idx_workflow_steps_thread ON workflow_steps(thread_id);
CREATE INDEX mcp_tokens_tenant ON mcp_tokens (tenant_id, created_at);
CREATE UNIQUE INDEX projects_tenant_key ON projects (tenant_id, key);
CREATE UNIQUE INDEX push_subscriptions_endpoint ON push_subscriptions (tenant_id, endpoint);
CREATE UNIQUE INDEX retrieval_cases_question ON retrieval_cases (tenant_id, project_id, question);
CREATE INDEX retrieval_rounds_project ON retrieval_rounds (tenant_id, project_id, created_at);
CREATE INDEX task_transitions_task ON task_transitions (tenant_id, task_id, id);
CREATE UNIQUE INDEX tasks_project_number ON tasks (tenant_id, project_id, number);
CREATE INDEX trace_rules_ci ON trace_rules (tenant_id, project_id, ci_sha, state);
CREATE INDEX work_links_object ON work_links (tenant_id, project_id, kind, ref);
CREATE UNIQUE INDEX work_links_unique ON work_links (tenant_id, task_id, kind, project_id, ref, action);

INSERT INTO departments (id, name, purpose, sort_order) OVERRIDING SYSTEM VALUE VALUES ('leadership', 'Geschäftsführung', 'Ziele, Prioritäten, Freigaben und Ergebnisverantwortung.', 10);
INSERT INTO departments (id, name, purpose, sort_order) OVERRIDING SYSTEM VALUE VALUES ('product', 'Product & Planning', 'Anforderungen klären und Arbeitsfluss koordinieren.', 20);
INSERT INTO departments (id, name, purpose, sort_order) OVERRIDING SYSTEM VALUE VALUES ('engineering', 'Engineering', 'Technische Planung und Umsetzung.', 30);
INSERT INTO departments (id, name, purpose, sort_order) OVERRIDING SYSTEM VALUE VALUES ('quality', 'Quality Assurance', 'Änderungen unabhängig anhand von Kriterien prüfen.', 40);
INSERT INTO departments (id, name, purpose, sort_order) OVERRIDING SYSTEM VALUE VALUES ('platform', 'Platform & Operations', 'Laufzeit, Infrastruktur und kontrollierte Lieferung.', 50);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('chief', 'leadership', 'Chief Agent', 'Zentraler Eingang und Koordination von Aufträgen.', '["Aufträge einordnen","Fortschritt zusammenfassen","Freigaben beim Owner belassen"]', '["intake","coordination","reporting"]', 1, NULL);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('product-analyst', 'product', 'Product Analyst', 'Ziele in überprüfbare Anforderungen übersetzen.', '["Problem und Ziel klären","Akzeptanzkriterien formulieren","Abhängigkeiten und Nichtziele benennen"]', '["requirements","acceptance-criteria"]', 1, NULL);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('scrum-master', 'product', 'Scrum Master', 'Arbeit priorisieren und den tatsächlichen Fluss koordinieren.', '["Backlog strukturieren","Blockaden sichtbar machen","Übergaben nachvollziehen"]', '["planning","flow-coordination"]', 1, NULL);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('tech-lead', 'engineering', 'Tech Lead / Architect', 'Technischen Umfang und sichere Schnittstellen planen.', '["Codepfade untersuchen","Arbeitspakete abgrenzen","Risiken und Verträge dokumentieren"]', '["architecture","technical-planning"]', 1, NULL);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('coding-agent', 'engineering', 'Coding Agent', 'Einen klar abgegrenzten und zugewiesenen Task umsetzen.', '["Zugewiesene Änderungen implementieren","Ergebnis und Verifikation dokumentieren"]', '["implementation","repository-work"]', 1, NULL);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('qa-reviewer', 'quality', 'QA / Code Reviewer', 'Ergebnisse unabhängig gegen Kriterien und Änderungen prüfen.', '["Akzeptanzkriterien prüfen","Regressionen und Risiken melden","Nacharbeit begründet zurückgeben"]', '["quality-review","verification"]', 1, NULL);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('devops-release', 'platform', 'DevOps / Release', 'Betriebs- und Release-Reife vorbereiten; Freigaben bleiben beim Owner.', '["CI und Deployment-Status prüfen","Risiken und Rollback vorbereiten","keine eigenständige Produktionsfreigabe"]', '["operations","release-readiness"]', 1, NULL);
INSERT INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('designer', 'product', 'Designer', 'Oberflächen eines Vorhabens entwerfen, bevor sie geplant und gebaut werden.', '["Bildschirme und Abläufe als Wireframes zeichnen","Zustände (leer, lädt, Fehler) und Barrierefreiheit festlegen","Gestaltung des Projekts übernehmen, nicht neu erfinden"]', '["ux-design","wireframes"]', 1, NULL);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('chef-v1', 'chief', 'chef', 1);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('qa-reviewer-v1', 'qa-reviewer', 'reviewer', 1);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('product-owner-v1', 'product-analyst', 'product-owner', 1);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('tech-lead-v1', 'tech-lead', 'tech-lead', 1);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('developer-v1', 'coding-agent', 'developer', 1);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('devops-v1', 'devops-release', 'devops', 1);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('scrum-master-v1', 'scrum-master', 'scrum-master', 1);
INSERT INTO agent_definitions (id, role_id, runtime_key, version) OVERRIDING SYSTEM VALUE VALUES ('designer-v1', 'designer', 'designer', 1);
INSERT INTO tenants (id, name, status, plan, limits) OVERRIDING SYSTEM VALUE VALUES ('owner', 'Owner', 'active', 'owner', NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('chef', 'Assistent', 'chief', 'chef-smart', '[]', 1, 1, 1, NULL, 1, 'chef-v1', 1, NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('reviewer', 'QA-Reviewer', 'qa-reviewer', 'chef-smart', '[]', 0.5, 4, 1, NULL, 1, 'qa-reviewer-v1', 1, NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('product-owner', 'Product Owner', 'product-analyst', 'chef-smart', '[]', 0.5, 2, 1, NULL, 1, 'product-owner-v1', 1, NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('tech-lead', 'Tech Lead', 'tech-lead', 'chef-smart', '[]', 0.5, 3, 1, NULL, 1, 'tech-lead-v1', 1, NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('developer', 'Entwickler', 'coding-agent', 'coder', '[]', 1, 1, 2, NULL, 1, 'developer-v1', 1, NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('devops', 'DevOps', 'devops-release', 'coder', '[]', 1, 2, 2, NULL, 1, 'devops-v1', 1, NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('scrum-master', 'Scrum Master', 'scrum-master', 'chef-smart', '[]', 0.5, 3, 2, NULL, 1, 'scrum-master-v1', 1, NULL);
INSERT INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, avatar, active, definition_id, version, last_mutation_id) OVERRIDING SYSTEM VALUE VALUES ('designer', 'Designer', 'designer', 'planner-strong', '[]', 0.5, 4, 2, NULL, 1, 'designer-v1', 1, NULL);
INSERT INTO projects (id, name, repo, domain, status, daily_budget_usd, visibility, default_branch, write_mode, tenant_id, model_policy, coder, placement, profile, stage, versioning, goal_sha, goal_commit, goal_pr_url, goal_at, goal_changed_at, key, next_number, trace_policy, summary, rank) OVERRIDING SYSTEM VALUE VALUES ('uguroezdamar', 'uguroezdamar.com', 'devUgur/uguroezdamar.com', 'uguroezdamar.com', 'active', 1, 'public', 'main', 'dev-first', 'owner', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 1, NULL, 'Persönliche Website und Admin-Portal.', NULL);
INSERT INTO portfolio_projects (id, tenant_id, name, summary, status, priority, created_by, version) OVERRIDING SYSTEM VALUE VALUES ('uguroezdamar-com', 'owner', 'uguroezdamar.com', 'Persönliche Website und Admin-Portal.', 'active', 'P1', 'system', 1);
INSERT INTO portfolio_project_repositories (tenant_id, portfolio_project_id, repository_project_id) OVERRIDING SYSTEM VALUE VALUES ('owner', 'uguroezdamar-com', 'uguroezdamar');
INSERT INTO project_repositories (id, tenant_id, project_id, repo, role, is_primary, visibility, default_branch, status, created_by) OVERRIDING SYSTEM VALUE VALUES ('repo-uguroezdamar', 'owner', 'uguroezdamar', 'devUgur/uguroezdamar.com', NULL, 1, 'public', 'main', 'active', 'migration');
SELECT setval(pg_get_serial_sequence('autopilot_log', 'id'), COALESCE((SELECT MAX(id) FROM autopilot_log), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('events', 'id'), COALESCE((SELECT MAX(id) FROM events), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('github_app', 'id'), COALESCE((SELECT MAX(id) FROM github_app), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('model_calls', 'id'), COALESCE((SELECT MAX(id) FROM model_calls), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('planning_artifacts', 'id'), COALESCE((SELECT MAX(id) FROM planning_artifacts), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('policy_decisions', 'id'), COALESCE((SELECT MAX(id) FROM policy_decisions), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('task_transitions', 'id'), COALESCE((SELECT MAX(id) FROM task_transitions), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('tenant_installations', 'installation_id'), COALESCE((SELECT MAX(installation_id) FROM tenant_installations), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('tool_calls', 'id'), COALESCE((SELECT MAX(id) FROM tool_calls), 0) + 1, false);
SELECT setval(pg_get_serial_sequence('variable_audit', 'id'), COALESCE((SELECT MAX(id) FROM variable_audit), 0) + 1, false);
