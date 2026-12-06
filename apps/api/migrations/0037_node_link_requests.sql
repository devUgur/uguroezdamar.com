-- Connecting a machine by approval in the browser (ADR 0042, addendum of 30.11.2026; device authorization in the
-- manner of RFC 8628). The machine creates its key, asks for a link and shows a short code; the signed-in owner sees
-- the same code in the portal and approves; the machine collects the result. No code is copied by hand.
--
-- device_code_hash: the secret only the machine holds, stored as a hash. user_code: short, shown on both sides, so
-- the owner can see that the request in the browser is the one from his terminal. public_key: fixed when the request
-- is made, so an approval is for exactly this key. tenant_id stays empty until someone approves: before that the
-- request belongs to nobody.
CREATE TABLE node_link_requests (
  id TEXT PRIMARY KEY,
  device_code_hash TEXT NOT NULL UNIQUE,
  user_code TEXT NOT NULL UNIQUE,
  node_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  claimed_name TEXT NOT NULL,
  claimed_platform TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'collected')),
  tenant_id TEXT,
  decided_by TEXT,
  decided_at INTEGER,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX idx_node_link_requests_expiry ON node_link_requests(expires_at);
