-- ADR 0062, H1 (plan section 14): every signed GitHub delivery is stored before it is processed, so none is lost.
-- delivery_id is GitHub's x-github-delivery and the duplicate guard (it replaces the KV marker). The payload is cut
-- down to the fields the handlers read, without diffs or addresses (NV7, NV13). A platform table: the tenant is only
-- known while processing (projectsForRepo), not on arrival.
--   received    stored, processing starts after the answer to GitHub
--   processing  claimed by one worker; started_at older than two minutes counts as a stopped run
--   processed   done; result holds the handler's answer
--   ignored     nothing consumes this event or action
--   failed      the handler threw; the cron tries again at next_attempt_at (1, 5, 15, 60 minutes)
--   dead        five attempts failed; stays until the owner retries it
CREATE TABLE IF NOT EXISTS github_inbox (
  delivery_id TEXT PRIMARY KEY,
  event TEXT NOT NULL,
  action TEXT,
  installation_id INTEGER,
  repo TEXT,
  payload TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'received' CHECK (state IN ('received', 'processing', 'processed', 'ignored', 'failed', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  result TEXT,
  received_at INTEGER NOT NULL DEFAULT (unixepoch()),
  started_at INTEGER,
  next_attempt_at INTEGER,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS github_inbox_due ON github_inbox (state, next_attempt_at);
CREATE INDEX IF NOT EXISTS github_inbox_received ON github_inbox (received_at);
