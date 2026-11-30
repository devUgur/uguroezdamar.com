-- Rows read on D1 (docs/operations/cloudflare-usage.md): without statistics SQLite took events(tenant_id, id) for every
-- query with a tenant and an order by id, and walked all events of the tenant to find those of one thread or agent.
-- The indexes below name the tenant first and what is asked for second. The old ones without the tenant go: nothing
-- reads by ts or task_id, and every index costs a written row per event (five before, four now).
CREATE INDEX idx_events_tenant_thread ON events(tenant_id, thread_id, id);
CREATE INDEX idx_events_tenant_thread_type ON events(tenant_id, thread_id, type, id);
CREATE INDEX idx_events_tenant_agent ON events(tenant_id, agent_id, id);
DROP INDEX idx_events_thread;
DROP INDEX idx_events_agent_ts;
DROP INDEX idx_events_task;
DROP INDEX idx_events_ts;
-- The open steps: asked for on every board refresh (with the tenant) and by the clock (for every tenant).
CREATE INDEX idx_workflow_steps_status ON workflow_steps(status, tenant_id);
-- The newest run of a conversation, and the newest conversation of an agent: the same mistake on runs and threads. Each
-- takes the place of an index that could not answer it, so a write costs what it did before.
CREATE INDEX idx_runs_tenant_thread_started ON runs(tenant_id, thread_id, started_at DESC);
DROP INDEX idx_runs_tenant_thread;
CREATE INDEX idx_threads_tenant_agent ON threads(tenant_id, agent_id, archived, updated_at DESC);
DROP INDEX idx_threads_updated;
