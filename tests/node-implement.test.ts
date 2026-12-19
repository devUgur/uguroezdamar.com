import { afterEach, describe, expect, it, vi } from "vitest";
import { committable, localImplementationFinished } from "../apps/api/src/nodes/implement.ts";
import { expireApprovals } from "../apps/api/src/workflow/engine.ts";
import type { ImplementJob } from "../apps/api/src/nodes/port.ts";
import { envSession } from "../tooling/cli/src/coders/vault.ts";
import { claude } from "../tooling/cli/src/coders/claude.ts";
import { coderArgs, validImplementJob } from "../tooling/cli/src/commands/node-implement.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";

/**
 * L3 (local-developer-plan.md): with a coder node online and autonomy high or max, the implementation step goes to
 * Claude Code on the owner's machine. The platform commits what comes back, opens the PR and records the run, and the
 * workflow moves on to QA exactly as with the cloud developer.
 */
afterEach(() => vi.unstubAllGlobals());

const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const BASE = "b".repeat(40);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const HEAD = "d".repeat(40);
const unchanged = (id: string) => ({
  id,
  ok: true,
  summary: "Alles schon da.\nÜbergabe:\n- nichts zu tun",
  files: [],
  verify: { state: "passed" as const, steps: [{ name: "check", command: "npm run check", exitCode: 0, durationMs: 900, output: "ok", truncated: false }] },
  durationMs: 1_000,
});

function setup(level: "max" | "balanced" | "manual", coders = ["claude"], git: { branchHead?: string; ahead?: number; movedTo?: string } = {}) {
  let refReads = 0;
  let created = false;
  const chats: string[] = [];
  const resumed: { approved: boolean }[] = [];
  const dispatched: ImplementJob[] = [];
  const agents = { get: () => ({ chat: async (input: { text: string }) => { chats.push(input.text); return { accepted: true }; }, resume: async (input: { approved: boolean }) => { resumed.push(input); return { accepted: true }; }, stop: async () => undefined }) };
  const sessions = { get: () => ({ dispatch: async (job: ImplementJob) => { dispatched.push(job); return true; }, run: async () => null, fetch: async () => new Response(null), revoke: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, NODE_SESSIONS: sessions, AGENT_GITHUB_TOKEN: "test-token" });
  const github: { method: string; url: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    github.push({ method, url });
    if (url.includes("/git/ref/heads/main")) return json({ object: { sha: BASE } });
    if (url.includes("/git/ref/heads/agent/") && git.branchHead) return json({ object: { sha: refReads++ && git.movedTo ? git.movedTo : git.branchHead } });
    if (url.includes("/git/ref/heads/agent/") && created) return json({ object: { sha: "c".repeat(40) } });
    if (url.includes("/git/ref/heads/agent/")) return json({ message: "Not Found" }, 404);
    if (url.includes("/compare/")) return json({ ahead_by: git.ahead ?? 0 });
    if (url.endsWith("/git/refs") && method === "POST") {
      created = true;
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
  return { ...h, chats, resumed, dispatched, github, level, coders };
}

async function start(h: ReturnType<typeof setup>) {
  await aroundTheClock(h);
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', ?)").bind(h.level).run();
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Rechner', 'h', unixepoch() + 600, 'test')").run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'Rechner', 'k', 'online', ?, unixepoch(), 's1')")
    .bind(NODE, JSON.stringify({ containers: { available: true }, coders: h.coders })).run();
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: "README erweitern", description: "Projektbeschreibung", projectId: "mnp", acceptanceCriteria: "- README beschreibt das Projekt" } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" });
  return created.id;
}

const step = (h: ReturnType<typeof setup>) => h.db.prepare("SELECT step, thread_id FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, rowid DESC").first<{ step: string; thread_id: string }>();

describe("the developer on the owner's machine", () => {
  it("gets the implementation step, and its files become a commit, a PR and the evidence QA starts from", async () => {
    const h = setup("max");
    const taskId = await start(h);
    expect(h.chats).toHaveLength(0);
    expect(h.dispatched).toHaveLength(1);
    const job = h.dispatched[0]!;
    expect(job).toMatchObject({ kind: "implement", coder: "claude", repo: "devUgur/mein-neues-projekt", sha: BASE });
    // A README ticket is a small one; the conversation says which CLI took it and which class of model was asked for.
    expect(job.tier).toBe("small");
    expect(JSON.parse((await h.db.prepare("SELECT data FROM events WHERE type = 'local_implementation' AND data LIKE '%started%'").first<{ data: string }>())!.data)).toMatchObject({ phase: "started", coder: "claude", tier: "small", raised: false });
    expect(job.prompt).toContain("README erweitern");
    expect(job.prompt).toContain("Committe und pushe nicht");

    await localImplementationFinished(h.env, "owner", NODE, {
      id: job.id,
      ok: true,
      summary: "README erweitert.\nÜbergabe:\n- fertig",
      files: [{ path: "README.md", content: "# Projekt\n" }],
      verify: { state: "passed", steps: [{ name: "check", command: "npm run check", exitCode: 0, durationMs: 900, output: "ok", truncated: false }] },
      durationMs: 60_000,
    });
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/git/commits"))).toBe(true);
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toBe(true);
    const verified = await h.db.prepare("SELECT data FROM events WHERE type = 'code_verified'").first<{ data: string }>();
    expect(JSON.parse(verified!.data)).toMatchObject({ way: "node", state: "passed", commit: "c".repeat(40) });
    // Green and with a PR: the workflow hands over to QA.
    expect(await step(h)).toMatchObject({ step: "qa" });
    // A second answer for the same job changes nothing.
    await localImplementationFinished(h.env, "owner", NODE, { id: job.id, ok: true, summary: "", files: [{ path: "x.md", content: "x" }], verify: { state: "passed", steps: [] }, durationMs: 0 });
    expect(h.github.filter((call) => call.method === "POST" && call.url.endsWith("/git/commits"))).toHaveLength(1);
    expect(taskId).toBeTruthy();
  });

  it("stays with the cloud developer where every commit waits for Ugur, or without a coder node", async () => {
    const low = setup("manual");
    await start(low);
    expect(low.dispatched).toHaveLength(0);
    expect(low.chats).toHaveLength(1);

    const noCoder = setup("max", []);
    await start(noCoder);
    expect(noCoder.dispatched).toHaveLength(0);
    expect(noCoder.chats).toHaveLength(1);
  });

  it("works on the machine from 'balanced' on: the commit runs alone, the pull request waits for Ugur (E12)", async () => {
    const h = setup("balanced");
    await start(h);
    expect(h.chats).toHaveLength(0);
    expect(h.dispatched).toHaveLength(1);
    await localImplementationFinished(h.env, "owner", NODE, { ...unchanged(h.dispatched[0]!.id), files: [{ path: "README.md", content: "# Projekt" }] });
    // Committed to the ticket's branch with the machine's run as its evidence; nothing leaves the branch without Ugur.
    expect(h.github.filter((call) => call.method === "POST" && call.url.endsWith("/git/commits"))).toHaveLength(1);
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'code_verified'").first()).toMatchObject({ n: 1 });
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toBe(false);
    expect(await h.db.prepare("SELECT action, status FROM approvals").first()).toMatchObject({ action: "repo_open_pull_request", status: "pending" });
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "waiting_approval" });
    // He approves: exactly that pull request is opened, and the platform finishes the step itself. The cloud developer
    // is not woken for it and does not take the ticket over from the machine (03.12.2026); QA starts.
    const { id } = (await h.db.prepare("SELECT id FROM approvals").first<{ id: string }>())!;
    expect((await h.request(`/api/approvals/${id}`, { method: "POST", body: { decision: "approve" } })).status).toBe(200);
    expect(h.github.filter((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toHaveLength(1);
    expect(h.resumed).toEqual([]);
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "done" });
    expect(await step(h)).toMatchObject({ step: "qa" });
    const said = await h.db.prepare("SELECT data FROM events WHERE type = 'message' ORDER BY id DESC LIMIT 1").first<{ data: string }>();
    expect(JSON.parse(said!.data).text).toContain("Nach deiner Freigabe ist der Pull Request #9 offen");
  });

  it("lets a step wait only while its approval can still be decided", async () => {
    const h = setup("balanced");
    await start(h);
    await localImplementationFinished(h.env, "owner", NODE, { ...unchanged(h.dispatched[0]!.id), files: [{ path: "README.md", content: "# Projekt" }] });
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "waiting_approval" });
    expect(await expireApprovals(h.env)).toBe(0);

    // A day later nobody has decided: the approval ends, the step no longer waits for a decision that cannot come.
    await h.db.prepare("UPDATE approvals SET expires_at = unixepoch() - 1").run();
    expect(await expireApprovals(h.env)).toBe(1);
    expect(await h.db.prepare("SELECT status FROM approvals").first()).toMatchObject({ status: "expired" });
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "running" });
    expect(await expireApprovals(h.env)).toBe(0);
  });

  it("ignores answers from another node and sends a red run back for another round", async () => {
    const h = setup("max");
    await start(h);
    const job = h.dispatched[0]!;
    await localImplementationFinished(h.env, "owner", "other-node", { id: job.id, ok: true, summary: "", files: [{ path: "a.md", content: "a" }], verify: { state: "passed", steps: [] }, durationMs: 0 });
    expect(h.github.some((call) => call.url.endsWith("/git/commits") && call.method === "POST")).toBe(false);

    await localImplementationFinished(h.env, "owner", NODE, { id: job.id, ok: true, summary: "Teilweise.\nÜbergabe:\n- rot", files: [{ path: "README.md", content: "x" }], verify: { state: "failed", steps: [] }, durationMs: 0 });
    // Red: another implementation round, again on the node, on the same branch.
    expect(await step(h)).toMatchObject({ step: "implement" });
    expect(h.dispatched).toHaveLength(2);
    expect(h.dispatched[1]!.prompt).toContain("code_verify ist rot");
  });

  it("asks Ugur before a CI workflow is committed, at every level, and writes nothing until then", async () => {
    const h = setup("max");
    const taskId = await start(h);
    await localImplementationFinished(h.env, "owner", NODE, { ...unchanged(h.dispatched[0]!.id), files: [{ path: ".github/workflows/lint.yml", content: "on: push" }] });
    expect(h.github.filter((call) => call.method !== "GET")).toEqual([]);
    const approval = await h.db.prepare("SELECT tenant_id, action, status, risk, details, warnings FROM approvals").first<{ tenant_id: string; action: string; status: string; risk: string; details: string; warnings: string }>();
    expect(approval).toMatchObject({ tenant_id: "owner", action: "repo_commit_files", status: "pending", risk: "security" });
    expect(JSON.parse(approval!.details)).toMatchObject({ projectId: "mnp", repo: "devUgur/mein-neues-projekt", args: { files: [{ path: ".github/workflows/lint.yml", content: "on: push" }] }, policy: { class: "pipeline" } });
    expect(approval!.warnings).toContain("globale Grenze");
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "waiting_approval" });
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'code_verified'").first()).toMatchObject({ n: 0 });
    expect(await h.db.prepare("SELECT decision, action_class FROM policy_decisions").first()).toMatchObject({ decision: "approve", action_class: "pipeline" });
    expect(taskId).toBeTruthy();
  });

  it.each(["approve", "reject"] as const)("carries out exactly the approved commit after the decision, and nothing after a rejection (%s)", async (decision) => {
    const h = setup("max");
    await start(h);
    await localImplementationFinished(h.env, "owner", NODE, { ...unchanged(h.dispatched[0]!.id), files: [{ path: ".github/workflows/lint.yml", content: "on: push" }] });
    const { id } = (await h.db.prepare("SELECT id FROM approvals").first<{ id: string }>())!;
    expect((await h.request(`/api/approvals/${id}`, { method: "POST", body: { decision } })).status).toBe(200);
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/git/commits"))).toBe(decision === "approve");
    expect(await h.db.prepare("SELECT status FROM approvals").first()).toMatchObject({ status: decision === "approve" ? "approved" : "rejected" });
    if (decision === "approve") {
      // The platform finishes what the delivery lacked: the node's run as evidence of this commit, the pull request,
      // the end of the step. Nobody is woken for it.
      expect(h.resumed).toEqual([]);
      const verified = await h.db.prepare("SELECT data FROM events WHERE type = 'code_verified'").first<{ data: string }>();
      expect(JSON.parse(verified!.data)).toMatchObject({ way: "node", state: "passed", commit: "c".repeat(40) });
      expect(h.github.filter((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toHaveLength(1);
      expect(await step(h)).toMatchObject({ step: "qa" });
      return;
    }
    // A no goes to the step's conversation, so the developer can answer it; the step no longer waits.
    expect(h.resumed).toMatchObject([{ approved: false }]);
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "running" });
  });

  it("waits for the next approval when the pull request needs one too, and goes on to QA after it", async () => {
    const h = setup("balanced");
    await start(h);
    await localImplementationFinished(h.env, "owner", NODE, { ...unchanged(h.dispatched[0]!.id), files: [{ path: ".github/workflows/lint.yml", content: "on: push" }] });
    const decide = async (action: string) => {
      const { id } = (await h.db.prepare("SELECT id FROM approvals WHERE action = ? AND status = 'pending'").bind(action).first<{ id: string }>())!;
      expect((await h.request(`/api/approvals/${id}`, { method: "POST", body: { decision: "approve" } })).status).toBe(200);
    };
    await decide("repo_commit_files");
    // The commit is in; on "balanced" the pull request is Ugur's again, so the step waits, now for that one.
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "waiting_approval" });
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toBe(false);
    await decide("repo_open_pull_request");
    expect(h.github.filter((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toHaveLength(1);
    expect(h.resumed).toEqual([]);
    expect(await step(h)).toMatchObject({ step: "qa" });
  });

  it.each([["high", "package.json", "repo_commit_files"], ["balanced", "README.md", "repo_open_pull_request"]] as const)("follows the level at the time of the answer (%s, %s)", async (level, path, action) => {
    const h = setup("max");
    await start(h);
    await h.db.prepare("UPDATE project_policies SET level = ?").bind(level).run();
    await localImplementationFinished(h.env, "owner", NODE, { ...unchanged(h.dispatched[0]!.id), files: [{ path, content: "{}" }] });
    expect(await h.db.prepare("SELECT action, status FROM approvals").first()).toMatchObject({ action, status: "pending" });
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toBe(false);
    expect(await h.db.prepare("SELECT status FROM workflow_steps WHERE step = 'implement'").first()).toMatchObject({ status: "waiting_approval" });
  });

  it("opens the pull request for work an earlier round already committed when nothing is left to change", async () => {
    const h = setup("max", ["claude"], { branchHead: HEAD, ahead: 2 });
    await start(h);
    const job = h.dispatched[0]!;
    expect(job.sha).toBe(HEAD);
    await localImplementationFinished(h.env, "owner", NODE, unchanged(job.id));
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/git/commits"))).toBe(false);
    expect(h.github.filter((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toHaveLength(1);
    const verified = await h.db.prepare("SELECT data FROM events WHERE type = 'code_verified'").first<{ data: string }>();
    expect(JSON.parse(verified!.data)).toMatchObject({ way: "node", state: "passed", commit: HEAD });
    expect(await step(h)).toMatchObject({ step: "qa" });
  });

  it.each([["missing", {}], ["without work", { branchHead: HEAD, ahead: 0 }], ["moved", { branchHead: HEAD, ahead: 2, movedTo: "9".repeat(40) }]])("claims nothing without changes when the branch is %s", async (_case, git) => {
    const h = setup("max", ["claude"], git);
    await start(h);
    await localImplementationFinished(h.env, "owner", NODE, unchanged(h.dispatched[0]!.id));
    expect(h.github.some((call) => call.method === "POST" && call.url.endsWith("/pulls"))).toBe(false);
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'code_verified'").first()).toMatchObject({ n: 0 });
    expect(await step(h)).toMatchObject({ step: "implement" });
  });

  it("drops an answer that arrives after its step was closed", async () => {
    const h = setup("max");
    await start(h);
    const job = h.dispatched[0]!;
    await h.db.prepare("UPDATE workflow_steps SET status = 'failed' WHERE status = 'running'").run();
    await localImplementationFinished(h.env, "owner", NODE, { id: job.id, ok: true, summary: "Fertig.", files: [{ path: "README.md", content: "x" }], verify: { state: "passed", steps: [] }, durationMs: 0 });
    expect(h.github.some((call) => call.url.endsWith("/git/commits") && call.method === "POST")).toBe(false);
    const discarded = await h.db.prepare("SELECT data FROM events WHERE type = 'local_implementation' ORDER BY id DESC").first<{ data: string }>();
    expect(JSON.parse(discarded!.data)).toMatchObject({ phase: "discarded" });
  });
});

describe("what the node may run and return", () => {
  it("keeps the token out of the command line and refuses unsafe paths", () => {
    const args = coderArgs("/tmp/job/work", "ugur-impl-1", "1000:1000", claude, envSession(claude, "sk-ant-oat01-geheim"), claude.command("standard"));
    expect(args).toEqual(expect.arrayContaining(["--env", "CLAUDE_CODE_OAUTH_TOKEN", "--cap-drop", "ALL", "--read-only"]));
    expect(args.join(" ")).not.toMatch(/sk-ant-/);
    expect(args.filter((arg) => arg.startsWith("type=bind"))).toEqual(["type=bind,source=/tmp/job/work,target=/work"]);
    expect(committable([{ path: "../etc/passwd", content: "x" }])).toContain("ungültiger Pfad");
    for (const path of [".git/config", "./.github/workflows/x.yml", ".github//workflows/x.yml", "a/./b", "/etc/x", "a/"]) expect(committable([{ path, content: "x" }])).toContain("ungültiger Pfad");
    expect(committable([{ path: "docs/a.md", content: "x" }, { path: "old.md", delete: true }])).toHaveLength(2);
    expect(validImplementJob({ version: 1, kind: "implement", id: "22222222-2222-4333-8444-555555555555", repo: "a/b", sha: BASE, coder: "claude", prompt: "x", maxSeconds: 60, source: { path: "https://evil.example/x", token: "a".repeat(64) } })).toBe(false);
  });
});

describe("reading the Claude token from a copied text", () => {
  const token = `sk-ant-oat01-${"Ab9_-".repeat(20)}xyz`;
  it("joins a token the terminal wrapped and ignores the text around it", async () => {
    const { extractClaudeToken } = await import("../tooling/cli/src/coders/claude.ts");
    const wrapped = `Your OAuth token (valid for 1 year):\r\n\r\n${token.slice(0, 60)}\r\n${token.slice(60)}\r\n\r\nStore this token securely.`;
    expect(extractClaudeToken(wrapped)).toBe(token);
    expect(extractClaudeToken(`  ${token}  `)).toBe(token);
  });

  it("refuses a token cut at the wrap", async () => {
    const { extractClaudeToken } = await import("../tooling/cli/src/coders/claude.ts");
    expect(extractClaudeToken(token.slice(0, 88))).toBeNull();
    expect(extractClaudeToken("kein Token hier")).toBeNull();
  });
});

describe("a run that is cut off (efficiency plan E6b)", () => {
  it("ends once after the silence, and every sign of life pushes that back", async () => {
    const { silenceWatch } = await import("../tooling/cli/src/commands/node-implement.ts");
    vi.useFakeTimers();
    try {
      let silent = 0;
      const watch = silenceWatch(600, () => { silent += 1; });
      vi.advanceTimersByTime(599_000);
      watch.touch();
      vi.advanceTimersByTime(599_000);
      expect(silent).toBe(0);
      vi.advanceTimersByTime(1_000);
      expect(silent).toBe(1);
      // Once is enough: the run is being killed.
      watch.touch();
      vi.advanceTimersByTime(700_000);
      expect(silent).toBe(1);

      let stopped = 0;
      const ended = silenceWatch(600, () => { stopped += 1; });
      ended.stop();
      vi.advanceTimersByTime(700_000);
      expect(stopped).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says why it ended and hands its changes over under the mark the platform reads", async () => {
    const { cutOffReason, cutOffSummary, SILENCE_SECONDS } = await import("../tooling/cli/src/commands/node-implement.ts");
    const { CUT_OFF } = await import("../apps/api/src/nodes/executor.ts");
    expect(cutOffReason("Claude Code", "time", 1_500)).toBe("Claude Code hat die Zeitgrenze von 25 Minuten erreicht.");
    expect(cutOffReason("Claude Code", "silence", 1_500)).toBe(`Claude Code hat ${SILENCE_SECONDS / 60} Minuten nichts ausgegeben und wurde beendet.`);
    const summary = cutOffSummary(cutOffReason("Claude Code", "time", 1_500), 1, "Schema angelegt.");
    expect(summary).toContain(CUT_OFF);
    expect(summary).toContain("(1 Datei)");
    expect(summary.endsWith("Schema angelegt.")).toBe(true);
    expect(cutOffSummary("x.", 3, "")).toContain("(3 Dateien)");
  });
});
