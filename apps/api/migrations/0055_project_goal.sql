-- ADR 0059, Z3: the goal of a project is PRODUCT.md in its repository; the platform keeps only the reference to the
-- approved version: hash of its text, the commit and the pull request that brought it, and when the owner approved it.
ALTER TABLE projects ADD COLUMN goal_sha TEXT;
ALTER TABLE projects ADD COLUMN goal_commit TEXT;
ALTER TABLE projects ADD COLUMN goal_pr_url TEXT;
ALTER TABLE projects ADD COLUMN goal_at INTEGER;
