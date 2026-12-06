-- ADR 0062, N3: a mirror of each project's Git history, filled from GitHub's webhooks and a catch-up in the cron
-- (trace/mirror.ts, trace/sync.ts). It holds what the office's graph and the ticket's development block need; diffs and
-- file contents are fetched from GitHub when asked for. Author addresses are never stored, only a hash per tenant.
CREATE TABLE IF NOT EXISTS git_commits (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  sha TEXT NOT NULL,
  -- JSON array of parent SHAs, first parent first; NULL while not known (a webhook without GitHub's answer).
  parents TEXT,
  author_name TEXT,
  author_login TEXT,
  author_hash TEXT,
  committer_login TEXT,
  authored_at INTEGER,
  committed_at INTEGER NOT NULL,
  subject TEXT NOT NULL,
  body TEXT,
  -- JSON array of the names in Co-authored-by trailers.
  co_authors TEXT,
  -- success, failure, pending or NULL (no CI seen yet), from check suites.
  ci_state TEXT,
  ci_url TEXT,
  run_id TEXT,
  seen_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, sha)
);
CREATE INDEX IF NOT EXISTS git_commits_time ON git_commits (tenant_id, project_id, committed_at);

CREATE TABLE IF NOT EXISTS git_refs (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('branch', 'tag')),
  name TEXT NOT NULL,
  sha TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, kind, name)
);

CREATE TABLE IF NOT EXISTS pull_requests (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  number INTEGER NOT NULL,
  title TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'closed', 'merged')),
  draft INTEGER NOT NULL DEFAULT 0,
  head_ref TEXT,
  head_sha TEXT,
  base_ref TEXT,
  merge_commit_sha TEXT,
  author_login TEXT,
  url TEXT,
  created_at INTEGER,
  updated_at INTEGER,
  merged_at INTEGER,
  closed_at INTEGER,
  PRIMARY KEY (tenant_id, project_id, number)
);

-- A ticket and a Git object that names it. ref is a commit SHA, a branch name or a pull request number, in the
-- repository of project_id; a commit may name a ticket of another project of the same tenant.
CREATE TABLE IF NOT EXISTS work_links (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('commit', 'branch', 'pull_request', 'deployment')),
  ref TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('ref', 'close')),
  source TEXT NOT NULL CHECK (source IN ('trailer', 'message', 'branch', 'pr_title', 'pr_body', 'agent', 'manual')),
  state TEXT NOT NULL DEFAULT 'linked' CHECK (state IN ('linked', 'pending', 'applied', 'rejected')),
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS work_links_unique ON work_links (tenant_id, task_id, kind, project_id, ref, action);
CREATE INDEX IF NOT EXISTS work_links_object ON work_links (tenant_id, project_id, kind, ref);

-- How far the catch-up of one branch got: the next page, whether it is through, and the last error.
CREATE TABLE IF NOT EXISTS git_sync_state (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  ref TEXT NOT NULL,
  cursor INTEGER NOT NULL DEFAULT 1,
  done INTEGER NOT NULL DEFAULT 0,
  commits INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, ref)
);
