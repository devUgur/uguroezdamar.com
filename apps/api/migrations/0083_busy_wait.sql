-- A step parked because every model that may take it was busy (models/port.ts, MODELS_BUSY) starts again no earlier
-- than this (unix seconds). NULL: as soon as its reason is gone, as before (a machine, a plan).
ALTER TABLE workflow_waits ADD COLUMN not_before INTEGER;
