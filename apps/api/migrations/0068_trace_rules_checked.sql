-- ADR 0062, H3 (plan section 14): when the cron last asked GitHub for a waiting closing's CI. The safety net asks the
-- longest unasked first, so a closing whose required check never reports does not keep the others waiting. NULL: not
-- asked by the cron yet (a new closing asks once on its own, in trace/rules.ts).
ALTER TABLE trace_rules ADD COLUMN checked_at INTEGER;
