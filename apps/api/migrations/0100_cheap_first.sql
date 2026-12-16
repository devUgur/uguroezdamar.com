-- Cheap first instead of free only (ADR 0083, audit of 16.12.2026, B1). A tenant in free mode may now let a paid model
-- answer: after three free ones failed in a step (models/router.ts), within the daily and per-ticket budgets. Free
-- models stay the first choice. The owner can untick it again under Modelle in the office.
UPDATE tenant_routing
SET paid_fallback = 1, updated_by = 'ADR 0083', updated_at = unixepoch()
WHERE mode = 'free' AND paid_fallback = 0;
