import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { setBinding } from "./bindings.ts";
import { CAPABILITIES, CAPABILITY_IDS, isCapability } from "./capabilities.ts";
import { listConnections, PLUGINS, pluginOf, projectBindings } from "./registry.ts";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

const OWNER = "organization:write";

/**
 * Connections and bindings over HTTP (structure plan S6, ADR 0071):
 * - GET  /api/connections                         plugins, capabilities, every connection with its state and the projects that use it
 * - POST /api/connections/check {id}              ask the provider now (owner); answers the connection as it then is
 * - GET  /api/projects/:id/bindings               per capability: what the project uses, how it came to it, what is wrong
 * - PUT  /api/projects/:id/bindings/:capability   bind a capability of use "choice" to a connection, or lift it with null (owner)
 *
 * Nothing here carries a value of an access; the stores behind the plugins keep them (models/, mcp/, github/).
 */
export async function handlePlugins(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const method = request.method;

  if (path === "/api/connections" && method === "GET") {
    const { list, projects } = await projectBindings(env, caller.tenantId);
    const users = new Map<string, { id: string; name: string; capability: string; how: string }[]>();
    for (const { project, rows } of projects) {
      for (const row of rows) {
        for (const connection of row.connections) {
          users.set(connection.id, [...(users.get(connection.id) ?? []), { id: project.id, name: project.name, capability: row.capability, how: row.how }]);
        }
      }
    }
    return json({
      plugins: PLUGINS.map((plugin) => ({ id: plugin.id, label: plugin.label, text: plugin.text, contract: plugin.contract, capabilities: plugin.capabilities, fields: plugin.fields, rights: plugin.rights, cost: plugin.cost, manage: plugin.manage, canCheck: Boolean(plugin.check) })),
      capabilities: CAPABILITY_IDS.map((id) => ({ id, ...CAPABILITIES[id], plugins: PLUGINS.filter((plugin) => (plugin.capabilities as readonly string[]).includes(id)).map((plugin) => plugin.id) })),
      connections: list.connections.map((connection) => ({ ...connection, projects: users.get(connection.id) ?? [] })),
      failed: list.failed,
    });
  }

  if (path === "/api/connections/check" && method === "POST") {
    if (!caller.scopes.includes(OWNER)) return json({ error: "Nur der Owner prüft eine Verbindung." }, 403);
    const input = (await request.json().catch(() => ({}))) as { id?: unknown };
    const id = typeof input.id === "string" ? input.id : "";
    const plugin = pluginOf(id.split(":")[0] ?? "");
    if (!plugin) return json({ error: "Verbindung nicht gefunden." }, 404);
    const before = (await plugin.connections(env, caller.tenantId)).find((entry) => entry.id === id);
    if (!before) return json({ error: "Verbindung nicht gefunden." }, 404);
    if (!plugin.check || before.owner === "platform") return json({ connection: before, checked: false });
    try {
      await plugin.check(env, caller.tenantId, before);
    } catch (error) {
      // The reason stays on the server: a provider's answer may quote what was sent.
      console.error(`[plugins] check of ${plugin.id} failed`, error instanceof Error ? error.message : error);
      return json({ error: "Die Prüfung ließ sich nicht ausführen." }, 502);
    }
    const after = (await plugin.connections(env, caller.tenantId)).find((entry) => entry.id === id);
    return json({ connection: after ?? before, checked: true });
  }

  const bindings = path.match(/^\/api\/projects\/([a-z0-9-]{1,60})\/bindings(?:\/([a-z.]{3,40}))?$/);
  if (!bindings) return null;
  const projectId = bindings[1] ?? "";
  const capability = bindings[2];

  if (!capability && method === "GET") {
    const { list, projects } = await projectBindings(env, caller.tenantId, projectId);
    const found = projects[0];
    if (!found) return json({ error: "Projekt nicht gefunden." }, 404);
    return json({ projectId, rows: found.rows, failed: list.failed });
  }

  if (capability && method === "PUT") {
    if (!caller.scopes.includes(OWNER)) return json({ error: "Nur der Owner bindet eine Verbindung an ein Projekt." }, 403);
    if (!isCapability(capability)) return json({ error: "Unbekannte Fähigkeit." }, 400);
    const meta = CAPABILITIES[capability];
    if (meta.use !== "choice") {
      return json({ error: meta.use === "derived" ? `„${meta.label}“ folgt aus einer anderen Einstellung des Projekts (${meta.from}) und wird dort geändert.` : `„${meta.label}“ nutzt jede passende Verbindung des Kontos; hier gibt es nichts zu wählen.` }, 400);
    }
    const input = (await request.json().catch(() => ({}))) as { connectionId?: unknown };
    const connectionId = input.connectionId === null ? null : typeof input.connectionId === "string" ? input.connectionId : undefined;
    if (connectionId === undefined) return json({ error: "connectionId fehlt (eine Verbindung, oder null zum Lösen)." }, 400);
    if (!(await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first())) return json({ error: "Projekt nicht gefunden." }, 404);
    if (connectionId !== null) {
      const { connections } = await listConnections(env, caller.tenantId);
      const connection = connections.find((entry) => entry.id === connectionId);
      if (!connection) return json({ error: "Verbindung nicht gefunden." }, 404);
      if (!connection.capabilities.includes(capability)) return json({ error: `„${connection.label}“ bietet „${meta.label}“ nicht an.` }, 400);
      if (connection.projectId && connection.projectId !== projectId) return json({ error: `„${connection.label}“ gehört einem anderen Projekt.` }, 400);
    }
    await setBinding(env, caller.tenantId, caller.actor, projectId, capability, connectionId);
    await emit(env, { tenantId: caller.tenantId, projectId, type: "project_binding_changed", data: { capability, connection: connectionId, by: caller.actor } });
    const { projects } = await projectBindings(env, caller.tenantId, projectId);
    return json({ projectId, rows: projects[0]?.rows ?? [] });
  }

  return json({ error: "Methode nicht erlaubt" }, 405);
}
