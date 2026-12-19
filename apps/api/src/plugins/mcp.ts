import { listToolServers, refreshToolServer } from "../mcp/servers.ts";
import { PLUGIN_CONTRACT, type Plugin } from "./contract.ts";

const MANAGE = "/settings/tools";

/** MCP servers (`tool_servers`): foreign tools, released per role. */
export const mcpServers: Plugin = {
  id: "mcp",
  label: "MCP-Server",
  contract: PLUGIN_CONTRACT,
  text: "Fremde Werkzeuge über das Model Context Protocol, je Rolle freigegeben.",
  capabilities: ["tools.mcp"],
  fields: [
    { name: "url", label: "Adresse des Servers", secret: false },
    { name: "token", label: "Token", secret: true },
  ],
  rights: [],
  cost: { kind: "none", text: "Die Plattform zählt die Aufrufe; was der Server selbst kostet, rechnet sein Anbieter ab." },
  manage: MANAGE,

  async connections(env, tenantId) {
    return (await listToolServers(env, tenantId)).map((server) => {
      const state = !server.enabled ? "warning" : server.lastError ? "error" : server.toolsAt ? "ok" : "unknown";
      const reason = !server.enabled
        ? "Ausgeschaltet: Kein Agent bekommt seine Werkzeuge."
        : server.lastError
          ? `Die Werkzeuge ließen sich zuletzt nicht lesen: ${server.lastError}`
          : server.toolsAt
            ? null
            : "Die Werkzeuge wurden noch nicht gelesen.";
      return {
        id: `mcp:${server.id}`,
        plugin: "mcp",
        key: server.id,
        label: server.label || server.name,
        owner: "account" as const,
        capabilities: ["tools.mcp" as const],
        state,
        reason,
        checkedAt: server.toolsAt,
        detail: `${server.tools.length} ${server.tools.length === 1 ? "Werkzeug" : "Werkzeuge"} · ${server.agents.length ? `für ${server.agents.join(", ")}` : "keiner Rolle freigegeben"}`,
        projectId: null,
        manage: MANAGE,
      };
    });
  },

  async check(env, tenantId, connection) {
    await refreshToolServer(env, tenantId, connection.key);
  },
};
