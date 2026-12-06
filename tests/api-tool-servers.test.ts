import { afterEach, describe, expect, it, vi } from "vitest";
import { callMcpTool, LEGACY_VERSION, listMcpTools, MAX_TOOLS, McpError, MODERN_VERSION, readTool, rpcAnswer, safeMcpUrl } from "../apps/api/src/mcp/client.ts";
import { runToolName, serverToolByName, serverToolsFor } from "../apps/api/src/mcp/servers.ts";
import { decide } from "../apps/api/src/policy/engine.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Audit of 02.12.2026, step 6: the platform uses the tools of remote MCP servers the owner connects. A fake server
 * stands in for both generations of the protocol; the rules of the platform (policy, data policy, budget) stay in force.
 */
const owner = { "x-portal-scopes": "organization:write" };
const TOOLS = [
  { name: "search_issues", title: "Suche", description: "Sucht Issues.", inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] }, annotations: { readOnlyHint: true } },
  { name: "create_issue", description: "Legt ein Issue an.", inputSchema: { type: "object", properties: { title: { type: "string" } } } },
];

interface Seen {
  headers: Record<string, string>;
  body: { method?: string; id?: number; params?: Record<string, unknown> };
}

/** A server of one generation: `modern` answers requests directly, `legacy` wants the handshake and a session. */
function server(era: "modern" | "legacy", seen: Seen[] = [], options: { sse?: boolean; token?: string } = {}) {
  const reply = (id: number | undefined, result: unknown, extra: Record<string, string> = {}) =>
    options.sse
      ? new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/progress" })}\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result })}\n\n`, { headers: { "content-type": "text/event-stream", ...extra } })
      : new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { headers: { "content-type": "application/json", ...extra } });
  return async (_url: string, init: RequestInit): Promise<Response> => {
    const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>).map(([key, value]) => [key.toLowerCase(), value]));
    const body = JSON.parse(String(init.body)) as Seen["body"];
    seen.push({ headers, body });
    if (options.token && headers.authorization !== `Bearer ${options.token}`) return new Response("no", { status: 401 });
    if (era === "legacy") {
      if (headers["mcp-method"]) return new Response("Bad Request", { status: 400 });
      if (body.method === "initialize") return reply(body.id, { protocolVersion: LEGACY_VERSION, capabilities: {}, serverInfo: { name: "alt" } }, { "mcp-session-id": "s-1" });
      if (headers["mcp-session-id"] !== "s-1") return new Response("no session", { status: 404 });
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    } else if (headers["mcp-protocol-version"] !== MODERN_VERSION || headers["mcp-method"] !== body.method) {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, error: { code: -32020, message: "header mismatch" } }), { status: 400, headers: { "content-type": "application/json" } });
    }
    if (body.method === "tools/list") return reply(body.id, { tools: TOOLS });
    if (body.method === "tools/call") {
      const { name, arguments: args } = body.params as { name: string; arguments: Record<string, unknown> };
      if (name === "create_issue" && !args.title) return reply(body.id, { content: [{ type: "text", text: "title fehlt" }], isError: true });
      return reply(body.id, { content: [{ type: "text", text: `ok ${name}` }, { type: "image", data: "x", mimeType: "image/png" }], structuredContent: { count: 2 } });
    }
    return new Response("?", { status: 400 });
  };
}

const context = (env: unknown, budget = new SubrequestBudget()) => ({ env: env as never, tenantId: "owner", agentId: "developer", projectId: "p", repo: "o/r", budget });

afterEach(() => vi.unstubAllGlobals());

describe("the MCP client", () => {
  it("talks to a modern server without a handshake, with the method and the name of the tool in headers", async () => {
    const seen: Seen[] = [];
    const listed = await listMcpTools({ url: "https://mcp.example/mcp" }, () => undefined, server("modern", seen));
    expect(listed).toMatchObject({ era: "modern", skipped: 0 });
    expect(listed.tools.map((tool) => [tool.name, tool.readOnly])).toEqual([["search_issues", true], ["create_issue", false]]);
    expect(listed.tools[0]!.description).toBe("Suche: Sucht Issues.");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.headers).toMatchObject({ "mcp-protocol-version": MODERN_VERSION, "mcp-method": "tools/list", accept: "application/json, text/event-stream" });

    const called = await callMcpTool({ url: "https://mcp.example/mcp", era: "modern" }, "search_issues", { q: "x" }, () => undefined, server("modern", seen));
    expect(called.result).toEqual({ text: "ok search_issues\n[image]", data: { count: 2 } });
    expect(seen.at(-1)!.headers["mcp-name"]).toBe("search_issues");
  });

  it("falls back to the handshake for an older server and keeps its session, also over server-sent events", async () => {
    const seen: Seen[] = [];
    let requests = 0;
    const listed = await listMcpTools({ url: "https://old.example/mcp", token: "t0k" }, () => void (requests += 1), server("legacy", seen, { sse: true, token: "t0k" }));
    expect(listed.era).toBe("legacy");
    expect(listed.tools).toHaveLength(2);
    // One refused modern request, then initialize, initialized, tools/list: every one counted for the budget.
    expect(seen.map((entry) => entry.body.method)).toEqual(["tools/list", "initialize", "notifications/initialized", "tools/list"]);
    expect(requests).toBe(4);
    expect(seen[3]!.headers).toMatchObject({ "mcp-session-id": "s-1", "mcp-protocol-version": LEGACY_VERSION, authorization: "Bearer t0k" });
    // Once known as legacy, no probe.
    seen.length = 0;
    await callMcpTool({ url: "https://old.example/mcp", token: "t0k", era: "legacy" }, "search_issues", { q: "x" }, () => undefined, server("legacy", seen, { token: "t0k" }));
    expect(seen.map((entry) => entry.body.method)).toEqual(["initialize", "notifications/initialized", "tools/call"]);
  });

  it("turns a failing tool, a refused sign-in and an unreachable server into errors with words", async () => {
    await expect(callMcpTool({ url: "https://mcp.example/mcp" }, "create_issue", {}, () => undefined, server("modern"))).rejects.toThrow("title fehlt");
    await expect(listMcpTools({ url: "https://mcp.example/mcp", token: "falsch" }, () => undefined, server("modern", [], { token: "richtig" }))).rejects.toThrow("lehnt die Anmeldung ab");
    await expect(listMcpTools({ url: "https://mcp.example/mcp" }, () => undefined, async () => { throw new Error("ECONNREFUSED"); })).rejects.toBeInstanceOf(McpError);
    // A modern server that refuses a modern request is an error, not a reason to try the old handshake.
    let asked = 0;
    await expect(listMcpTools({ url: "https://mcp.example/mcp", era: "modern" }, () => undefined, async () => { asked += 1; return new Response("kaputt", { status: 400 }); })).rejects.toBeInstanceOf(McpError);
    expect(asked).toBe(1);
  });

  it("reads only what it understands from a server", () => {
    expect(readTool({ name: "ok", inputSchema: { type: "object" } })).toMatchObject({ name: "ok", description: "ok", readOnly: false });
    expect(readTool({ name: "böse name", inputSchema: { type: "object" } })).toBeNull();
    expect(readTool({ name: "big", inputSchema: { type: "object", properties: { x: { description: "y".repeat(5_000) } } } })).toBeNull();
    // Read-only and destructive at once is not read-only.
    expect(readTool({ name: "x", annotations: { readOnlyHint: true, destructiveHint: true } })!.readOnly).toBe(false);
    expect(rpcAnswer('data: {"jsonrpc":"2.0","id":7,"result":{"a":1}}\n\n', "text/event-stream", 7)).toEqual({ jsonrpc: "2.0", id: 7, result: { a: 1 } });
    expect(rpcAnswer("kein json", "application/json", 1)).toBeNull();
    expect(MAX_TOOLS).toBeLessThanOrEqual(40);
  });

  it("accepts only an https address on the internet", () => {
    expect(safeMcpUrl(" https://mcp.example/mcp#x ")).toEqual({ url: "https://mcp.example/mcp" });
    for (const bad of ["http://mcp.example/mcp", "https://user:pw@mcp.example/", "https://localhost/mcp", "https://127.0.0.1/mcp", "https://192.168.1.5/mcp", "https://10.0.0.1/", "https://[::1]/mcp", "https://nas.local/mcp", "kein url"]) {
      expect(safeMcpUrl(bad), bad).toHaveProperty("error");
    }
  });
});

describe("tool servers of the platform", () => {
  async function connected(mode: "ask" | "read" = "ask") {
    const h = apiHarness({ PROVIDER_KEYS_SECRET: "x".repeat(40) });
    vi.stubGlobal("fetch", vi.fn(server("modern", [], { token: "geheimer-token" })));
    const created = await h.request("/api/tool-servers", { method: "POST", headers: owner, body: { name: "tracker", label: "Tracker", url: "https://mcp.example/mcp", token: "geheimer-token", agents: ["developer"], mode } });
    return { h, created };
  }

  it("connects a server, reads its tools at once and never shows or stores the token in clear", async () => {
    const { h, created } = await connected();
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: "tracker", hasToken: true, agents: ["developer"], mode: "ask", lastError: null });
    expect((created.body as { tools: unknown[] }).tools).toHaveLength(2);
    expect(JSON.stringify(created.body)).not.toContain("geheimer-token");
    const stored = await h.db.prepare("SELECT token_ciphertext FROM tool_servers").first<{ token_ciphertext: string }>();
    expect(stored!.token_ciphertext).not.toContain("geheimer-token");
    expect(JSON.stringify((await h.request("/api/tool-servers")).body)).not.toContain("geheimer-token");

    // Only the owner connects; names and addresses are checked before anything is asked of a server.
    expect((await h.request("/api/tool-servers", { method: "POST", body: { name: "x1", url: "https://a.example/" } })).status).toBe(403);
    expect((await h.request("/api/tool-servers", { method: "POST", headers: owner, body: { name: "Tracker!", url: "https://a.example/" } })).status).toBe(400);
    expect((await h.request("/api/tool-servers", { method: "POST", headers: owner, body: { name: "intern", url: "https://192.168.0.2/mcp" } })).status).toBe(400);
    expect((await h.request("/api/tool-servers", { method: "POST", headers: owner, body: { name: "tracker", url: "https://b.example/mcp" } })).status).toBe(409);
    expect((await h.request("/api/tool-servers", { method: "POST", headers: owner, body: { name: "zwei", url: "https://b.example/mcp", agents: ["niemand"] } })).status).toBe(400);
  });

  it("gives the tools only to the roles named, and every call of a foreign tool waits for the owner", async () => {
    const { h } = await connected();
    expect(await serverToolsFor(h.env, "owner", "chef", () => false)).toEqual([]);
    const tools = await serverToolsFor(h.env, "owner", "developer", () => false);
    expect(tools.map((tool) => tool.spec.name)).toEqual(["mcp_tracker_search_issues", "mcp_tracker_create_issue"]);
    expect(tools[0]!.spec.description).toBe("Tracker: Suche: Sucht Issues.");
    // Mode "ask": even the tool the server calls read-only counts as writing, and an uncatalogued writing tool always asks.
    for (const tool of tools) {
      expect(tool.requiresApproval).toBe(true);
      expect(decide({ tool: tool.spec.name, args: {}, writes: true, needsProject: false, repo: "o/r", level: "max" }).decision).toBe("approve");
    }
    // The approved call finds the tool again by its name and reaches the server with the stored token.
    const approved = await serverToolByName(h.env, "owner", "mcp_tracker_search_issues");
    const budget = new SubrequestBudget(5);
    expect(await approved!.run({ q: "x" }, context(h.env, budget))).toMatchObject({ text: "ok search_issues\n[image]" });
    expect(budget.spent).toBe(1);
    expect(await serverToolByName(h.env, "owner", "mcp_tracker_gibt_es_nicht")).toBeUndefined();
    expect(runToolName("tracker", "a.b/c")).toBe("mcp_tracker_a_b_c");
  });

  it("lets read-only tools run alone only where the owner trusts what the server says", async () => {
    const { h } = await connected("read");
    const [search, create] = await serverToolsFor(h.env, "owner", "developer", () => false);
    expect(search!.requiresApproval).toBeUndefined();
    expect(decide({ tool: search!.spec.name, args: {}, writes: false, needsProject: false, repo: "o/r", level: "manual" }).decision).toBe("allow");
    expect(create!.requiresApproval).toBe(true);
  });

  it("keeps the content of a strict project away from a server that is not allowed there", async () => {
    const { h } = await connected();
    expect(await serverToolsFor(h.env, "owner", "developer", () => true)).toEqual([]);
    // Offered while the conversation was open, private content read since: the call is refused.
    let strict = false;
    const [tool] = await serverToolsFor(h.env, "owner", "developer", () => strict);
    strict = true;
    await expect(tool!.run({ q: "x" }, context(h.env))).rejects.toThrow("strenger Datenrichtlinie");
  });

  it("is changed, refreshed and disconnected by the owner", async () => {
    const { h, created } = await connected();
    const { id } = created.body as { id: string };
    const changed = await h.request(`/api/tool-servers/${id}`, { method: "PUT", headers: owner, body: { agents: ["developer", "chef"], strictOk: true, enabled: false } });
    expect(changed.body).toMatchObject({ agents: ["developer", "chef"], strictOk: true, enabled: false, hasToken: true });
    // Switched off: nobody gets its tools.
    expect(await serverToolsFor(h.env, "owner", "developer", () => false)).toEqual([]);
    await h.request(`/api/tool-servers/${id}`, { method: "PUT", headers: owner, body: { enabled: true } });
    // Allowed in strict projects now.
    expect(await serverToolsFor(h.env, "owner", "developer", () => true)).toHaveLength(2);

    // The server stops answering: the last known tools stay, the reason is shown.
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const refreshed = await h.request(`/api/tool-servers/${id}/refresh`, { method: "POST", headers: owner });
    expect((refreshed.body as { lastError: string }).lastError).toContain("nicht erreichbar");
    expect((refreshed.body as { tools: unknown[] }).tools).toHaveLength(2);

    expect((await h.request(`/api/tool-servers/${id}`, { method: "DELETE" })).status).toBe(403);
    expect((await h.request(`/api/tool-servers/${id}`, { method: "DELETE", headers: owner })).status).toBe(200);
    expect(((await h.request("/api/tool-servers")).body as { servers: unknown[] }).servers).toEqual([]);
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'tool_server_changed'").first()).toMatchObject({ n: 4 });
  });
});
