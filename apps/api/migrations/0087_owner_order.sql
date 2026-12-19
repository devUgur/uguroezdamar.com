-- The owner's order travels with the ticket (ADR 0073, inheritance): a ticket the Assistent created or started on the
-- owner's word carries when that was. While the mandate and its inheritance are on, such a ticket works at the level
-- "max", whatever the mode of its project says.
ALTER TABLE tasks ADD COLUMN owner_order INTEGER;
-- Whether an order is inherited at all; the owner's switch beside the mandate.
ALTER TABLE owner_mandates ADD COLUMN inherit INTEGER NOT NULL DEFAULT 1;
