-- An approval holds for exactly what its card showed (hardening plan, H3): the fingerprint of the action, its
-- arguments, the project and the repository, taken when the card was made and checked before the action runs.
-- Approvals from before this have none and are decided as they were.
ALTER TABLE approvals ADD COLUMN args_hash TEXT;
