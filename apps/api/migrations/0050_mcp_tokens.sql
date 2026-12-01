-- Devices that reach the platform as an MCP server (ADR 0058, B6): Claude Code or Claude Desktop on one of the owner's
-- machines. Each device has its own token, shown once and stored only as its SHA-256; revoking one cuts off that device
-- and no other. Scopes stay empty: a device acts as the owner's work tools do (tickets, plans, answers), never as admin.
CREATE TABLE mcp_tokens (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  last_used_at INTEGER,
  revoked_at INTEGER
);
CREATE INDEX mcp_tokens_tenant ON mcp_tokens (tenant_id, created_at);
