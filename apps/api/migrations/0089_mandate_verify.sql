-- The mandate is checked against the owner's own words before it acts (hardening plan, H2): on unless he switches it off.
ALTER TABLE owner_mandates ADD COLUMN verify INTEGER NOT NULL DEFAULT 1;
