import { afterEach, describe, expect, it, vi } from "vitest";
import { localImplementationFinished, localImplementationTranscript } from "../apps/api/src/nodes/implement.ts";
import type { ImplementJob } from "../apps/api/src/nodes/port.ts";
import type { Seat } from "../apps/api/src/work/seats.ts";
import { accountUse, type ActivityRun } from "../apps/office/src/features/activity/accounts.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";

/**
 * ADR 0057: two machines, two accounts, at the same time. The desktop is signed in with one plan, the laptop with
 * another; a third machine would share the first plan under the same name. Two tickets run in parallel, each run says
 * which CLI, model and account did it, the tokens the CLIs report land in the usage ledger, and the activity page adds
 * them up by account. The model per class is the owner's choice.
 */
afterEach(() => vi.unstubAllGlobals());

const DESKTOP = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const LAPTOP = "a1b2c3d4-5902-40bc-a333-d2176ffbb709";
const BASE = "b".repeat(40);
const OWNER = { "x-portal-scopes": "providers:write" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const caps = (name: string, cpus: number, accounts: unknown) => JSON.stringify({ host: { name, platform: "win32", architecture: "x64", logicalCpus: cpus, memoryBytes: cpus * 2 ** 30 }, containers: { available: true }, coders: ["claude"], accounts });

function setup() {
  const dispatched: { node: string; job: ImplementJob }[] = [];
  const agents = { get: () => ({ chat: async () => ({ accepted: true }), resume: async () => ({ accepted: true }), stop: async () => undefined }) };
  const sessions = {
    get: (name: string) => ({
      dispatch: async (job: ImplementJob) => { dispatched.push({ node: name.includes(DESKTOP) ? "desktop" : "laptop", job }); return true; },
      run: async () => null,
      fetch: async () => new Response(null),
      revoke: async () => undefined,
    }),
  };
  const h = apiHarness({ AGENTS: agents, NODE_SESSIONS: sessions, AGENT_GITHUB_TOKEN: "test-token" });
  const created = new Set<string>();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (/\/git\/ref\/heads\/(main|dev)$/.test(url)) return json({ object: { sha: BASE } });
    if (url.includes("/git/ref/heads/agent/")) return [...created].some((branch) => url.endsWith(`/git/ref/heads/${branch}`)) ? json({ object: { sha: "c".repeat(40) } }) : json({ message: "Not Found" }, 404);
    if (url.includes("/compare/")) return json({ ahead_by: 0 });
    if (url.endsWith("/git/refs") && method === "POST") {
      created.add(String(JSON.parse(String(init?.body)).ref).replace("refs/heads/", ""));
      return json({});
    }
    if (url.includes(`/git/commits/${BASE}`)) return json({ tree: { sha: "t1" } });
    if (url.endsWith("/git/trees")) return json({ sha: "t2" });
    if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/x" });
    if (url.includes("/git/refs/heads/agent/") && method === "PATCH") return json({});
    if (url.includes("/pulls?state=open")) return json([]);
    if (url.endsWith("/pulls") && method === "POST") return json({ number: 9, html_url: "https://github.com/pr/9" });
    return json({ message: "Not Found" }, 404);
  }));
  return { ...h, dispatched };
}

type Harness = ReturnType<typeof setup>;

async function machines(h: Harness) {
  await aroundTheClock(h);
  for (const id of ["alpha", "beta"]) {
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES (?, 'owner', ?, ?, 'active', 'main', 'pr-only')").bind(id, id, `devUgur/${id}`).run();
    await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', ?, 'max')").bind(id).run();
  }
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Desktop', 'h1', unixepoch() + 600, 'test'), ('e2', 'owner', 'Laptop', 'h2', unixepoch() + 600, 'test')").run();
  const insert = "INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id, created_at) VALUES (?, 'owner', ?, ?, ?, 'online', ?, unixepoch(), ?, unixepoch() - ?)";
  await h.db.prepare(insert).bind(DESKTOP, "e1", "Desktop", "k1", caps("UGUR", 20, [{ coder: "claude", mode: "subscription", label: "Max privat" }]), "s1", 20).run();
  // The laptop's key is billed per token; a credential-shaped label would be cut to plain characters.
  await h.db.prepare(insert).bind(LAPTOP, "e2", "Laptop", "k2", caps("UGUR-LAPTOP", 8, [{ coder: "claude", mode: "api", label: "Pro <Arbeit>" }]), "s2", 10).run();
}

async function startTicket(h: Harness, projectId: string, title: string) {
  const created = (await h.request("/api/tasks", { method: "POST", body: { title, projectId, acceptanceCriteria: "- erledigt" } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  // An ordinary ticket: the class the owner's standard model stands for.
  await h.db.prepare("UPDATE tasks SET model_tier = 'T2' WHERE id = ?").bind(created.id).run();
  expect((await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" })).status).toBe(202);
  return created.id;
}

const runs = async (h: Harness, query = "") => (await h.request(`/api/usage/runs?limit=50${query}`)).body as ActivityRun[];

describe("two machines with two accounts", () => {
  it("names the account behind each machine's CLI", async () => {
    const h = setup();
    await machines(h);
    const { seats } = (await h.request("/api/seats")).body as { seats: Seat[] };
    expect(seats.map((seat) => [seat.name, seat.capabilities?.accounts])).toEqual([
      ["Desktop", [{ coder: "claude", mode: "subscription", label: "Max privat" }]],
      ["Laptop", [{ coder: "claude", mode: "api", label: "Pro Arbeit" }]],
      ["Cloud", undefined],
    ]);
  });

  it("lets the owner choose the model per CLI and class, and only from what the CLI offers", async () => {
    const h = setup();
    await machines(h);
    type Coders = { coders: { id: string; tiers: Record<string, { builtin: string; chosen: string | null }> | null }[]; defaults: unknown[] };
    const claude = async () => ((await h.request("/api/models")).body as Coders).coders.find((coder) => coder.id === "claude")!;
    expect((await claude()).tiers).toEqual({ small: { builtin: "haiku", chosen: null }, standard: { builtin: "sonnet", chosen: null }, large: { builtin: "opus", chosen: null } });

    expect((await h.request("/api/models/coders/claude/standard", { method: "PUT", body: { model: "opus" } })).status).toBe(403);
    expect((await h.request("/api/models/coders/claude/standard", { method: "PUT", headers: OWNER, body: { model: "gpt-9" } })).status).toBe(400);
    expect((await h.request("/api/models/coders/copilot/standard", { method: "PUT", headers: OWNER, body: { model: "opus" } })).status).toBe(400);
    expect((await h.request("/api/models/coders/claude/standard", { method: "PUT", headers: OWNER, body: { model: "claude-fable-5-2" } })).status).toBe(200);
    expect((await claude()).tiers?.standard).toEqual({ builtin: "sonnet", chosen: "claude-fable-5-2" });
    // A CLI's choice is not a role's default.
    expect(((await h.request("/api/models")).body as Coders).defaults).toEqual([]);

    await startTicket(h, "alpha", "Alpha: README");
    expect(h.dispatched[0]!.job).toMatchObject({ coder: "claude", tier: "standard", model: "claude-fable-5-2" });

    expect((await h.request("/api/models/coders/claude/standard", { method: "DELETE", headers: OWNER })).status).toBe(200);
    expect((await claude()).tiers?.standard.chosen).toBeNull();
  });

  it("runs two tickets in parallel and counts each machine's use under its own account", async () => {
    const h = setup();
    await machines(h);
    await startTicket(h, "alpha", "Alpha: README");
    await startTicket(h, "beta", "Beta: README");
    expect(h.dispatched.map((entry) => [entry.node, entry.job.model]).sort()).toEqual([["desktop", "sonnet"], ["laptop", "sonnet"]]);
    const jobOf = (node: string) => h.dispatched.find((entry) => entry.node === node)!.job.id;

    // Both CLIs report model turns while both tickets run.
    const turn = (step: number, tokensIn: number, tokensOut: number, cacheReadTokens: number) => ({ kind: "usage", step, model: "claude-sonnet-5-5", tokensIn, tokensOut, cacheReadTokens });
    await localImplementationTranscript(h.env, "owner", DESKTOP, { id: jobOf("desktop"), items: [turn(1, 10_000, 500, 8_000), turn(2, 12_000, 700, 10_000)] });
    await localImplementationTranscript(h.env, "owner", LAPTOP, { id: jobOf("laptop"), items: [turn(1, 1_000_000, 100_000, 0)] });

    const running = await runs(h, "&status=running");
    expect(running).toHaveLength(2);
    const desktop = running.find((run) => run.seatId === `node:${DESKTOP}`)!;
    const laptop = running.find((run) => run.seatId === `node:${LAPTOP}`)!;
    expect(desktop).toMatchObject({ coder: "claude", account: "Max privat", accountMode: "subscription", model: "claude-sonnet-5-5", modelCalls: 2, tokensIn: 22_000, tokensOut: 1_200, costUsd: 0 });
    // The API key pays the list price of Sonnet 5.5: 2 $ per million in, 10 $ per million out.
    expect(laptop).toMatchObject({ coder: "claude", account: "Pro Arbeit", accountMode: "api", tokensIn: 1_000_000, tokensOut: 100_000 });
    expect(laptop.costUsd).toBeCloseTo(3, 6);
    expect((await runs(h, `&seat=node:${LAPTOP}`)).map((run) => run.id)).toEqual([laptop.id]);
    expect(await runs(h, "&seat=cloud")).toEqual([]);

    // The ledger's rows say which program and which kind of key: the plan's turns appear in the usage pages at zero cost.
    const calls = (await h.request("/api/usage/calls")).body as { runId: string; provider: string; model: string; keySource: string; priceSource: string; cacheReadTokens: number; costUsd: number }[];
    expect(calls.filter((call) => call.runId === desktop.id).map((call) => [call.provider, call.model, call.keySource, call.priceSource, call.costUsd])).toEqual([
      ["claude-code", "claude-sonnet-5-5", "subscription", "subscription", 0],
      ["claude-code", "claude-sonnet-5-5", "subscription", "subscription", 0],
    ]);
    expect(calls.find((call) => call.runId === laptop.id)).toMatchObject({ provider: "claude-code", keySource: "node-api-key", priceSource: "catalog" });

    expect([desktop.title, laptop.title].sort()).toEqual(["Alpha: README", "Beta: README"]);
    await localImplementationFinished(h.env, "owner", DESKTOP, {
      id: jobOf("desktop"),
      ok: true,
      summary: "Fertig.\nÜbergabe:\n- fertig",
      files: [{ path: "README.md", content: "# Alpha\n" }],
      verify: { state: "passed", steps: [{ name: "check", command: "npm run check", exitCode: 0, durationMs: 900, output: "ok", truncated: false }] },
      durationMs: 60_000,
    });

    // What the activity page shows: one line per account, the busiest first.
    const { seats } = (await h.request("/api/seats")).body as { seats: Seat[] };
    const use = accountUse(await runs(h), seats, Date.now()).filter((entry) => entry.mode !== "cloud");
    expect(use.map((entry) => [entry.label, entry.mode, entry.seats, entry.runs, entry.running, entry.tokensIn])).toEqual([
      ["Pro Arbeit", "api", ["Laptop"], 1, 1, 1_000_000],
      ["Max privat", "subscription", ["Desktop"], 1, 0, 22_000],
    ]);
  });

  it("adds two machines under one account name up as one plan", () => {
    const run = (seatId: string, tokensIn: number): ActivityRun => ({ id: seatId, agentId: "developer", agent: "Developer", projectId: null, threadId: null, taskId: null, kind: "task", status: "done", startedAt: 1_000, endedAt: 61_000, steps: 1, modelCalls: 1, toolCalls: 0, tokensIn, tokensOut: 10, costUsd: 0, outcome: null, seatId, coder: "claude", account: "Max privat", accountMode: "subscription" });
    const use = accountUse([run("node:a", 100), run("node:b", 200)], [{ id: "node:a", name: "Desktop" }, { id: "node:b", name: "Laptop" }], 100_000);
    expect(use).toEqual([expect.objectContaining({ label: "Max privat", seats: ["Desktop", "Laptop"], runs: 2, tokensIn: 300, activeMs: 120_000 })]);
  });
});
