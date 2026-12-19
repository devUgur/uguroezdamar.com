-- The environment profile of a project (ADR 0074), as read from `.github/platform.json` of its primary repository.
--
-- `project_key` is the key the repository names for its project; it is shown beside the project's own key so a
-- repository attached to the wrong project is visible. `environment` is the checked profile as JSON: mode, secret
-- store, accounts and who delivers. It holds addresses (a store's project id, an account id), never a credential.
-- Both are NULL where the manifest says nothing; the project then runs the platform's way.
ALTER TABLE project_manifests ADD COLUMN project_key TEXT;
ALTER TABLE project_manifests ADD COLUMN environment TEXT;
