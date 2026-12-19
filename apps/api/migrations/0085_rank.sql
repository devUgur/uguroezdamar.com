-- Rank and progress (planning-pipeline plan, PL7).
-- The owner's order of the projects: 1 goes first when tickets compete for a place; NULL comes after every ranked one.
ALTER TABLE projects ADD COLUMN rank INTEGER;
-- What of the goal a ticket pays into (the plan's serves), and the milestone and criterion read from it (M1, M1.2).
ALTER TABLE tasks ADD COLUMN serves TEXT;
ALTER TABLE tasks ADD COLUMN milestone INTEGER;
ALTER TABLE tasks ADD COLUMN criterion TEXT;
