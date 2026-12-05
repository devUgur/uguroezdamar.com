-- Tool servers the agents may use (audit of 02.12.2026, step 6): remote MCP servers the owner connects, so a new tool is
-- a row here and not new code. The token is stored encrypted like a model key (PROVIDER_KEYS_SECRET), never in clear.
-- `agents` names the roles that get the server's tools; `mode` says whether every call waits for the owner ('ask') or
-- tools the server marks read-only run alone ('read'); `strict_ok` allows the server in projects with a strict data
-- policy. `tools_json` is the list read at the last refresh: a run offers tools from it without asking the server.
CREATE TABLE tool_servers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  token_ciphertext TEXT,
  token_iv TEXT,
  agents TEXT NOT NULL DEFAULT '[]',
  mode TEXT NOT NULL DEFAULT 'ask' CHECK (mode IN ('ask', 'read')),
  strict_ok INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  era TEXT,
  tools_json TEXT NOT NULL DEFAULT '[]',
  tools_at INTEGER,
  last_error TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (tenant_id, name)
);
