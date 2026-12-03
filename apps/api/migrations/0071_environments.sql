-- ADR 0063, E1: apps, environments and deployments of each project, mirrored from GitHub (environments/). What is
-- wanted comes from .github/platform.json in the repository, what happened from GitHub's deployments; the office shows
-- both. Only names, URLs and states are stored, never a token or a secret.

-- One app of a project: from the manifest, or observed from the names of its GitHub environments while there is none.
CREATE TABLE IF NOT EXISTS project_apps (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  app TEXT NOT NULL,
  path TEXT,
  kind TEXT,
  target TEXT,
  -- The manifest's wanted URLs per stage; a deployment's own URL is shown where there is none.
  production_url TEXT,
  dev_url TEXT,
  account TEXT,
  -- Name of the Vercel project, whose deployments GitHub lists as "Production – <name>" and "Preview – <name>".
  vercel_project TEXT,
  preview INTEGER NOT NULL DEFAULT 0,
  health TEXT,
  source TEXT NOT NULL CHECK (source IN ('manifest', 'observed')),
  position INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, app)
);

-- The last reading of the manifest: which head it was read at, and why it failed when it did.
CREATE TABLE IF NOT EXISTS project_manifests (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('present', 'absent', 'invalid')),
  ref TEXT NOT NULL,
  head_sha TEXT,
  error TEXT,
  read_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id)
);

-- App × stage with one URL: production, dev, or one preview per pull request (slot pr-<n>).
CREATE TABLE IF NOT EXISTS environments (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  app TEXT NOT NULL,
  slot TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('production', 'dev', 'preview')),
  -- GitHub's name of the environment, e.g. api-dev or "Preview – uguroezdamar-com".
  environment TEXT NOT NULL,
  -- The latest deployment's own URL; the API prefers the manifest's URL of the stage, which stays the same.
  url TEXT,
  ref TEXT,
  pull_number INTEGER,
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'failed', 'inactive')),
  deployment_id INTEGER,
  sha TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, app, slot)
);

-- One GitHub deployment and its latest status. Tickets are linked through work_links (kind deployment, ref = id).
CREATE TABLE IF NOT EXISTS deployments (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  id INTEGER NOT NULL,
  environment TEXT NOT NULL,
  app TEXT,
  slot TEXT,
  stage TEXT,
  sha TEXT NOT NULL,
  ref TEXT,
  -- What was known when it arrived, so a new manifest can place it again: its pull request, and whether its commit
  -- was the head of the integration branch (a Vercel preview of dev is the dev stage).
  pull_number INTEGER,
  integration_head INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('queued', 'pending', 'in_progress', 'success', 'failure', 'error', 'inactive')),
  url TEXT,
  log_url TEXT,
  creator_login TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  -- When the tickets of the commits it brought were linked (R8); NULL until the deployment succeeded.
  linked_at INTEGER,
  PRIMARY KEY (tenant_id, project_id, id)
);
CREATE INDEX IF NOT EXISTS idx_deployments_environment ON deployments (tenant_id, project_id, environment, id);
