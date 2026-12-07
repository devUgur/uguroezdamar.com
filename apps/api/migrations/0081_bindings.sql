-- Structure plan S6, ADR 0071: which connection a project uses for a capability, where the owner chose one
-- (plugins/bindings.ts). The connections themselves stay in their own stores (provider_credentials, tool_servers,
-- tenant_installations, execution_nodes, project_apps); connection_id is "<plugin>:<key>" as the plugin names it.
CREATE TABLE project_bindings (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  connection_id TEXT NOT NULL,
  set_by TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, capability)
);
CREATE INDEX idx_project_bindings_connection ON project_bindings(tenant_id, connection_id);

-- Why a parked step waits, as a kind: 'quota' (a plan held back, a busy machine) or 'connection' (no machine can be
-- reached). NULL on rows from before this column counts as 'quota', the reason they were shown with.
ALTER TABLE workflow_waits ADD COLUMN cause TEXT;
