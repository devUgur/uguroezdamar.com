-- ADR 0064, P1: a project owns its repositories. Until P2 moves the git mirror and the agents' tools to repositories,
-- projects.repo, visibility and default_branch stay the mirror of the primary repository and are the only ones agents
-- may write to; further repositories are attached and shown, nothing more.
CREATE TABLE project_repositories (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  repo TEXT NOT NULL,
  role TEXT CHECK (role IN ('web', 'api', 'mobile', 'infra', 'docs', 'library', 'other')),
  is_primary INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'public')),
  default_branch TEXT NOT NULL DEFAULT 'main',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
-- A repository belongs to at most one active project, and a project has one primary repository.
CREATE UNIQUE INDEX idx_project_repositories_repo ON project_repositories(tenant_id, lower(repo)) WHERE status = 'active';
CREATE UNIQUE INDEX idx_project_repositories_primary ON project_repositories(tenant_id, project_id) WHERE is_primary = 1 AND status = 'active';
CREATE INDEX idx_project_repositories_project ON project_repositories(tenant_id, project_id, status);

-- Every project with a repository gets its primary row, archived along with an archived project. Should two active
-- projects ever name the same repository, the older one keeps it active, so the unique index holds.
INSERT INTO project_repositories (id, tenant_id, project_id, repo, is_primary, visibility, default_branch, status, created_by)
SELECT 'repo-' || id, tenant_id, id, repo, 1,
       CASE WHEN visibility = 'public' THEN 'public' ELSE 'private' END,
       COALESCE(default_branch, 'main'),
       CASE WHEN status = 'active' AND NOT EXISTS (
              SELECT 1 FROM projects earlier
               WHERE earlier.tenant_id = projects.tenant_id AND lower(earlier.repo) = lower(projects.repo)
                 AND earlier.status = 'active' AND (earlier.created_at < projects.created_at OR (earlier.created_at = projects.created_at AND earlier.id < projects.id))
            ) THEN 'active' ELSE 'archived' END,
       'migration'
  FROM projects WHERE repo IS NOT NULL;

-- A short description of what the project is; portfolio projects (ADR 0034, replaced) hand theirs over.
ALTER TABLE projects ADD COLUMN summary TEXT;
UPDATE projects SET summary = (
  SELECT portfolio.summary FROM portfolio_project_repositories link
    JOIN portfolio_projects portfolio ON portfolio.id = link.portfolio_project_id AND portfolio.tenant_id = link.tenant_id
   WHERE link.repository_project_id = projects.id AND link.tenant_id = projects.tenant_id AND portfolio.summary IS NOT NULL
   ORDER BY portfolio.updated_at DESC LIMIT 1
) WHERE summary IS NULL;
