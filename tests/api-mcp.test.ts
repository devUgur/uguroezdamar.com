import { describe, expect, it } from "vitest";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import type { Env } from "../apps/api/src/env.ts";
import { MCP_TOOLS, MCP_VERSION } from "../apps/api/src/mcp/server.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0058, B6: the platform as an MCP server for Claude Code and Claude Desktop, one revocable token per device. */
const OWNER = { "x-portal-scopes": "providers:write" };

function setup() {
  const h = apiHarness({ AGENTS: { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined }) } });
  let next = 1;
  const rpc = async (token: string | null, method: string, params?: unknown, extra: Record<string, string> = {}) =>
    h.request("/api/mcp", {
      method: "POST",
      auth: false,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), accept: "application/json, text/event-stream", ...extra },
      body: { jsonrpc: "2.0", id: next++, method, ...(params === undefined ? {} : { params }) },
    });
  const call = async (token: string, name: string, args: unknown) => {
    const response = await rpc(token, "tools/call", { name, arguments: args });
    const result = (response.body as { result: { content: { text: string }[]; isError?: boolean } }).result;
    return { error: Boolean(result.isError), text: result.content[0]!.text };
  };
  return { ...h, rpc, call };
}

async function device(h: ReturnType<typeof setup>, name = "Laptop · Claude Code") {
  const created = await h.request("/api/mcp/devices", { method: "POST", headers: OWNER, body: { name } });
  expect(created.status).toBe(201);
  return created.body as { device: { id: string; name: string }; token: string };
}

describe("MCP devices", () => {
  it("are added and revoked only by the owner; a token is shown once and stored as its hash", async () => {
    const h = setup();
    expect((await h.request("/api/mcp/devices", { method: "POST", body: { name: "Laptop" } })).status).toBe(403);
    const { device: added, token } = await device(h);
    expect(token).toMatch(/^ugmcp_[0-9a-f]{64}$/);
    const listed = (await h.request("/api/mcp/devices", { headers: OWNER })).body as Record<string, unknown>[];
    expect(listed).toEqual([{ id: added.id, name: "Laptop · Claude Code", createdAt: expect.any(Number), lastUsedAt: null }]);
    const stored = await h.db.prepare("SELECT token_hash FROM mcp_tokens").first<{ token_hash: string }>();
    expect(stored?.token_hash).not.toContain(token.slice(6));
    expect((await h.request("/api/mcp/devices", { method: "POST", headers: OWNER, body: { name: "<script>" } })).status).toBe(400);

    expect((await h.rpc(token, "ping")).status).toBe(200);
    expect((await h.request(`/api/mcp/devices/${added.id}`, { method: "DELETE", headers: OWNER })).status).toBe(200);
    expect((await h.rpc(token, "ping")).status).toBe(401);
  });
});

describe("the MCP server", () => {
  it("refuses requests without a valid token, from a browser page and outside JSON-RPC", async () => {
    const h = setup();
    const { token } = await device(h);
    const missing = await h.rpc(null, "ping");
    expect(missing.status).toBe(401);
    expect((await h.rpc(`ugmcp_${"0".repeat(64)}`, "ping")).status).toBe(401);
    // The portal's service token is no device token.
    expect((await h.request("/api/mcp", { method: "POST", body: { jsonrpc: "2.0", id: 1, method: "ping" } })).status).toBe(401);
    expect((await h.rpc(token, "ping", undefined, { origin: "https://evil.example" })).status).toBe(403);
    expect((await h.request("/api/mcp", { method: "GET", auth: false, headers: { authorization: `Bearer ${token}` } })).status).toBe(405);
    expect((await h.request("/api/mcp", { method: "POST", auth: false, headers: { authorization: `Bearer ${token}` }, raw: "[1,2]" })).status).toBe(400);
    // A notification gets no answer.
    expect((await h.request("/api/mcp", { method: "POST", auth: false, headers: { authorization: `Bearer ${token}` }, body: { jsonrpc: "2.0", method: "notifications/initialized" } })).status).toBe(202);
  });

  it("introduces itself and lists its tools with schemas; approving stays in the Office", async () => {
    const h = setup();
    const { token } = await device(h);
    const init = (await h.rpc(token, "initialize", { protocolVersion: MCP_VERSION, capabilities: {}, clientInfo: { name: "claude-code", version: "2" } })).body as { result: Record<string, unknown> };
    expect(init.result).toMatchObject({ protocolVersion: MCP_VERSION, capabilities: { tools: {} }, serverInfo: { name: "uguroezdamar-platform" } });
    expect(((await h.rpc(token, "initialize", { protocolVersion: "1999-01-01" })).body as { result: { protocolVersion: string } }).result.protocolVersion).toBe(MCP_VERSION);
    const tools = ((await h.rpc(token, "tools/list")).body as { result: { tools: { name: string; inputSchema: { type: string } }[] } }).result.tools;
    expect(tools.map((entry) => entry.name)).toEqual(MCP_TOOLS.map((entry) => entry.name));
    expect(tools.every((entry) => entry.inputSchema.type === "object")).toBe(true);
    expect(tools.map((entry) => entry.name).some((name) => /approve|publish|cancel/.test(name))).toBe(false);
    expect(((await h.rpc(token, "resources/list")).body as { error: { code: number } }).error.code).toBe(-32601);
  });

  it("starts an initiative, answers its questions and reads its plan, as the Office would", async () => {
    const h = setup();
    const { token } = await device(h);
    expect(JSON.parse((await h.call(token, "projects_list", {})).text)).toEqual(expect.arrayContaining([expect.objectContaining({ id: "uguroezdamar" })]));
    // An input error is the tool's result, so the model can fix it (SEP-1303).
    expect(await h.call(token, "initiative_start", { projectId: "uguroezdamar", title: "x" })).toMatchObject({ error: true, text: expect.stringMatching(/title|brief/) });

    const started = await h.call(token, "initiative_start", { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihre Projekte sehen können." });
    expect(started.error).toBe(false);
    const { initiativeId } = JSON.parse(started.text) as { initiativeId: string };
    const creator = await h.db.prepare("SELECT created_by FROM tasks WHERE id = ?").bind(initiativeId).first<{ created_by: string }>();
    expect(creator?.created_by).toBe("mcp:Laptop · Claude Code");

    // Intake asks; the device answers with Ugur's words, and the step runs again.
    await h.db.prepare("INSERT INTO owner_questions (id, tenant_id, initiative_id, question, proposal, asked_by) VALUES (?, 'owner', ?, ?, ?, 'chef')").bind("11111111-1111-4111-8111-111111111111", initiativeId, "Welche Anmeldung?", "E-Mail-Link").run();
    const step = await h.db.prepare("SELECT thread_id FROM workflow_steps WHERE status = 'running'").first<{ thread_id: string }>();
    await stepFinished(h.env as Env, { tenantId: "owner", threadId: step!.thread_id, outcome: "done", output: "Ziel.\nÜbergabe:\n- eine Frage offen" });
    const status = JSON.parse((await h.call(token, "initiatives_status", { projectId: "uguroezdamar" })).text) as { id: string; questions: { id: string }[] }[];
    expect(status[0]).toMatchObject({ id: initiativeId, questions: [{ id: "11111111-1111-4111-8111-111111111111" }] });
    expect(status[0]).not.toHaveProperty("artifacts");
    const answered = await h.call(token, "questions_answer", { initiativeId, answers: [{ id: "11111111-1111-4111-8111-111111111111", answer: "E-Mail-Link" }] });
    expect(JSON.parse(answered.text)).toEqual({ ok: true, open: 0 });

    expect(JSON.parse((await h.call(token, "plan_get", { initiativeId })).text)).toMatchObject({ sprints: [], unplanned: [] });
    expect(await h.call(token, "plan_get", { initiativeId: "22222222-2222-4222-8222-222222222222" })).toEqual({ error: true, text: "Vorhaben nicht gefunden." });
    expect((await h.call(token, "skill_get", { id: "backlog-slicing" })).text).toMatch(/^---\nname: backlog-slicing/);
  });
});
