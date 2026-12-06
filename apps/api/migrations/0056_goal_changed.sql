-- ADR 0059, Z4: a push that changes PRODUCT.md on the project's target branch marks the goal as changed; the next review
-- of the plan compares against the new version and clears the mark.
ALTER TABLE projects ADD COLUMN goal_changed_at INTEGER;
