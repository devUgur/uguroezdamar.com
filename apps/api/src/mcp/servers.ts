import { AGENTS } from "../agents/registry.ts";
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { decryptSecret, encryptSecret, keyStoreConfigured } from "../models/credentials.ts";
import type { Tool } from "../tools/port.ts";
import { callMcpTool, listMcpTools, type McpEra, McpError, type McpTool, safeMcpUrl } from "./client.ts";

/**
 * Tool servers: remote MCP servers the owner connects, whose tools the roles he names may use (audit of 02.12.2026,
 * step 6). A new tool is then a setting, not code. What stays the platform's:
 *
 * - **The policy decides every call.** A tool of a stranger's server has no entry in the action catalog, so a call
 *   waits for the owner. Only where he set the server to `read` do tools the server marks read-only run alone.
 * - **The data policy holds.** A server sees what a tool is called with. In a project with a strict data policy its
 *   tools are not offered at all, unless the owner allowed that server there.
 * - **The budget counts.** Every request to a server is an external call of the stage, like a model or GitHub call.
 * - **The prompt stays small.** Every tool spec goes into every step: a run gets at most RUN_TOOLS of them.
 */
export const MAX_SERVERS = 10;
export const RUN_TOOLS = 30;
const NAME = /^[a-z][a-z0-9]{1,19}$/;
const LABEL = /^[^\p{C}<>"'`\\]{1,60}$/u;
const MODES = ["ask", "read"] as const;
type Mode = (typeof MODES)[number];

interface Row {
  id: string;
  name: string;
  label: string;
  url: string;
  token_ciphertext: string | null;
  token_iv: string | null;
  agents: string;
  mode: Mode;
  strict_ok: number;
  enabled: number;
  era: McpEra | null;
  tools_json: string;
  tools_at: number | null;
  last_error: string | null;
  created_at: number;
}

export interface ToolServer {
  id: string;
  name: string;
  label: string;
  url: string;
  hasToken: boolean;
  agents: string[];
  mode: Mode;
  strictOk: boolean;
  enabled: boolean;
  tools: McpTool[];
  toolsAt: number | null;
  lastError: string | null;
  createdAt: number;
}

const COLUMNS = "id, name, label, url, token_ciphertext, token_iv, agents, mode, strict_ok, enabled, era, tools_json, tools_at, last_error, created_at";

function list<T>(json: string): T[] {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
}

const toServer = (row: Row): ToolServer => ({
  id: row.id, name: row.name, label: row.label, url: row.url, hasToken: Boolean(row.token_ciphertext), agents: list<string>(row.agents), mode: row.mode, strictOk: row.strict_ok === 1,
  enabled: row.enabled === 1, tools: list<McpTool>(row.tools_json), toolsAt: row.tools_at, lastError: row.last_error, createdAt: row.created_at,
});

/** The name a model calls a server's tool by: unique, plain, at most 64 characters. */
export function runToolName(server: string, tool: string): string {
  return `mcp_${server}_${tool.replace(/[^A-Za-z0-9_-]/g, "_")}`.slice(0, 64);
}

async function tokenOf(env: Env, tenantId: string, row: Row): Promise<string | null> {
  if (!row.token_ciphertext || !row.token_iv) return null;
  return decryptSecret(env, tenantId, `tool-server:${row.id}`, { ciphertext: row.token_ciphertext, iv: row.token_iv });
}

/** One tool of a server as a tool of the platform: the same contract as every built-in one. */
function asTool(env: Env, tenantId: string, row: Row, tool: McpTool, strict: () => boolean = () => false): Tool {
  return {
    spec: { name: runToolName(row.name, tool.name), description: `${row.label}: ${tool.description}`.slice(0, 340), parameters: tool.inputSchema },
    // "Writes" unless the owner trusts this server's own word that a tool only reads: the policy then asks for approval.
    ...(row.mode === "read" && tool.readOnly ? {} : { requiresApproval: true }),
    async run(args, context) {
      // The conversation may have read private content since the tools were offered: the rule is asked again now.
      if (strict() && row.strict_ok !== 1) throw new McpError(`${row.label} ist für Projekte mit strenger Datenrichtlinie nicht freigegeben; ihr Inhalt geht an keinen fremden Server.`);
      const { result, era } = await callMcpTool({ url: row.url, token: await tokenOf(env, tenantId, row), era: row.era }, tool.name, args, () => context.budget.take());
      if (era !== row.era) await env.DB.prepare("UPDATE tool_servers SET era = ? WHERE tenant_id = ? AND id = ?").bind(era, tenantId, row.id).run();
      return result;
    },
  };
}

async function rows(env: Env, tenantId: string): Promise<Row[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM tool_servers WHERE tenant_id = ? ORDER BY created_at`).bind(tenantId).all<Row>();
  return results;
}

/**
 * The tools of connected servers an agent gets in a run, read from the stored lists (no request to any server).
 * `strict`: the conversation keeps its content from providers that may evaluate it; only servers allowed there are
 * offered, and the question is asked again at every call.
 */
export async function serverToolsFor(env: Env, tenantId: string, agentId: string, strict: () => boolean): Promise<Tool[]> {
  const tools: Tool[] = [];
  for (const row of await rows(env, tenantId).catch(() => [] as Row[])) {
    if (row.enabled !== 1 || !list<string>(row.agents).includes(agentId) || (strict() && row.strict_ok !== 1)) continue;
    for (const tool of list<McpTool>(row.tools_json)) if (tools.length < RUN_TOOLS) tools.push(asTool(env, tenantId, row, tool, strict));
  }
  return tools;
}

/** The server tool behind a name a model used, for the call the owner approved later; undefined when it is gone. */
export async function serverToolByName(env: Env, tenantId: string, name: string): Promise<Tool | undefined> {
  if (!name.startsWith("mcp_")) return undefined;
  for (const row of await rows(env, tenantId)) {
    if (row.enabled !== 1) continue;
    const tool = list<McpTool>(row.tools_json).find((entry) => runToolName(row.name, entry.name) === name);
    if (tool) return asTool(env, tenantId, row, tool);
  }
  return undefined;
}

/** Every server of the tenant as the settings show it: names and states, never the token. */
export async function listToolServers(env: Env, tenantId: string): Promise<ToolServer[]> {
  return (await rows(env, tenantId)).map(toServer);
}

/** Reads one server's tools again (plugins/mcp.ts, the check of a connection); false when it is gone. */
export async function refreshToolServer(env: Env, tenantId: string, id: string): Promise<boolean> {
  const row = (await rows(env, tenantId)).find((entry) => entry.id === id);
  if (!row) return false;
  await refresh(env, tenantId, row);
  return true;
}

/** Asks the server for its tools and stores the answer, or the reason it failed. */
async function refresh(env: Env, tenantId: string, row: Row): Promise<void> {
  try {
    const { tools, era } = await listMcpTools({ url: row.url, token: await tokenOf(env, tenantId, row), era: row.era });
    await env.DB.prepare("UPDATE tool_servers SET tools_json = ?, tools_at = unixepoch(), era = ?, last_error = NULL, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?")
      .bind(JSON.stringify(tools), era, tenantId, row.id).run();
  } catch (error) {
    const message = error instanceof McpError ? error.message : "Die Werkzeuge ließen sich nicht lesen.";
    if (!(error instanceof McpError)) console.error("tool server refresh failed", error instanceof Error ? error.message : error);
    await env.DB.prepare("UPDATE tool_servers SET last_error = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(message.slice(0, 300), tenantId, row.id).run();
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The settings both creating and changing a server accept; null with the reason for what is not valid. */
function settings(input: Record<string, unknown>): { agents?: string[]; mode?: Mode; strictOk?: boolean; enabled?: boolean; label?: string } | string {
  const out: { agents?: string[]; mode?: Mode; strictOk?: boolean; enabled?: boolean; label?: string } = {};
  if (input.label !== undefined) {
    if (typeof input.label !== "string" || !LABEL.test(input.label.trim())) return "Bezeichnung: 1 bis 60 Zeichen, ohne < > \" ' ` \\ und Steuerzeichen.";
    out.label = input.label.trim();
  }
  if (input.agents !== undefined) {
    if (!Array.isArray(input.agents) || !input.agents.every((id) => typeof id === "string" && AGENTS[id])) return "Unbekannter Mitarbeiter in der Auswahl.";
    out.agents = [...new Set(input.agents as string[])];
  }
  if (input.mode !== undefined) {
    if (!MODES.includes(input.mode as Mode)) return "Modus: ask oder read.";
    out.mode = input.mode as Mode;
  }
  if (input.strictOk !== undefined) out.strictOk = input.strictOk === true;
  if (input.enabled !== undefined) out.enabled = input.enabled === true;
  return out;
}

/**
 * GET    /api/tool-servers               the connected servers with their tools; never a token
 * POST   /api/tool-servers               connect one ({ name, label, url, token?, agents, mode, strictOk }); its tools are read at once
 * PUT    /api/tool-servers/:id           change label, roles, mode, strictOk, enabled or the token
 * POST   /api/tool-servers/:id/refresh   read the tools again
 * DELETE /api/tool-servers/:id           disconnect it
 * Everything but reading is the owner's.
 */
export async function handleToolServers(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const match = path.match(/^\/api\/tool-servers(?:\/([0-9a-f-]{36})(\/refresh)?)?$/);
  if (!match) return null;
  const [id, action] = [match[1], match[2]];
  const method = request.method;
  if (!id && method === "GET") return json({ servers: (await rows(env, caller.tenantId)).map(toServer), limits: { servers: MAX_SERVERS, toolsPerRun: RUN_TOOLS }, keyStore: keyStoreConfigured(env) });
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner verbindet Werkzeug-Server." }, 403);
  const one = async () => (id ? env.DB.prepare(`SELECT ${COLUMNS} FROM tool_servers WHERE tenant_id = ? AND id = ?`).bind(caller.tenantId, id).first<Row>() : null);

  if (!id && method === "POST") {
    const input = await body(request);
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!NAME.test(name)) return json({ error: "Kurzname: 2 bis 20 Zeichen, Kleinbuchstaben und Ziffern, beginnt mit einem Buchstaben. Er steht im Namen jedes Werkzeugs." }, 400);
    const address = safeMcpUrl(typeof input.url === "string" ? input.url : "");
    if ("error" in address) return json({ error: address.error }, 400);
    const chosen = settings({ label: input.label ?? name, agents: input.agents ?? [], mode: input.mode ?? "ask", strictOk: input.strictOk ?? false });
    if (typeof chosen === "string") return json({ error: chosen }, 400);
    const token = typeof input.token === "string" ? input.token.trim() : "";
    if (token.length > 4_000) return json({ error: "Der Token ist zu lang." }, 400);
    if (token && !keyStoreConfigured(env)) return json({ error: "Die Schlüsselablage ist nicht eingerichtet (PROVIDER_KEYS_SECRET fehlt); ein Token lässt sich nicht sicher speichern." }, 503);
    const existing = await rows(env, caller.tenantId);
    if (existing.length >= MAX_SERVERS) return json({ error: `Höchstens ${MAX_SERVERS} Server; trenne zuerst einen.` }, 400);
    if (existing.some((row) => row.name === name)) return json({ error: "Diesen Kurznamen gibt es schon." }, 409);
    const newId = crypto.randomUUID();
    const sealed = token ? await encryptSecret(env, caller.tenantId, `tool-server:${newId}`, token) : null;
    await env.DB.prepare(
      "INSERT INTO tool_servers (id, tenant_id, name, label, url, token_ciphertext, token_iv, agents, mode, strict_ok, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(newId, caller.tenantId, name, chosen.label ?? name, address.url, sealed?.ciphertext ?? null, sealed?.iv ?? null, JSON.stringify(chosen.agents ?? []), chosen.mode ?? "ask", chosen.strictOk ? 1 : 0, caller.actor).run();
    const created = (await env.DB.prepare(`SELECT ${COLUMNS} FROM tool_servers WHERE tenant_id = ? AND id = ?`).bind(caller.tenantId, newId).first<Row>())!;
    await refresh(env, caller.tenantId, created);
    await emit(env, { tenantId: caller.tenantId, type: "tool_server_changed", data: { change: "connected", serverId: newId, name, by: caller.actor } });
    return json(toServer((await env.DB.prepare(`SELECT ${COLUMNS} FROM tool_servers WHERE tenant_id = ? AND id = ?`).bind(caller.tenantId, newId).first<Row>())!), 201);
  }

  const row = await one();
  if (!row) return json({ error: "Server nicht gefunden." }, 404);
  if (action && method === "POST") {
    await refresh(env, caller.tenantId, row);
    return json(toServer((await one())!));
  }
  if (!action && method === "PUT") {
    const input = await body(request);
    const chosen = settings(input);
    if (typeof chosen === "string") return json({ error: chosen }, 400);
    let sealed: { ciphertext: string; iv: string } | null | undefined;
    if (typeof input.token === "string") {
      const token = input.token.trim();
      if (token.length > 4_000) return json({ error: "Der Token ist zu lang." }, 400);
      if (token && !keyStoreConfigured(env)) return json({ error: "Die Schlüsselablage ist nicht eingerichtet (PROVIDER_KEYS_SECRET fehlt)." }, 503);
      sealed = token ? await encryptSecret(env, caller.tenantId, `tool-server:${row.id}`, token) : null;
    }
    await env.DB.prepare(
      `UPDATE tool_servers SET label = ?, agents = ?, mode = ?, strict_ok = ?, enabled = ?, token_ciphertext = ?, token_iv = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?`,
    ).bind(
      chosen.label ?? row.label, JSON.stringify(chosen.agents ?? list<string>(row.agents)), chosen.mode ?? row.mode, (chosen.strictOk ?? row.strict_ok === 1) ? 1 : 0, (chosen.enabled ?? row.enabled === 1) ? 1 : 0,
      sealed === undefined ? row.token_ciphertext : (sealed?.ciphertext ?? null), sealed === undefined ? row.token_iv : (sealed?.iv ?? null), caller.tenantId, row.id,
    ).run();
    await emit(env, { tenantId: caller.tenantId, type: "tool_server_changed", data: { change: "changed", serverId: row.id, name: row.name, by: caller.actor } });
    return json(toServer((await one())!));
  }
  if (!action && method === "DELETE") {
    await env.DB.prepare("DELETE FROM tool_servers WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, row.id).run();
    await emit(env, { tenantId: caller.tenantId, type: "tool_server_changed", data: { change: "disconnected", serverId: row.id, name: row.name, by: caller.actor } });
    return json({ ok: true });
  }
  return json({ error: "Methode nicht erlaubt" }, 405);
}
