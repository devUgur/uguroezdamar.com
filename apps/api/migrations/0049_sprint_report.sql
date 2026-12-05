-- What a finished sprint delivered (ADR 0058, B4), written by the platform from its own records, without a model:
-- JSON with tickets and points planned and done, rework rounds and days. The next plan reads the last three for its
-- capacity ("yesterday's weather").
ALTER TABLE sprints ADD COLUMN report TEXT;
