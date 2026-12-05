-- Where a project's tickets are implemented (ADR 0055): 'local-first' (the owner's machines, else the cloud),
-- 'local-only' (a ticket waits for a free machine) or 'cloud-only'. NULL is 'local-first', the behaviour before this
-- column. Checked by the API, as with projects.coder.
ALTER TABLE projects ADD COLUMN placement TEXT;

-- The seat a ticket is meant for ('node:<node id>', as in runs.seat_id and threads.seat_id). Set when the ticket comes
-- out of a conversation with that machine's developer; only that machine implements it. NULL: any seat the project allows.
ALTER TABLE tasks ADD COLUMN seat_id TEXT;

-- Implementation steps that wait for a machine: the project is 'local-only' or the ticket names its seat, and that
-- machine is offline or busy. The run stays 'running' with the reason as its note; the row holds what the step needs to
-- start once a machine is free (workflow/waits.ts). One per run.
CREATE TABLE workflow_waits (
  tenant_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  step TEXT NOT NULL,
  note TEXT,
  attempt INTEGER NOT NULL DEFAULT 1,
  branch TEXT,
  reason TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, run_id)
);
