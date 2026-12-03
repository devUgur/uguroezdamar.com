-- ADR 0062, H5: the cron's safety net looks for waiting and recently red closings of all tenants every tick
-- (trace/settle.ts). Decided rules stay as the guard against acting twice, so the table only grows; this keeps the
-- question to the few that wait.
CREATE INDEX IF NOT EXISTS idx_trace_rules_waiting ON trace_rules (state, created_at);
