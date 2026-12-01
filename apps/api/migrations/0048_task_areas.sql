-- The paths or folders a ticket changes, as a JSON array of strings (ADR 0058, B3/B5). The planner names them in its
-- structured plan; the scheduler lets tickets of one project run side by side only when their areas do not overlap.
-- NULL: unknown, which counts as overlapping everything.
ALTER TABLE tasks ADD COLUMN areas TEXT;
