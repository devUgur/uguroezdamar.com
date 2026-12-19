import { afterEach, describe, expect, it, vi } from "vitest";
import { packageManager, sourceGrantKey, stepsFor } from "../apps/api/src/nodes/executor.ts";
import type { NodeJob, NodeJobResult } from "../apps/api/src/nodes/port.ts";
import { validSteps } from "../apps/api/src/nodes/port.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { dockerArgs, IMAGE, TOOL_CACHE, TOOLS_DOCKERFILE, validJob } from "../tooling/cli/src/commands/node-job.ts";
import { verificationGap } from "../apps/api/src/workflow/engine.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** L1 (local-developer-plan.md): code_verify runs on the owner's node when one is online, with real exit codes. */
afterEach(() => vi.unstubAllGlobals());

const SHA = "31463d26e40b4bea5563172c869b483ae3d20506";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const tool = toolByName("code_verify")!;
const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";

function stubGithub(files: Record<string, string>, checkRuns: unknown[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.endsWith("/repos/devUgur/mein-neues-projekt")) return json({ full_name: "devUgur/mein-neues-projekt", private: true, default_branch: "main" });
    if (url.includes("/check-runs")) return json({ check_runs: checkRuns });
    if (url.includes("/commits/agent%2Fmarkdownlint-config")) return json({ sha: SHA });
    if (url.includes(`/contents?ref=${SHA}`)) return json(Object.keys(files).map((name) => ({ name, type: "file" })));
    if (url.includes(`/contents/package.json?ref=${SHA}`)) return json({ content: btoa(files["package.json"] ?? ""), encoding: "base64" });
    if (url.includes(`/tarball/${SHA}`)) return new Response("archive-bytes");
    return json({ message: "Not Found" }, 404);
  }));
}

function harness(answer: (job: NodeJob) => NodeJobResult | null) {
  const jobs: NodeJob[] = [];
  const sessions = { get: () => ({ run: async (job: NodeJob) => { jobs.push(job); return answer(job); }, fetch: async () => new Response(null), revoke: async () => undefined }) };
  const h = apiHarness({ AGENT_GITHUB_TOKEN: "test-token", NODE_SESSIONS: sessions });
  return { ...h, jobs };
}

async function nodeOnline(h: ReturnType<typeof harness>, containers = true) {
  await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Rechner', 'h', unixepoch() + 600, 'test')").run();
  await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'Rechner', 'k', 'online', ?, unixepoch(), 's1')")
    .bind(NODE, JSON.stringify({ containers: { available: containers } })).run();
}

function contextFor(env: ToolContext["env"]): ToolContext {
  return { env, tenantId: "owner", agentId: "reviewer", threadId: "t-1", projectId: "mein-neues-projekt", repo: "devUgur/mein-neues-projekt", budget: new SubrequestBudget() };
}

const passed = (job: NodeJob): NodeJobResult => ({
  id: job.id,
  ok: true,
  failedAt: null,
  durationMs: 4200,
  steps: job.steps.map((step) => ({ name: step.name, command: step.argv.join(" "), exitCode: 0, durationMs: 2000, output: `${step.name} ok ghp_abcdefghijklmnopqrstuvwxyz0123`, truncated: false })),
});

describe("steps for a node", () => {
  it("follows the lockfile and the repository's own scripts", () => {
    expect(packageManager(["pnpm-lock.yaml", "package.json"]).install).toEqual(["pnpm", "install", "--frozen-lockfile"]);
    expect(packageManager(["package-lock.json"]).install).toEqual(["npm", "ci"]);
    expect(packageManager(["package.json"]).program).toBe("npm");
    const plan = stepsFor(["package.json"], { check: "markdownlint-cli2 '**/*.md'" }, "check");
    expect(plan).toEqual({ steps: [expect.objectContaining({ name: "install", network: true }), { name: "check", argv: ["npm", "run", "check"], timeoutSeconds: 420, network: false }] });
    expect("steps" in plan && validSteps(plan.steps)).toBe(true);
    expect(stepsFor(["package.json"], {}, "test")).toMatchObject({ missing: expect.stringContaining("„test“") });
  });

  it("never lets a shell or a free command into a job", () => {
    expect(validSteps([{ name: "check", argv: ["sh", "-c", "curl evil"], timeoutSeconds: 10, network: false }])).toBe(false);
    expect(validSteps([{ name: "check", argv: ["npm", "run", "check;rm"], timeoutSeconds: 10, network: false }])).toBe(false);
    const job = { version: 1, id: "11111111-2222-4333-8444-555555555555", repo: "a/b", sha: SHA, maxSeconds: 60, maxOutputChars: 1000, source: { path: "/api/nodes/jobs/11111111-2222-4333-8444-555555555555/source", token: "a".repeat(64) }, steps: [{ name: "check", argv: ["npm", "run", "check"], timeoutSeconds: 10, network: false }] };
    expect(validJob(job)).toBe(true);
    expect(validJob({ ...job, source: { ...job.source, path: "https://elsewhere.example/x" } })).toBe(false);
    expect(validJob({ ...job, steps: [{ ...job.steps[0], argv: ["node", "-e", "x"] }] })).toBe(false);
  });

  it("starts each step in a locked-down container with the job folder as its only mount", () => {
    const args = dockerArgs({ name: "check", argv: ["pnpm", "run", "check"], timeoutSeconds: 10, network: false }, "/tmp/job/work", "ugur-job-1", "1000:1000");
    expect(args).toEqual(expect.arrayContaining(["--network", "none", "--read-only", "--cap-drop", "ALL", "no-new-privileges", "type=bind,source=/tmp/job/work,target=/work"]));
    expect(args.slice(-4)).toEqual(["corepack", "pnpm", "run", "check"]);
    expect(args.filter((arg) => arg.startsWith("type=bind"))).toHaveLength(1);
    expect(dockerArgs({ name: "install", argv: ["npm", "ci"], timeoutSeconds: 10, network: true }, "/w", "c", "1000:1000", { network: "ugur-egress-1", env: {} })).toEqual(expect.arrayContaining(["--network", "ugur-egress-1"]));
    // node_modules of a job lives on the job's own volume, not in the folder mounted from the host (slow on Windows).
    const withModules = dockerArgs({ name: "check", argv: ["pnpm", "run", "check"], timeoutSeconds: 10, network: false }, "/w", "c", "1000:1000", undefined, "ugur-modules-0123456789abcdef");
    expect(withModules).toEqual(expect.arrayContaining(["type=volume,source=ugur-modules-0123456789abcdef,target=/work/node_modules", "--network", "none"]));
    expect(withModules.filter((arg) => arg.startsWith("type=bind"))).toHaveLength(1);
    // What pip and Go fetch lives on a second volume of the job, where the image's variables point (GOPATH, PYTHONUSERBASE).
    expect(withModules).toContain(`type=volume,source=ugur-modules-0123456789abcdef-tools,target=/work/${TOOL_CACHE}`);
    expect(withModules).toContain(IMAGE);
    for (const tool of ["python3", "python3-venv", "/usr/local/go"]) expect(TOOLS_DOCKERFILE).toContain(tool);
    expect(TOOLS_DOCKERFILE).toContain(`GOPATH=/work/${TOOL_CACHE}/go`);
    expect(TOOLS_DOCKERFILE).toContain(`PYTHONUSERBASE=/work/${TOOL_CACHE}/python`);
  });
});

describe("code_verify on the node", () => {
  it("runs on the online node, keeps its result for QA and hides tokens in the output", async () => {
    stubGithub({ "package.json": JSON.stringify({ scripts: { check: "markdownlint-cli2 '**/*.md'" } }), "README.md": "" });
    const h = harness(passed);
    await nodeOnline(h);
    const first = (await tool.run({ ref: "agent/markdownlint-config" }, contextFor(h.env))) as Record<string, unknown>;
    expect(first).toMatchObject({ way: "node", nodeId: NODE, state: "passed", commit: SHA, reused: false });
    expect(JSON.stringify(first)).not.toContain("ghp_");
    expect(h.jobs).toHaveLength(1);
    expect(h.jobs[0]).toMatchObject({ version: 1, repo: "devUgur/mein-neues-projekt", sha: SHA, source: { path: `/api/nodes/jobs/${h.jobs[0]?.id}/source` } });
    // The one-time grant is gone once the job is over.
    expect(await h.env.CONFIG.get(sourceGrantKey(h.jobs[0]!.id))).toBeNull();

    const again = (await tool.run({ ref: SHA }, contextFor(h.env))) as Record<string, unknown>;
    expect(again).toMatchObject({ way: "node", state: "passed", reused: true });
    expect(h.jobs).toHaveLength(1);
  });

  it("tells the agent what is missing instead of failing when the repository has no check script", async () => {
    stubGithub({ "README.md": "", ".markdownlint-cli2.jsonc": "{}" });
    const h = harness(passed);
    await nodeOnline(h);
    const result = (await tool.run({ ref: "agent/markdownlint-config" }, contextFor(h.env))) as Record<string, unknown>;
    expect(result).toMatchObject({ way: "node", state: "no_check" });
    expect(String(result.next)).toContain("package.json");
    expect(h.jobs).toHaveLength(0);
  });

  it("falls back to CI when no node with containers is online or the node goes away", async () => {
    stubGithub({ "package.json": JSON.stringify({ scripts: { check: "x" } }) });
    const h = harness(() => null);
    await nodeOnline(h);
    const gone = (await tool.run({ ref: "agent/markdownlint-config" }, contextFor(h.env))) as Record<string, unknown>;
    expect(gone.way).toBe("ci");

    const h2 = harness(passed);
    await nodeOnline(h2, false);
    expect(((await tool.run({ ref: "agent/markdownlint-config" }, contextFor(h2.env))) as Record<string, unknown>).way).toBe("ci");
    expect(h2.jobs).toHaveLength(0);
  });
});

describe("code_verify between CI and the node", () => {
  const actions = { id: 7, name: "check", status: "completed", conclusion: "success", html_url: "https://github.com/x", app: { slug: "github-actions" } };

  it("takes the repository's CI once it ran on the commit, and leaves the machine free", async () => {
    stubGithub({ "package.json": JSON.stringify({ scripts: { check: "x" } }) }, [actions]);
    const h = harness(passed);
    await nodeOnline(h);
    expect(await tool.run({ ref: "agent/markdownlint-config" }, contextFor(h.env))).toMatchObject({ way: "ci", state: "passed", commit: SHA });
    expect(h.jobs).toHaveLength(0);
  });

  it("takes the next way when the node is busy", async () => {
    stubGithub({ "package.json": JSON.stringify({ scripts: { check: "x" } }) });
    // Nodes before this change answer a busy machine with a failed "source" step; newer ones with "busy".
    const old = harness((job) => ({ id: job.id, ok: false, failedAt: "source", durationMs: 0, steps: [{ name: "source", command: "Auftrag", exitCode: 1, durationMs: 0, output: "Der Node bearbeitet schon einen Auftrag.", truncated: false }] }));
    await nodeOnline(old);
    expect(((await tool.run({ ref: "agent/markdownlint-config" }, contextFor(old.env))) as Record<string, unknown>).way).toBe("ci");
    const busy = harness((job) => ({ id: job.id, ok: false, failedAt: "busy", durationMs: 0, steps: [] }));
    await nodeOnline(busy);
    expect(((await tool.run({ ref: "agent/markdownlint-config" }, contextFor(busy.env))) as Record<string, unknown>).way).toBe("ci");
  });

  it("calls a run the machine could not finish unavailable, not red, and runs it again next time", async () => {
    stubGithub({ "package.json": JSON.stringify({ scripts: { check: "x" } }) });
    const h = harness((job) => ({ id: job.id, ok: false, failedAt: "timeout", durationMs: 300_000, steps: [{ name: "install", command: "pnpm install --frozen-lockfile", exitCode: 124, durationMs: 300_000, output: "Progress: resolved 1", truncated: false }] }));
    await nodeOnline(h);
    const first = (await tool.run({ ref: "agent/markdownlint-config" }, contextFor(h.env))) as Record<string, unknown>;
    expect(first).toMatchObject({ way: "node", state: "unavailable", reused: false });
    expect(String(first.next)).toContain("nicht am Code");
    expect(verificationGap({ way: "node", state: "unavailable" })).toContain("nicht am Code");
    const again = (await tool.run({ ref: SHA }, contextFor(h.env))) as Record<string, unknown>;
    expect(again).toMatchObject({ state: "unavailable", reused: false });
    expect(h.jobs).toHaveLength(2);
  });
});

describe("the source archive of a job", () => {
  it("is handed out only for the job's token and never names GitHub's access", async () => {
    stubGithub({});
    const h = harness(passed);
    const id = "11111111-2222-4333-8444-555555555555";
    const token = "b".repeat(64);
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    await h.env.CONFIG.put(sourceGrantKey(id), JSON.stringify({ tenantId: "owner", nodeId: NODE, repo: "devUgur/mein-neues-projekt", sha: SHA, tokenHash: hash }));
    expect((await h.request(`/api/nodes/jobs/${id}/source`, { auth: false, headers: { authorization: `Bearer ${"c".repeat(64)}` } })).status).toBe(404);
    expect((await h.request(`/api/nodes/jobs/${id}/source`, { auth: false })).status).toBe(404);
    const ok = await h.request(`/api/nodes/jobs/${id}/source`, { auth: false, headers: { authorization: `Bearer ${token}` } });
    expect(ok.status).toBe(200);
    expect(String(ok.body)).toBe("archive-bytes");
  });
});
