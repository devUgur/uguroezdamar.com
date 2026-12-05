-- A conversation with the developer of one machine (ADR 0051): 'node:<node id>', as in runs.seat_id. NULL is the cloud's
-- developer and every other agent. Conversations of workflow steps keep NULL; their seat is the one of their run.
ALTER TABLE threads ADD COLUMN seat_id TEXT;
CREATE INDEX idx_threads_seat ON threads(tenant_id, seat_id, updated_at DESC);
