/**
 * A minimal Model Context Protocol client (audit of 02.12.2026, step 6): it lists and calls the tools of a remote
 * server over Streamable HTTP, and nothing else. No prompts, no resources, no sampling, no server-to-client requests.
 *
 * Two generations of servers exist. The revision of 2026-07-28 is stateless: every request carries its protocol
 * version and its method in headers, and there is no handshake. Older servers (2025-06-18 and before) want
 * `initialize`, answer with a session id and expect it on every later request. As the specification asks, a modern
 * request is tried first; when the server refuses it in a way that is not a modern error, the legacy handshake follows.
 * The era a server turned out to be is returned, so the caller can store it and skip the probe next time.
 *
 * Everything a server sends is a stranger's text: sizes are capped, names are checked, and what a tool claims about
 * itself (read-only) is a hint the caller decides to trust or not.
 */
export const MODERN_VERSION = "2026-07-28";
export const LEGACY_VERSION = "2025-06-18";
const CLIENT = { name: "uguroezdamar-office", version: "1" };
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 1_000_000;
const MAX_PAGES = 5;
export const MAX_TOOLS = 40;
const MAX_SCHEMA_CHARS = 4_000;
/** Error codes of the modern revision that mean "I am modern, but not like that" (no fallback to the handshake). */
const MODERN_ERRORS = new Set([-32020, -32022]);

export type McpEra = "modern" | "legacy";

export interface McpEndpoint {
  url: string;
  token?: string | null;
  /** What the server turned out to be the last time; null: probe. */
  era?: McpEra | null;
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The server says this tool changes nothing. A hint, not a fact. */
  readOnly: boolean;
}

export class McpError extends Error {}

/** Called right before every HTTP request, so the caller's subrequest budget counts them. */
export type BeforeRequest = () => void;
type Fetch = (input: string, init: RequestInit) => Promise<Response>;

interface RpcResult {
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
}

/**
 * The address of a server as the owner typed it, or why it is refused. Only https, no credentials in the address, and
 * no name that points at this machine or a private network: a server is somebody else's computer on the internet.
 */
export function safeMcpUrl(value: string): { url: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return { error: "Das ist keine Adresse." };
  }
  if (url.protocol !== "https:") return { error: "Nur https-Adressen." };
  if (url.username || url.password) return { error: "Keine Zugangsdaten in der Adresse; der Token hat ein eigenes Feld." };
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const privateV4 = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || privateV4.test(host) || host === "::1" || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe80:/.test(host)) {
    return { error: "Adressen dieses Rechners oder eines privaten Netzes sind nicht erlaubt." };
  }
  url.hash = "";
  return { url: url.toString() };
}

async function readBody(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new McpError("Die Antwort des Servers ist größer als 1 MB.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/** The JSON-RPC answer to request `id` in a body that is one JSON object or a stream of server-sent events. */
export function rpcAnswer(body: string, contentType: string, id: number): RpcResult | null {
  const messages: unknown[] = [];
  if (contentType.includes("text/event-stream")) {
    // One event per blank-line-separated block; its data lines joined are one JSON-RPC message.
    for (const block of body.replace(/\r\n/g, "\n").split("\n\n")) {
      const data = block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /, "")).join("\n");
      if (!data) continue;
      try {
        messages.push(JSON.parse(data));
      } catch {
        // Not a message.
      }
    }
  } else {
    try {
      messages.push(JSON.parse(body));
    } catch {
      return null;
    }
  }
  const found = messages.find((message) => message && typeof message === "object" && (message as { id?: unknown }).id === id);
  return (found as RpcResult | undefined) ?? null;
}

interface Posted {
  status: number;
  answer: RpcResult | null;
  session: string | null;
}

async function post(fetcher: Fetch, before: BeforeRequest, endpoint: McpEndpoint, headers: Record<string, string>, message: Record<string, unknown>): Promise<Posted> {
  before();
  let response: Response;
  try {
    response = await fetcher(endpoint.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...(endpoint.token ? { authorization: `Bearer ${endpoint.token}` } : {}), ...headers },
      body: JSON.stringify(message),
    });
  } catch (error) {
    throw new McpError(`Der Server ist nicht erreichbar: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status === 401 || response.status === 403) throw new McpError(`Der Server lehnt die Anmeldung ab (${response.status}). Token prüfen.`);
  const body = await readBody(response);
  const id = typeof message.id === "number" ? message.id : -1;
  return { status: response.status, answer: id < 0 ? null : rpcAnswer(body, response.headers.get("content-type") ?? "", id), session: response.headers.get("mcp-session-id") };
}

function resultOf(posted: Posted, method: string): Record<string, unknown> {
  if (posted.answer?.error) throw new McpError(`${method}: ${String(posted.answer.error.message ?? "Fehler").slice(0, 300)}`);
  if (posted.status >= 400 || !posted.answer?.result) throw new McpError(`${method}: der Server antwortet mit ${posted.status} ohne Ergebnis.`);
  return posted.answer.result;
}

async function modern(fetcher: Fetch, before: BeforeRequest, endpoint: McpEndpoint, method: string, params: Record<string, unknown>): Promise<Posted> {
  const name = typeof params.name === "string" ? params.name : null;
  // A name that is not plain ASCII travels base64-encoded, as the revision defines.
  const header: Record<string, string> = name === null ? {} : { "mcp-name": /^[\x20-\x7e]+$/.test(name) ? name : `=?base64?${btoa(String.fromCharCode(...new TextEncoder().encode(name)))}?=` };
  return post(fetcher, before, endpoint, { "mcp-protocol-version": MODERN_VERSION, "mcp-method": method, ...header }, {
    jsonrpc: "2.0",
    id: 1,
    method,
    params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": MODERN_VERSION, "io.modelcontextprotocol/clientInfo": CLIENT, "io.modelcontextprotocol/clientCapabilities": {} } },
  });
}

async function legacy(fetcher: Fetch, before: BeforeRequest, endpoint: McpEndpoint, method: string, params: Record<string, unknown>): Promise<Posted> {
  const hello = await post(fetcher, before, endpoint, {}, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: LEGACY_VERSION, capabilities: {}, clientInfo: CLIENT } });
  const version = String(resultOf(hello, "initialize").protocolVersion ?? LEGACY_VERSION).slice(0, 20);
  const session = { "mcp-protocol-version": version, ...(hello.session ? { "mcp-session-id": hello.session } : {}) };
  await post(fetcher, before, endpoint, session, { jsonrpc: "2.0", method: "notifications/initialized" });
  return post(fetcher, before, endpoint, session, { jsonrpc: "2.0", id: 2, method, params });
}

/** One request, in the server's era; probes it when unknown. */
async function rpc(fetcher: Fetch, before: BeforeRequest, endpoint: McpEndpoint, method: string, params: Record<string, unknown>): Promise<{ result: Record<string, unknown>; era: McpEra }> {
  if (endpoint.era === "legacy") return { result: resultOf(await legacy(fetcher, before, endpoint, method, params), method), era: "legacy" };
  const first = await modern(fetcher, before, endpoint, method, params);
  const refused = [400, 404, 405].includes(first.status) && !MODERN_ERRORS.has(Number(first.answer?.error?.code));
  // A server that was modern last time and refuses now is an error to see, not a reason to change eras silently.
  if (!refused || endpoint.era === "modern") return { result: resultOf(first, method), era: "modern" };
  return { result: resultOf(await legacy(fetcher, before, endpoint, method, params), method), era: "legacy" };
}

/** A tool as the server lists it, or null for one this client will not offer. */
export function readTool(value: unknown): McpTool | null {
  if (!value || typeof value !== "object") return null;
  const { name, description, title, inputSchema, annotations } = value as Record<string, unknown>;
  if (typeof name !== "string" || !/^[A-Za-z0-9_.-]{1,80}$/.test(name)) return null;
  const schema = inputSchema && typeof inputSchema === "object" && !Array.isArray(inputSchema) ? (inputSchema as Record<string, unknown>) : { type: "object", properties: {} };
  if (schema.type !== "object" || JSON.stringify(schema).length > MAX_SCHEMA_CHARS) return null;
  const hints = annotations && typeof annotations === "object" ? (annotations as Record<string, unknown>) : {};
  const text = [typeof title === "string" ? title : null, typeof description === "string" ? description : null].filter(Boolean).join(": ");
  return { name, description: text.replace(/\s+/g, " ").trim().slice(0, 300) || name, inputSchema: schema, readOnly: hints.readOnlyHint === true && hints.destructiveHint !== true };
}

/** The tools of a server, at most MAX_TOOLS; those this client cannot offer are left out and counted. */
export async function listMcpTools(endpoint: McpEndpoint, before: BeforeRequest = () => undefined, fetcher: Fetch = fetch): Promise<{ tools: McpTool[]; skipped: number; era: McpEra }> {
  const tools: McpTool[] = [];
  let skipped = 0;
  let cursor: string | undefined;
  let era = endpoint.era ?? null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const answer = await rpc(fetcher, before, { ...endpoint, era }, "tools/list", cursor ? { cursor } : {});
    era = answer.era;
    for (const entry of Array.isArray(answer.result.tools) ? answer.result.tools : []) {
      const tool = readTool(entry);
      if (tool && tools.length < MAX_TOOLS && !tools.some((known) => known.name === tool.name)) tools.push(tool);
      else skipped += 1;
    }
    cursor = typeof answer.result.nextCursor === "string" && answer.result.nextCursor ? answer.result.nextCursor : undefined;
    if (!cursor) break;
  }
  return { tools, skipped, era: era ?? "modern" };
}

/**
 * Calls one tool. A tool that reports its own failure (`isError`) throws with its text, like any failing tool of the
 * platform; a result that asks for more input is not supported and says so.
 */
export async function callMcpTool(endpoint: McpEndpoint, name: string, args: Record<string, unknown>, before: BeforeRequest = () => undefined, fetcher: Fetch = fetch): Promise<{ result: unknown; era: McpEra }> {
  const { result, era } = await rpc(fetcher, before, endpoint, "tools/call", { name, arguments: args });
  if (result.resultType && result.resultType !== "complete") throw new McpError("Das Werkzeug verlangt eine Rückfrage; das unterstützt die Plattform noch nicht.");
  const text = (Array.isArray(result.content) ? result.content : [])
    .map((part: unknown) => {
      const { type, text: value } = (part && typeof part === "object" ? part : {}) as { type?: unknown; text?: unknown };
      return type === "text" && typeof value === "string" ? value : typeof type === "string" ? `[${type}]` : "";
    })
    .filter(Boolean)
    .join("\n");
  if (result.isError === true) throw new McpError(text.slice(0, 2_000) || "Das Werkzeug meldet einen Fehler.");
  return { result: result.structuredContent !== undefined ? { text, data: result.structuredContent } : { text }, era };
}
