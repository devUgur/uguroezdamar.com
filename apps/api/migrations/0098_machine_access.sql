-- Machine access to the vault (ADR 0080): a read token says what it is for, may be limited to some names, and can
-- be renewed without a gap.

-- What the access is for: a CI job, a delivery, an agent, or a person's machine. Shown in lists and in the log.
ALTER TABLE variable_tokens ADD COLUMN purpose TEXT NOT NULL DEFAULT 'ci';
-- JSON array of names or prefixes ending in `*` the access may read; NULL reads the whole stage.
ALTER TABLE variable_tokens ADD COLUMN names TEXT;
-- The token this one was issued to follow; the earlier one runs out after a short overlap.
ALTER TABLE variable_tokens ADD COLUMN replaces TEXT;
