-- Which coding CLI implements a project's tickets on the owner's machines (ADR 0052): claude, codex or copilot.
-- NULL leaves the choice to the platform. Checked by the API, not here, so a new CLI needs no migration.
ALTER TABLE projects ADD COLUMN coder TEXT;
