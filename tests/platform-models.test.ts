import { afterEach, describe, expect, it, vi } from "vitest";
import { digest, sourceGrantKey } from "../apps/api/src/nodes/executor.ts";
import { findLocalSeat } from "../apps/api/src/nodes/implement.ts";
import { fromAnthropic, streamEvents, toAnthropic } from "../apps/api/src/nodes/model-gateway.ts";
import { placeImplementation } from "../apps/api/src/nodes/placement.ts";
import { pickCoder } from "../apps/api/src/nodes/port.ts";
import { recordQuotaUse } from "../apps/api/src/usage/coder-quota.ts";
import { recordModelCall } from "../apps/api/src/usage/ledger.ts";
import { jobSession } from "../tooling/cli/src/commands/node-implement.ts";
import { CODERS } from "../tooling/cli/src/coders/registry.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * The platform's models on the owner's machines (dauerbetrieb-plan.md, D1 and D2): when a machine's plans are held
 * back, Claude Code in its container works on with the platform's router through a gateway that only the job's own
 * token opens. Placement, the gateway and the free seat's reason run for real; providers are stubbed.
 */

const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const JOB = "0b7c1f4e-2a8d-4c6b-9e1f-3a5d7c9b1e2f";
const TOKEN = "a".repeat(64);
const OWNER = { "x-portal-scopes": "organization:write" };

afterEach(() => vi.unstubAllGlobals());

/** A machine on the Max plan; `coders` is what its agent offers, `env` what the API has (a key makes the router strong). */
async function machine(coders: string[], env: Record<string, unknown> = {}, clis: { id: string; desktopLogin: boolean }[] = []) {
  const h = apiHarness({ NODE_SESSIONS: { get: () => ({}) }, ...env });
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, model_policy, placement) VALUES ('rc', 'owner', 'Repoan', 'devUgur/Repoan-CLI', 'active', 'main', 'pr-only', 'open', 'local-only')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'rc', 'max')").run();
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'R', 'h', unixepoch() + 600, 'test')").run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'Ugur', 'k', 'online', ?, unixepoch(), 's1')")
    .bind(NODE, JSON.stringify({ containers: { available: true }, coders, jobs: ["implement", "ask"], accounts: [{ coder: "claude", label: "Max", mode: "subscription" }], clis }))
    .run();
  expect((await h.request("/api/usage/quota/policy", { method: "PUT", body: { reservePercent: 30, windowStartHour: 0, windowHours: 24, version: 0 }, headers: OWNER })).status).toBe(200);
  return h;
}

/** The plan has used 90 % of its five-hour window: tickets are held back. */
async function planFull(h: Awaited<ReturnType<typeof machine>>) {
  await recordQuotaUse(h.env, "owner", "claude", "Max", 9, 1_000);
  await h.db.prepare("UPDATE coder_quota SET session_ceiling = 10 WHERE coder = 'claude' AND account = 'Max'").run();
}

/** Anthropic's API, stubbed: every call answers with one tool call, and the calls are kept. */
function anthropic() {
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    calls.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    expect(String(input instanceof Request ? input.url : input)).toContain("api.anthropic.com");
    const message = { id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "text", text: "Ich lese die Datei." }, { type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "README.md" } }], stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 120, output_tokens: 30 } };
    // The platform's Anthropic adapter streams; the gateway's own event writer gives the same events Anthropic sends.
    const head = `event: message_start
data: ${JSON.stringify({ type: "message_start", message: { ...message, content: [], stop_reason: null, usage: { input_tokens: 120, output_tokens: 0 } } })}

`;
    return new Response(head + streamEvents(message as Parameters<typeof streamEvents>[0]), { status: 200, headers: { "content-type": "text/event-stream" } });
  }));
  return calls;
}

describe("the chain of a machine's accounts", () => {
  it("ends with the platform's models: after every plan, and also for a strict project", () => {
    expect(pickCoder(["platform", "claude"], { coder: null, strict: false })).toBe("claude");
    expect(pickCoder(["platform", "codex"], { coder: null, strict: false })).toBe("codex");
    expect(pickCoder(["platform"], { coder: null, strict: false })).toBe("platform");
    // The router applies the strict data policy itself, so a strict project may use it.
    expect(pickCoder(["zai", "platform"], { coder: null, strict: true })).toBe("platform");
  });

  it("keeps a machine working when its plan is held back: a project on machines only goes on with the platform's models", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    expect(await placeImplementation(h.env, "owner", "rc", null)).toMatchObject({ where: "local", seat: { nodeId: NODE, coder: "claude" } });
    await planFull(h);
    expect(await placeImplementation(h.env, "owner", "rc", null)).toMatchObject({ where: "local", seat: { nodeId: NODE, coder: "platform" } });
    // A question of the owner never goes to the gateway, which knows implementations only.
    expect(await findLocalSeat(h.env, "owner", "rc", { kind: "ask", klass: "P2" })).toMatchObject({ throttled: true });
  });

  it("lets the ticket wait, and says why, when no model of the platform is fit for the developer", async () => {
    const h = await machine(["claude", "platform"]);
    await planFull(h);
    expect(await placeImplementation(h.env, "owner", "rc", null)).toEqual({ where: "wait", cause: "quota", reason: expect.stringContaining("Die Plattform-Modelle erreichen für diese Rolle gerade kein ausreichend starkes Modell.") });
  });
});

describe("the gateway to the platform's models", () => {
  async function job(h: Awaited<ReturnType<typeof machine>>, coder = "platform") {
    await h.env.CONFIG.put(sourceGrantKey(JOB), JSON.stringify({ tenantId: "owner", nodeId: NODE, repo: "devUgur/Repoan-CLI", sha: "b".repeat(40), tokenHash: await digest(TOKEN) }));
    await h.env.CONFIG.put(`node-impl:${JOB}`, JSON.stringify({ tenantId: "owner", nodeId: NODE, coder, projectId: "rc", taskId: "t1", threadId: "th1", runId: "r1", repo: "devUgur/Repoan-CLI", branch: "agent/RC-9", title: "go.mod", agentId: "developer" }));
  }
  const ask = (h: Awaited<ReturnType<typeof machine>>, body: unknown, token = TOKEN, rest = "/v1/messages") =>
    h.request(`/api/nodes/jobs/${JOB}/model${rest}`, { method: "POST", auth: false, headers: { authorization: `Bearer ${token}` }, body });
  const request = {
    model: "claude-sonnet-5-5",
    max_tokens: 32_000,
    system: [{ type: "text", text: "Du bist Claude Code." }],
    tools: [{ name: "Read", description: "Liest eine Datei", input_schema: { $schema: "http://json-schema.org/draft-07/schema#", type: "object", properties: { file_path: { type: "string" } } } }, { type: "web_search_20250305", name: "web_search" }],
    messages: [{ role: "user", content: "Lies die README." }],
  };

  it("answers only the job's own token, only for the coder \"platform\", only while the job runs", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    expect((await ask(h, request)).status).toBe(404);
    await job(h, "claude");
    expect((await ask(h, request)).status).toBe(404);
    await job(h);
    expect((await ask(h, request, "c".repeat(64))).status).toBe(404);
    anthropic();
    expect((await ask(h, request)).status).toBe(200);
  });

  it("routes a turn of Claude Code with the developer's alias and floor, and books it in the ledger", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    await job(h);
    const calls = anthropic();
    const answer = await ask(h, request);
    expect(answer.body).toMatchObject({ type: "message", role: "assistant", model: "claude-sonnet-5-5", stop_reason: "tool_use", content: [{ type: "text", text: "Ich lese die Datei." }, { type: "tool_use", id: "toolu_1", name: "Read", input: { file_path: "README.md" } }], usage: { input_tokens: 120, output_tokens: 30 } });
    // The provider got the tool without the schema's own keyword, and no server tool it cannot run.
    expect((calls[0]!.tools as { name: string; input_schema: Record<string, unknown> }[]).map((tool) => tool.name)).toEqual(["Read"]);
    expect((calls[0]!.tools as { input_schema: Record<string, unknown> }[])[0]!.input_schema).not.toHaveProperty("$schema");
    const booked = await h.db.prepare("SELECT run_id, task_id, provider, status FROM model_calls").all<{ run_id: string; task_id: string; provider: string; status: string }>();
    expect(booked.results).toEqual([{ run_id: "r1", task_id: "t1", provider: "anthropic", status: "ok" }]);
    expect((await h.db.prepare("SELECT data FROM events WHERE type = 'model_result'").first<{ data: string }>())?.data).toContain('"via":"platform"');
    // Claude Code's estimate of its context.
    expect(((await ask(h, request, TOKEN, "/v1/messages/count_tokens")).body as { input_tokens: number }).input_tokens).toBeGreaterThan(0);
  });

  it("streams the answer as Anthropic's events", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    await job(h);
    anthropic();
    const text = String((await ask(h, { ...request, stream: true })).body);
    const names = [...text.matchAll(/^event: (\w+)$/gm)].map((match) => match[1]);
    expect(names).toEqual(["message_start", "content_block_start", "content_block_delta", "content_block_stop", "content_block_start", "content_block_delta", "content_block_stop", "message_delta", "message_stop"]);
    expect(text).toContain('"partial_json":"{\\"file_path\\":\\"README.md\\"}"');
    expect(text).toContain('"stop_reason":"tool_use"');
  });

  it("leaves the free models only once the developer's day is spent, and says so once per job", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    await job(h);
    await recordModelCall(h.env, { tenantId: "owner", agentId: "developer", projectId: "rc", provider: "deepseek", model: "deepseek-chat", status: "ok", costUsd: 120 });
    const hosts: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request) => {
      hosts.push(new URL(String(input instanceof Request ? input.url : input)).host);
      return new Response('{"error":"rate"}', { status: 429 });
    }));
    await ask(h, request);
    await ask(h, request);
    // Claude through the platform's key costs money: it is never asked while the day is spent.
    expect(hosts).not.toContain("api.anthropic.com");
    const notes = await h.db.prepare("SELECT data FROM events WHERE type = 'budget_free'").all<{ data: string }>();
    expect(notes.results).toHaveLength(1);
    expect(JSON.parse(notes.results[0]!.data)).toMatchObject({ scope: "agent", via: "platform" });
  });

  it("answers no call of a ticket that reached its own limit", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    await job(h);
    await recordModelCall(h.env, { tenantId: "owner", agentId: "developer", projectId: "rc", taskId: "t1", provider: "anthropic", model: "claude-sonnet-5-5", status: "ok", costUsd: 3 });
    const calls = anthropic();
    const answer = await ask(h, request);
    expect(answer.status).toBe(403);
    expect(answer.body).toMatchObject({ type: "error", error: { type: "permission_error", message: expect.stringContaining("Ticket") } });
    expect(calls).toHaveLength(0);
    expect(await h.db.prepare("SELECT type FROM events WHERE type = 'budget_blocked'").first()).not.toBeNull();
  });

  it("says \"overloaded\" when every model is only busy, so Claude Code waits and tries again", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    await job(h);
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"type":"error","error":{"type":"rate_limit_error"}}', { status: 429, headers: { "retry-after": "60" } })));
    const answer = await ask(h, request);
    expect(answer.status).toBe(529);
    expect(answer.body).toMatchObject({ type: "error", error: { type: "overloaded_error" } });
  });
});

describe("Anthropic's format and the router's", () => {
  it("keeps calls and their results in order, and the user's text after the results", () => {
    const chat = fromAnthropic({
      max_tokens: 1_000,
      messages: [
        { role: "user", content: "Bau es." },
        { role: "assistant", content: [{ type: "thinking", thinking: "…" }, { type: "text", text: "Ich lese." }, { type: "tool_use", id: "t1", name: "Read", input: { file_path: "a.ts" } }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: [{ type: "text", text: "export {}" }] }, { type: "text", text: "Weiter." }, { type: "image", source: {} }] },
        { role: "assistant", content: [{ type: "tool_use", id: "t2", name: "Bash", input: { command: "false" } }] },
        { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", is_error: true, content: "exit 1" }] },
      ],
    });
    expect(chat?.maxTokens).toBe(1_000);
    expect(chat?.messages).toEqual([
      { role: "user", content: "Bau es." },
      { role: "assistant", content: "Ich lese.", toolCalls: [{ id: "t1", name: "Read", arguments: '{"file_path":"a.ts"}' }] },
      { role: "tool", toolCallId: "t1", content: "export {}" },
      { role: "user", content: "Weiter.\n[Bild ausgelassen]" },
      { role: "assistant", content: null, toolCalls: [{ id: "t2", name: "Bash", arguments: '{"command":"false"}' }] },
      { role: "tool", toolCallId: "t2", content: "Fehler: exit 1" },
    ]);
    expect(fromAnthropic({ messages: "x" })).toBeNull();
  });

  it("answers a text turn as end_turn and a broken argument list as an empty input", () => {
    const usage = { inputTokens: 1, outputTokens: 2 };
    expect(toAnthropic({ message: { role: "assistant", content: "Fertig." }, usage }, "sonnet", "m").stop_reason).toBe("end_turn");
    const broken = toAnthropic({ message: { role: "assistant", content: null, toolCalls: [{ id: "x", name: "Edit", arguments: "{kaputt" }] }, usage }, "sonnet", "m");
    expect(broken.content).toEqual([{ type: "tool_use", id: "x", name: "Edit", input: {} }]);
    expect(streamEvents(broken)).toContain('"partial_json":"{}"');
  });
});

describe("a free machine's own reason (D1)", () => {
  it("names its held plan, an agent that does not know the platform's models yet, and a CLI that is signed in only on the desktop", async () => {
    const h = await machine(["claude"], {}, [{ id: "codex", desktopLogin: true }, { id: "claude", desktopLogin: true }, { id: "cursor", desktopLogin: true }]);
    await planFull(h);
    const seats = (await h.request("/api/seats")).body as { seats: { id: string; idle: { code: string; text: string } | null }[] };
    const idle = seats.seats.find((seat) => seat.id === `node:${NODE}`)?.idle;
    expect(idle?.code).toBe("quota");
    expect(idle?.text).toContain("ist für Tickets voll");
    expect(idle?.text).toContain("Neu starten (pnpm ugur node)");
    // The command is what solves it, so a long plan text never cuts it off (reasons end at 300 characters).
    expect(idle?.text).toContain("Codex ist angemeldet, nicht für Tickets: pnpm ugur node coder login codex.");
    expect(idle?.text).not.toContain("…");
    expect(idle?.text).not.toContain("cursor");
  });

  it("says nothing of its own while the platform's models can work for it", async () => {
    const h = await machine(["claude", "platform"], { ANTHROPIC_API_KEY: "test-key" });
    await planFull(h);
    const seats = (await h.request("/api/seats")).body as { seats: { id: string; idle: { code: string } | null }[] };
    expect(seats.seats.find((seat) => seat.id === `node:${NODE}`)?.idle?.code).not.toBe("quota");
  });
});

describe("the platform's models on the machine", () => {
  it("need no sign-in: the job's token and the paired API's own address, never a local one", () => {
    expect(CODERS.platform.credential).toEqual({ kind: "job" });
    expect(CODERS.platform.hosts).toEqual([]);
    const opened = jobSession("https://api-dev.uguroezdamar.com", { id: JOB, source: { path: `/api/nodes/jobs/${JOB}/source`, token: TOKEN } });
    expect(opened).toMatchObject({ host: "api-dev.uguroezdamar.com", session: { env: { ANTHROPIC_BASE_URL: `https://api-dev.uguroezdamar.com/api/nodes/jobs/${JOB}/model`, ANTHROPIC_AUTH_TOKEN: TOKEN }, secrets: [TOKEN] } });
    expect(jobSession("http://localhost:3103", { id: JOB, source: { path: "", token: TOKEN } })).toBeNull();
    expect(CODERS.platform.failure("API Error: 529 overloaded_error")).toBe("limit");
  });
});
