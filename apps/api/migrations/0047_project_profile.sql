-- What kind of project a repository is and how far along (ADR 0058, B1): profile ('web-app', 'game', … from
-- profiles/catalog.ts), stage ('idea', 'mvp', 'v1', 'maintenance') and versioning ('semver', 'continuous'). NULL means
-- not decided yet: the planner derives it and sets it, or asks. Checked by the API, as with projects.placement.
ALTER TABLE projects ADD COLUMN profile TEXT;
ALTER TABLE projects ADD COLUMN stage TEXT;
ALTER TABLE projects ADD COLUMN versioning TEXT;
