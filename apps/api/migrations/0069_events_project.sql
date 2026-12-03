-- The history of one project (the office's Verlauf with a project chosen): its events, newest first, without walking
-- every event of the tenant. With an agent as well, idx_events_tenant_agent stays the shorter way.
CREATE INDEX idx_events_tenant_project ON events(tenant_id, project_id, id);
