-- Installed skills (ADR 0068, orchestration plan O7a): Ugur pastes a skill URL (skills.sh, GitHub or an
-- `npx skills add` command), reviews a preview with the platform's findings and installs it for an agent and a project.
-- The platform freezes the skill at one commit: source, commit, tree SHA and content hash. The cleaned bundle lies in
-- R2 under its content hash (skills/sha256/<hash>.json); these tables hold what points to it. Nothing updates itself.

-- Where a skill comes from: one directory of one public GitHub repository.
CREATE TABLE skill_sources (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  host TEXT NOT NULL DEFAULT 'github' CHECK (host IN ('github')),
  owner TEXT NOT NULL,
  repo TEXT NOT NULL,
  -- Directory of the SKILL.md in the repository, '' for the root.
  path TEXT NOT NULL DEFAULT '',
  -- The branch the source was taken from; O7e compares its head with the installed tree SHA.
  ref TEXT NOT NULL,
  -- What Ugur pasted, for the office and for the record.
  url TEXT NOT NULL,
  -- SPDX id from GitHub, null when the repository names none.
  license TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_skill_sources_place ON skill_sources(tenant_id, host, lower(owner), lower(repo), path);

-- One frozen state of a source: the commit it was read at, the tree SHA of its directory, and the hash of the cleaned
-- bundle in R2. Findings and what the platform removed are stored as JSON, exactly as the preview showed them.
CREATE TABLE skill_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  source_id TEXT NOT NULL REFERENCES skill_sources(id),
  commit_sha TEXT NOT NULL,
  tree_sha TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  files INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  findings TEXT NOT NULL DEFAULT '[]',
  removed TEXT NOT NULL DEFAULT '[]',
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_skill_versions_tree ON skill_versions(tenant_id, source_id, tree_sha);

-- Where a version applies: one agent (null: every agent) in one project (null: every project). For one source and one
-- scope there is one install; the narrower scope wins over a wider one of the same source (resolve, O7c).
CREATE TABLE skill_installs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  source_id TEXT NOT NULL REFERENCES skill_sources(id),
  version_id TEXT NOT NULL REFERENCES skill_versions(id),
  agent_id TEXT,
  project_id TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX idx_skill_installs_scope ON skill_installs(tenant_id, source_id, COALESCE(agent_id, ''), COALESCE(project_id, ''));
CREATE INDEX idx_skill_installs_agent ON skill_installs(tenant_id, agent_id, project_id);

-- Per workflow step, an install can be switched on or off against its own setting: the step is the narrowest scope.
CREATE TABLE skill_install_overrides (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  install_id TEXT NOT NULL REFERENCES skill_installs(id),
  step TEXT NOT NULL,
  enabled INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (install_id, step)
);
