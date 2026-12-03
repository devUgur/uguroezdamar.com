import { z } from "zod";
import type { Caller } from "../auth.ts";
import { skillMarkdown } from "../core/skill.ts";
import type { Env } from "../env.ts";
import { tooManyAttempts } from "../nodes/routes.ts";
import { PROFILE_IDS } from "../profiles/catalog.ts";
import { SKILLS } from "../skills/catalog.ts";
import { handleInitiatives } from "../work/initiatives.ts";
import { planOf } from "../work/plan.ts";
import { mcpCaller } from "./tokens.ts";

/**
 * The platform as an MCP server (ADR 0058, B6), for Claude Code and Claude Desktop on the owner's devices: talk to
 * Claude there, and initiatives, questions and plans arise here. Streamable HTTP without a stream (every answer is one
 * JSON body), stateless, JSON-RPC 2.0 after MCP 2025-11-25. Each tool calls the same handler the Office calls, so the
 * rules live once. Approving, cancelling and publishing a plan stay in the Office: a device may prepare, Ugur decides.
 */
export const MCP_VERSION = "2025-11-25";
const VERSIONS = [MCP_VERSION, "2025-06-18", "2025-03-26"];
const MAX_BODY = 64_000;

const INSTRUCTIONS =
  "Plattform von uguroezdamar.com: Projekte, Vorhaben und Pläne der Agenten. Ein Vorhaben startet die Planung im Hintergrund (Eingang, dann Planung); Rückfragen beantwortest du mit questions_answer, den Plan liest du mit plan_get. Freigeben tut Ugur im Office.";

interface McpTool<Input extends z.ZodType> {
  name: string;
  title: string;
  description: string;
  input: Input;
  readOnly: boolean;
  run(args: z.output<Input>, env: Env, caller: Caller): Promise<unknown>;
}
const tool = <Input extends z.ZodType>(definition: McpTool<Input>) => definition as unknown as McpTool<z.ZodType>;

const id = () => z.string().regex(/^[0-9a-f-]{36}$/, "eine ID aus initiatives_status");

/** Calls a route of the initiatives as the device's caller; an error of the route becomes the tool's error. */
async function initiatives(env: Env, caller: Caller, path: string, init: { method: "GET" | "POST"; body?: unknown; query?: string } = { method: "GET" }): Promise<unknown> {
  const request = new Request(`https://mcp.local${path}${init.query ?? ""}`, { method: init.method, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body), headers: { "content-type": "application/json" } }) });
  const response = await handleInitiatives(request, env, caller, path);
  if (!response) throw new McpToolError("Unbekannter Aufruf.");
  const body = (await response.json()) as { error?: string };
  if (!response.ok) throw new McpToolError(body.error ?? `Fehler ${response.status}`);
  return body;
}

export class McpToolError extends Error {}

export const MCP_TOOLS = [
  tool({
    name: "projects_list",
    title: "Projekte",
    description: "Die aktiven Projekte mit Repository und Profil (Typ, Phase, Versionierung).",
    input: z.object({}),
    readOnly: true,
    async run(_, env, caller) {
      const { results } = await env.DB.prepare("SELECT id, name, repo, profile, stage, versioning, placement FROM projects WHERE tenant_id = ? AND status = 'active' ORDER BY name")
        .bind(caller.tenantId).all();
      return results;
    },
  }),
  tool({
    name: "initiative_start",
    title: "Vorhaben starten",
    description: `Startet ein Vorhaben: Der Assistent nimmt den Wunsch auf, der Planer plant Epics, Tickets und Sprints. Der Wunsch in Ugurs Worten, mit Ziel und was schon feststeht; Projekttypen: ${PROFILE_IDS.join(", ")}.`,
    input: z.object({ projectId: z.string().min(1).max(60), title: z.string().trim().min(3).max(200), brief: z.string().trim().min(10).max(20_000) }),
    readOnly: false,
    run: (args, env, caller) => initiatives(env, caller, "/api/initiatives", { method: "POST", body: args }),
  }),
  tool({
    name: "initiatives_status",
    title: "Stand der Vorhaben",
    description: "Vorhaben eines Projekts mit Stand der Planung, offenen Rückfragen (mit ID, Art, Antworten zum Wählen und Vorschlag) und Umfang des Backlogs.",
    input: z.object({ projectId: z.string().min(1).max(60).optional() }),
    readOnly: true,
    async run(args, env, caller) {
      const list = (await initiatives(env, caller, "/api/initiatives", { method: "GET", query: args.projectId ? `?project=${encodeURIComponent(args.projectId)}` : "" })) as Record<string, unknown>[];
      // The artifacts are long; the plan has its own tool.
      return list.map(({ artifacts: _artifacts, ...rest }) => rest);
    },
  }),
  tool({
    name: "plan_get",
    title: "Plan lesen",
    description: "Der Plan eines Vorhabens: Sprints in Reihenfolge mit Ziel und Tickets, Tickets ohne Sprint und Ugurs Änderungswünsche.",
    input: z.object({ initiativeId: id() }),
    readOnly: true,
    async run(args, env, caller) {
      const found = await env.DB.prepare("SELECT 1 FROM tasks WHERE tenant_id = ? AND id = ? AND kind = 'initiative'").bind(caller.tenantId, args.initiativeId).first();
      if (!found) throw new McpToolError("Vorhaben nicht gefunden.");
      return planOf(env, caller.tenantId, args.initiativeId);
    },
  }),
  tool({
    name: "questions_answer",
    title: "Rückfragen beantworten",
    description: "Beantwortet Rückfragen eines Vorhabens. Sind alle beantwortet, läuft der Schritt mit den Antworten weiter. Nur mit Ugurs Antworten, nie mit eigenen Annahmen.",
    input: z.object({ initiativeId: id(), answers: z.array(z.object({ id: id(), answer: z.string().trim().min(1).max(4_000) })).min(1).max(10) }),
    readOnly: false,
    run: (args, env, caller) => initiatives(env, caller, `/api/initiatives/${args.initiativeId}/answers`, { method: "POST", body: { answers: args.answers } }),
  }),
  tool({
    name: "plan_revise",
    title: "Plan ändern lassen",
    description: "Schickt einen Plan, der auf Freigabe wartet, mit Ugurs Änderungswünschen zurück in die Planung.",
    input: z.object({ initiativeId: id(), changes: z.string().trim().min(10).max(4_000) }),
    readOnly: false,
    run: (args, env, caller) => initiatives(env, caller, `/api/initiatives/${args.initiativeId}/revise`, { method: "POST", body: { changes: args.changes } }),
  }),
  tool({
    name: "skill_get",
    title: "Skill der Plattform",
    description: "Die Regeln der Agenten als SKILL.md (Agent Skills). Ohne id die Liste mit Beschreibung.",
    input: z.object({ id: z.string().max(64).optional() }),
    readOnly: true,
    async run(args) {
      if (!args.id) return SKILLS.map((skill) => ({ id: skill.id, description: skill.description }));
      const skill = SKILLS.find((entry) => entry.id === args.id);
      if (!skill) throw new McpToolError(`Unbekannter Skill. Vorhanden: ${SKILLS.map((entry) => entry.id).join(", ")}`);
      return skillMarkdown(skill);
    },
  }),
];

type JsonRpc = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };

const reply = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const failure = (rpcId: unknown, code: number, message: string, status = 200) => reply({ jsonrpc: "2.0", id: rpcId ?? null, error: { code, message } }, status);

/** The JSON Schema of a tool's input, as tools/list announces it. */
function inputSchema(input: z.ZodType): Record<string, unknown> {
  const { $schema: _schema, ...schema } = z.toJSONSchema(input) as Record<string, unknown>;
  return schema;
}

export async function handleMcp(request: Request, env: Env): Promise<Response> {
  // No stream to open and no session to end: everything is one request and one answer.
  if (request.method !== "POST") return reply({ error: "Nur POST." }, 405, { allow: "POST" });
  // DNS rebinding (MCP transport, security warning): a browser page may not talk to this server.
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return reply({ error: "Origin nicht erlaubt." }, 403);

  const caller = await mcpCaller(env, request);
  if (!caller) {
    if (await tooManyAttempts(request, env)) return reply({ error: "Zu viele Versuche." }, 429);
    return reply({ error: "Token fehlt oder ist widerrufen." }, 401, { "www-authenticate": 'Bearer realm="ugur-mcp"' });
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return failure(null, -32600, "Anfrage zu groß.", 413);
  const text = await request.text();
  if (text.length > MAX_BODY) return failure(null, -32600, "Anfrage zu groß.", 413);
  let message: JsonRpc;
  try {
    message = JSON.parse(text) as JsonRpc;
  } catch {
    return failure(null, -32700, "Kein gültiges JSON.", 400);
  }
  // Batches were removed from the protocol in 2025-06-18.
  if (!message || typeof message !== "object" || Array.isArray(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return failure(null, -32600, "Keine JSON-RPC-2.0-Anfrage.", 400);
  }
  // A notification or a client's answer gets no reply.
  if (message.id === undefined || message.id === null) return reply(null, 202);
  return reply(await dispatch(message as JsonRpc & { method: string }, env, caller));
}

async function dispatch(message: JsonRpc & { method: string }, env: Env, caller: Caller): Promise<unknown> {
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: message.id, result });
  const params = (message.params && typeof message.params === "object" ? message.params : {}) as Record<string, unknown>;
  switch (message.method) {
    case "initialize": {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : MCP_VERSION;
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : MCP_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "uguroezdamar-platform", title: "uguroezdamar.com Agenten", version: "1.0.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({
        tools: MCP_TOOLS.map((entry) => ({
          name: entry.name,
          title: entry.title,
          description: entry.description,
          inputSchema: inputSchema(entry.input),
          annotations: { readOnlyHint: entry.readOnly, destructiveHint: false, idempotentHint: entry.readOnly, openWorldHint: false },
        })),
      });
    case "tools/call": {
      const entry = MCP_TOOLS.find((candidate) => candidate.name === params.name);
      if (!entry) return { jsonrpc: "2.0", id: message.id, error: { code: -32602, message: `Unbekanntes Werkzeug: ${String(params.name)}` } };
      // Input errors are the tool's result, so the model can correct itself (SEP-1303).
      const parsed = entry.input.safeParse(params.arguments ?? {});
      if (!parsed.success) return ok(toolError(parsed.error.issues.slice(0, 6).map((issue) => `${issue.path.join(".") || "Eingabe"}: ${issue.message}`).join("\n")));
      try {
        const result = await entry.run(parsed.data, env, caller);
        return ok({ content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result) }], ...(typeof result === "string" ? {} : { structuredContent: Array.isArray(result) ? { items: result } : result }) });
      } catch (error) {
        if (error instanceof McpToolError) return ok(toolError(error.message));
        console.error("mcp tool failed", entry.name, error);
        return ok(toolError("Interner Fehler; Ursache steht im Log der Plattform."));
      }
    }
    default:
      return { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `Methode nicht unterstützt: ${message.method}` } };
  }
}

const toolError = (text: string) => ({ content: [{ type: "text", text }], isError: true });
