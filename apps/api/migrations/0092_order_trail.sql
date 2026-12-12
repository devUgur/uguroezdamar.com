-- One identifier from the owner's order to the merge (efficiency plan E12). The order is the event of his message;
-- runs and tickets carry its id, so everything that followed from one sentence can be read as one trail. Events carry
-- the run that wrote them. Workflows and pull requests are reached through their ticket.
ALTER TABLE events ADD COLUMN run_id TEXT;
ALTER TABLE runs ADD COLUMN order_id INTEGER;
ALTER TABLE tasks ADD COLUMN order_id INTEGER;
CREATE INDEX idx_events_run ON events(tenant_id, run_id) WHERE run_id IS NOT NULL;
CREATE INDEX idx_runs_order ON runs(tenant_id, order_id) WHERE order_id IS NOT NULL;
CREATE INDEX idx_tasks_order ON tasks(tenant_id, order_id) WHERE order_id IS NOT NULL;
