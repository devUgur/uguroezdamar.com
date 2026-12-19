-- The skill check (efficiency plan E16): a round of the regression collection can run without some built-in skills,
-- so the same cases show what a skill is worth: pass rate and tokens with it and without it.
--
-- `without_skills` is a JSON list of skill ids the round's tickets do not get, neither whole nor as a line, and
-- cannot read. `skill_stamps` is a JSON object of id and content stamp of every built-in skill when the round began:
-- a skill whose text changed since then is measured anew.
ALTER TABLE eval_rounds ADD COLUMN without_skills TEXT;
ALTER TABLE eval_rounds ADD COLUMN skill_stamps TEXT;
