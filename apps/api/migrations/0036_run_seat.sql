-- A seat is a place where one ticket is implemented at a time (office master plan, S2): a paired machine, or the
-- cloud. A run on a machine names its seat as 'node:<node id>'; NULL means the cloud. No table of its own: a machine's
-- seat is its row in execution_nodes, so there is one truth about which machines exist.
ALTER TABLE runs ADD COLUMN seat_id TEXT;
CREATE INDEX idx_runs_seat ON runs(tenant_id, seat_id, started_at DESC);
