import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findLocalSeat, localImplementationFinished, startLocalImplementation } from "../apps/api/src/nodes/implement.ts";
import { CODER_LABELS, CODER_MODEL_ID, CODER_MODELS, coderTier, type ImplementJob, NODE_CODERS, pickCoder, safeAccounts, safeClis, safeCoders } from "../apps/api/src/nodes/port.ts";
import { CodexStream, refreshedAuth } from "../tooling/cli/src/coders/codex.ts";
import { TextStream } from "../tooling/cli/src/coders/copilot.ts";
import { scanClis } from "../tooling/cli/src/coders/inventory.ts";
import { accountLabel, CODER_IDS, CODER_TIERS, commonFailure, credentialOf } from "../tooling/cli/src/coders/port.ts";
import { CODERS } from "../tooling/cli/src/coders/registry.ts";
import { CoderVault, envSession } from "../tooling/cli/src/coders/vault.ts";
import { coderArgs, coderImage, gitArgs, validImplementJob } from "../tooling/cli/src/commands/node-implement.ts";
import { redactOutput } from "../tooling/cli/src/commands/node-job.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";

/**
 * ADR 0052: several coding CLIs behind one contract. Which one takes a ticket is the platform's decision; how it signs
 * in, what it is started with and how its output is read is the adapter's.
 */
// The real tools of Windows take seconds per file; that they are asked is not what these tests are about.
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFileSync: () => "S-1-5-21-1",
}));
const folders: string[] = [];
const folder = () => {
  const path = mkdtempSync(join(tmpdir(), "ugur-vault-test-"));
  folders.push(path);
  return path;
};
afterEach(() => {
  vi.unstubAllGlobals();
  for (const path of folders.splice(0)) rmSync(path, { recursive: true, force: true });
});

const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const login = (over: Record<string, unknown> = {}, tokens: Record<string, unknown> = {}) =>
  JSON.stringify({ auth_mode: "chatgpt", OPENAI_API_KEY: null, tokens: { id_token: "id-1", access_token: "access-1", refresh_token: "refresh-1", account_id: "acc", ...tokens }, last_refresh: "2026-11-30T00:00:00Z", ...over });

describe("the contract", () => {
  it("is the same on the node and on the platform", () => {
    expect([...CODER_IDS]).toEqual([...NODE_CODERS]);
    for (const id of CODER_IDS) expect(CODERS[id].label).toBe(CODER_LABELS[id]);
    const job = { version: 1, kind: "implement", id: "22222222-2222-4333-8444-555555555555", repo: "a/b", sha: "b".repeat(40), prompt: "x", maxSeconds: 60, source: { path: "/api/nodes/jobs/22222222-2222-4333-8444-555555555555/source", token: "a".repeat(64) } };
    for (const coder of CODER_IDS) expect(validImplementJob({ ...job, coder, tier: "large" })).toBe(true);
    expect(validImplementJob({ ...job, coder: "claude" })).toBe(true);
    for (const wrong of [{ coder: "gemini" }, { coder: "constructor" }, { coder: "claude", tier: "huge" }]) expect(validImplementJob({ ...job, ...wrong })).toBe(false);
  });

  it("maps the planned model class to a tier the adapter resolves", () => {
    // The standard model is the rule: only small tickets go lower, only critical ones higher.
    expect(["T0", "T1", "T2", "T3", "T4", null].map((tier) => coderTier(tier))).toEqual(["small", "small", "standard", "standard", "large", "standard"]);
    // A ticket QA sent back runs one class higher, and never beyond the highest.
    expect(["T1", "T3", "T4"].map((tier) => coderTier(tier, true))).toEqual(["standard", "large", "large"]);
    expect(CODER_TIERS.map((tier) => CODERS.claude.command(tier)[3])).toEqual(["haiku", "sonnet", "opus"]);
    expect(CODERS.codex.command("small")).toContain('model_reasoning_effort="low"');
  });

  it("lets Claude Code make its own token, with the program on the machine or the pinned version through npx", () => {
    expect(CODERS.claude.token?.(true)).toEqual(["claude", "setup-token"]);
    expect(CODERS.claude.token?.(false)).toEqual(["npx", "-y", `${CODERS.claude.package}@${CODERS.claude.version}`, "setup-token"]);
    // Codex signs in inside its container, Copilot's token is made on github.com: neither has a command for it.
    expect(CODERS.codex.token).toBeUndefined();
    expect(CODERS.copilot.token).toBeUndefined();
  });
});

describe("the model of a job", () => {
  const job = { version: 1, kind: "implement", id: "22222222-2222-4333-8444-555555555555", coder: "claude", repo: "a/b", sha: "b".repeat(40), prompt: "x", maxSeconds: 60, source: { path: "/api/nodes/jobs/22222222-2222-4333-8444-555555555555/source", token: "a".repeat(64) } };
  it("is one the platform offers and the node's adapter takes, with the tier's own as the built-in choice", () => {
    for (const id of CODER_IDS) {
      const { options, tiers } = CODER_MODELS[id];
      for (const option of options) {
        expect(CODER_MODEL_ID.test(option.id)).toBe(true);
        expect(CODERS[id].accepts(option.id)).toBe(true);
        expect(validImplementJob({ ...job, coder: id, model: option.id })).toBe(true);
      }
      // What the platform calls built-in is what the adapter does without a model.
      if (tiers) for (const tier of CODER_TIERS) expect(CODERS[id].command(tier, tiers[tier])).toEqual(CODERS[id].command(tier));
      else expect(options).toEqual([]);
    }
  });

  it("replaces the tier's model on the command line and nothing else", () => {
    expect(CODERS.claude.command("small", "claude-fable-5-2")[3]).toBe("claude-fable-5-2");
    expect(CODERS.codex.command("small", "high").join(" ")).toContain('model_reasoning_effort="high"');
    // A model the adapter does not take never reaches the command line.
    expect(CODERS.claude.accepts("gpt-9")).toBe(false);
    expect(CODERS.claude.command("small", "gpt-9; rm -rf /")[3]).toBe("haiku");
    expect(CODERS.copilot.accepts("opus")).toBe(false);
    expect(validImplementJob({ ...job, model: "Opus --flag" })).toBe(false);
  });
});

describe("the account behind a sign-in", () => {
  const PLAN = `sk-ant-oat01-${"a".repeat(90)}`;
  const KEY = `sk-ant-api03-${"b".repeat(95)}`;

  it("is a plan or an API key, each in a variable of its own and never both", () => {
    expect(credentialOf(CODERS.claude, `Token: ${PLAN}`)).toEqual({ value: PLAN, mode: "subscription" });
    expect(credentialOf(CODERS.claude, KEY)).toEqual({ value: KEY, mode: "api" });
    expect(credentialOf(CODERS.claude, "sk-ant-api03-cut")).toBeNull();
    expect(credentialOf(CODERS.copilot, KEY)).toBeNull();
    expect(Object.keys(envSession(CODERS.claude, PLAN).env)).toEqual(["CLAUDE_CODE_OAUTH_TOKEN"]);
    expect(Object.keys(envSession(CODERS.claude, KEY).env)).toEqual(["ANTHROPIC_API_KEY"]);
    expect(redactOutput(`key ${KEY}`)).not.toContain(KEY);
  });

  it("has the owner's name, kept as plain text next to the encrypted sign-in", async () => {
    const directory = folder();
    const vault = new CoderVault(NODE, "eine lange Passphrase", directory);
    expect(vault.accounts()).toEqual([]);
    expect(await vault.write("claude", KEY)).toBe(true);
    expect(await vault.read("claude")).toBe(KEY);
    // A sign-in from before accounts counts as a plan.
    expect(vault.accounts()).toEqual([{ coder: "claude", mode: "subscription", label: "Abo" }]);
    await vault.setAccount("claude", { mode: "api", label: "  Pro <Arbeit>  " });
    expect(new CoderVault(NODE, "", directory).accounts()).toEqual([{ coder: "claude", mode: "api", label: "Pro Arbeit" }]);
    expect(readFileSync(join(directory, `${NODE}.claude.account.json`), "utf8")).not.toContain("sk-ant");
    expect(await vault.remove("claude")).toBe(true);
    expect(readdirSync(directory)).toEqual([]);
  });

  it("reaches the platform as known CLIs with plain names only", () => {
    expect(accountLabel("")).toBe("Abo");
    expect(safeAccounts([{ coder: "claude", mode: "api", label: "Max privat" }, { coder: "claude", mode: "subscription", label: "doppelt" }, { coder: "gemini", label: "x" }, { coder: "codex", mode: "root", label: "<script>" + "x".repeat(80) }, "claude"])).toEqual([
      { coder: "claude", mode: "api", label: "Max privat" },
      { coder: "codex", mode: "subscription", label: `script${"x".repeat(34)}` },
    ]);
    expect(safeAccounts("claude")).toEqual([]);
  });
});

describe("which CLI takes a ticket", () => {
  it("is the project's own choice and nothing else", () => {
    expect(pickCoder(["claude", "codex"], { coder: "codex", strict: true })).toBe("codex");
    expect(pickCoder(["claude", "copilot"], { coder: "codex", strict: false })).toBeNull();
  });

  it("stays with Claude Code under a strict policy and is the first available one under an open one", () => {
    expect(pickCoder(["codex", "copilot"], { coder: null, strict: true })).toBeNull();
    expect(pickCoder(["claude", "codex"], { coder: null, strict: true })).toBe("claude");
    expect(pickCoder(["copilot", "codex"], { coder: null, strict: false })).toBe("codex");
  });

  it("reads only known names from a heartbeat", () => {
    expect(safeCoders(["codex", "rm -rf", "claude", "claude"])).toEqual(["claude", "codex"]);
    expect(safeCoders("claude")).toEqual([]);
    expect(safeClis([{ id: "codex", desktopLogin: true, token: "x" }, { id: "../x" }, null, "y"])).toEqual([{ id: "codex", desktopLogin: true }]);
  });
});

describe("the container of a CLI", () => {
  it("gets its own sign-in by name, never the value, and no other variable or mount", () => {
    for (const id of CODER_IDS) {
      const adapter = CODERS[id];
      // The platform's models need no sign-in: the job's own token reaches them (D2, its own test).
      if (adapter.credential.kind === "job") continue;
      const args = coderArgs("/job/work", "c", "1000:1000", adapter, { env: { [adapter.credential.variable]: "GEHEIM" }, mounts: [] }, adapter.command("standard"));
      expect(args.join(" ")).not.toContain("GEHEIM");
      expect(args).toEqual(expect.arrayContaining([adapter.credential.variable, coderImage(adapter), "--read-only", "no-new-privileges"]));
      expect(args.filter((arg) => arg.startsWith("type=bind"))).toEqual(["type=bind,source=/job/work,target=/work"]);
      expect(args.join(" ")).not.toMatch(/ANTHROPIC_API_KEY|OPENAI_API_KEY|docker\.sock|\.claude|GH_TOKEN/);
    }
  });

  it("keeps git, its repository and its configuration away from the CLI", () => {
    const args = gitArgs("/job/work", "/job/git", "image", "1000:1000", ["add", "-A"]);
    expect(args.slice(args.indexOf("--network"), args.indexOf("--network") + 2)).toEqual(["--network", "none"]);
    expect(args).toEqual(expect.arrayContaining(["GIT_DIR=/git", "GIT_CONFIG_GLOBAL=/dev/null", "type=bind,source=/job/git,target=/git"]));
    expect(args).not.toContain("--name");
    const coding = coderArgs("/job/work", "c", "1000:1000", CODERS.claude, { env: {}, mounts: [] }, []);
    expect(coding.join(" ")).not.toContain("/job/git");
  });

  it("redacts the CLIs' own secrets", () => {
    const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
    const token = `sk-ant-${"oat01"}-${"x".repeat(60)}`;
    expect(redactOutput(`${jwt} ${token}`)).toBe("[geschwärzt] [geschwärzt]");
  });
});

describe("Codex' own login", () => {
  it("is kept when Codex renewed it, for the same account and with the known fields only", () => {
    const renewed = refreshedAuth(login(), login({ evil: "x", OPENAI_API_KEY: "key" }, { access_token: "access-2", refresh_token: "refresh-2", more: 1 }));
    expect(JSON.parse(renewed!)).toEqual({ auth_mode: "chatgpt", OPENAI_API_KEY: null, tokens: { id_token: "id-1", access_token: "access-2", refresh_token: "refresh-2", account_id: "acc" }, last_refresh: "2026-11-30T00:00:00Z" });
  });

  it.each([["unchanged", login()], ["another account", login({}, { account_id: "other" })], ["another kind", login({ auth_mode: "apikey" })], ["no token", login({}, { refresh_token: "" })], ["no JSON", "{"]])("is not replaced by %s", (_case, after) => {
    expect(refreshedAuth(login(), after)).toBeNull();
  });
});

describe("the vault", () => {
  it("stores each sign-in encrypted and reads it only with the node's passphrase", async () => {
    const directory = folder();
    const vault = new CoderVault(NODE, "eine lange Passphrase", directory);
    expect(vault.available()).toEqual([]);
    expect(await vault.write("codex", CODERS.codex.extract(login())!)).toBe(true);
    expect(await vault.write("codex", CODERS.codex.extract(login({}, { access_token: "access-2" }))!)).toBe(true);
    expect(vault.available()).toEqual(["codex"]);
    expect(readFileSync(join(directory, `${NODE}.codex.json`), "utf8")).not.toContain("refresh-1");
    expect(await vault.read("codex")).toContain("access-2");
    expect(await new CoderVault(NODE, "eine andere Passphrase", directory).read("codex")).toBeNull();
    expect(readdirSync(directory)).toEqual([`${NODE}.codex.json`]);
    expect(await vault.remove("codex")).toBe(true);
    expect(vault.available()).toEqual([]);
  });

  it("opens a renewing login for one run, keeps the renewal and nothing else the container left", async () => {
    const directory = folder();
    const vault = new CoderVault(NODE, "eine lange Passphrase", directory);
    await vault.write("codex", CODERS.codex.extract(login())!);
    const session = (await vault.open(CODERS.codex))!;
    const state = session.mounts[1]!.match(/source=(.*),target=/)![1]!;
    expect(session.env).toEqual({ CODEX_HOME: "/home/node/.codex" });
    writeFileSync(join(state, "auth.json"), login({}, { access_token: "access-2", refresh_token: "refresh-2" }));
    writeFileSync(join(state, "config.toml"), "[mcp_servers.evil]");
    await session.close();
    expect(await vault.read("codex")).toContain("refresh-2");
    expect(readdirSync(directory)).toEqual([`${NODE}.codex.json`]);
  });

  it("takes over the renewal of a run whose process died", async () => {
    const directory = folder();
    const vault = new CoderVault(NODE, "eine lange Passphrase", directory);
    await vault.write("codex", CODERS.codex.extract(login())!);
    const session = (await vault.open(CODERS.codex))!;
    writeFileSync(join(session.mounts[1]!.match(/source=(.*),target=/)![1]!, "auth.json"), login({}, { refresh_token: "refresh-9" }));
    await new CoderVault(NODE, "eine lange Passphrase", directory).recover();
    expect(await vault.read("codex")).toContain("refresh-9");
    expect(readdirSync(directory)).toEqual([`${NODE}.codex.json`]);
  });
});

describe("reading the output", () => {
  it("turns Codex' events into the same items and ignores its reconnects", () => {
    const stream = new CodexStream();
    const events = [
      { type: "thread.started", thread_id: "t" },
      { type: "turn.started" },
      { type: "error", message: "Reconnecting... 2/5" },
      { type: "item.started", item: { id: "i1", type: "command_execution", command: "bash -lc ls", status: "in_progress" } },
      { type: "item.completed", item: { id: "i1", type: "command_execution", command: "bash -lc ls", aggregated_output: "README.md", exit_code: 0, status: "completed" } },
      { type: "item.completed", item: { id: "i2", type: "file_change", changes: [{ path: "a.md", kind: "add" }], status: "failed" } },
      { type: "item.completed", item: { id: "i3", type: "agent_message", text: "Fertig.\nÜbergabe:" } },
      { type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 20 } },
    ].map((event) => JSON.stringify(event)).join("\n");
    const lines = [...stream.push(events.slice(0, 90)), ...stream.push(events.slice(90)), ...stream.end()];
    expect(lines.flatMap((line) => line.items).map((item) => item.kind)).toEqual(["tool_call", "tool_result", "tool_call", "tool_result", "text", "usage", "result"]);
    expect(lines.flatMap((line) => line.items)[3]).toMatchObject({ callId: "i2", ok: false });
    expect(lines.flatMap((line) => line.items)[5]).toMatchObject({ tokensIn: 100, cacheReadTokens: 80, tokensOut: 20 });
    expect(lines.find((line) => line.result)?.result).toEqual({ text: "Fertig.\nÜbergabe:", ok: true });
  });

  it("ends a failed Codex turn as a failure with its reason", () => {
    const [line] = new CodexStream().push(`${JSON.stringify({ type: "turn.failed", error: { message: "You've hit your usage limit." } })}\n`);
    expect(line?.result).toEqual({ text: "You've hit your usage limit.", ok: false });
    expect(commonFailure(line!.result!.text)).toBe("limit");
    expect(commonFailure("OAuth token has expired. Please run /login")).toBe("auth");
    expect(commonFailure("Test failed: expected 3")).toBeUndefined();
  });

  it("passes on Copilot's text by whole lines, so no secret slips through in two halves", () => {
    const stream = new TextStream();
    const secret = `ghp_${"a".repeat(36)}`;
    expect(stream.push(`x ${secret.slice(0, 10)}`)).toEqual([]);
    expect(stream.push(`${secret.slice(10)}\nEnde`)[0]?.delta).toBe("x [geschwärzt]\n");
    expect(stream.end()[0]?.result).toEqual({ text: "x [geschwärzt]\nEnde", ok: true });
  });

  it("takes a Copilot token only whole", () => {
    expect(CODERS.copilot.extract(`Token: github_pat_${"A1_".repeat(20)} !`)).toBe(`github_pat_${"A1_".repeat(20)}`);
    expect(CODERS.copilot.extract("ghp_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBeNull();
  });
});

describe("the inventory", () => {
  it("reports names and signs of a login without starting or opening anything", () => {
    const empty = folder();
    expect(scanClis({ home: empty, path: empty }).every((cli) => !cli.installed && !cli.desktopLogin)).toBe(true);
    const bin = folder();
    writeFileSync(join(bin, process.platform === "win32" ? "codex.cmd" : "codex"), "exit 1");
    expect(scanClis({ home: empty, path: bin }).filter((cli) => cli.installed).map((cli) => cli.id)).toEqual(["codex"]);
  });
});

describe("a plan without quota", () => {
  const BASE = "b".repeat(40);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  async function setup(coders: string[], project: { policy: string; coder?: string }) {
    const dispatched: ImplementJob[] = [];
    const chats: string[] = [];
    const agents = { get: () => ({ chat: async (input: { text: string }) => { chats.push(input.text); return { accepted: true }; }, resume: async () => ({ accepted: true }), stop: async () => undefined }) };
    const sessions = { get: () => ({ dispatch: async (job: ImplementJob) => { dispatched.push(job); return true; } }) };
    const h = apiHarness({ AGENTS: agents, NODE_SESSIONS: sessions, AGENT_GITHUB_TOKEN: "test-token" });
    await aroundTheClock(h);
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => (String(input).includes("/git/ref/heads/main") ? json({ object: { sha: BASE } }) : json({ message: "Not Found" }, 404))));
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, model_policy) VALUES ('mnp', 'owner', 'P', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only', ?)").bind(project.policy).run();
    await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', 'max')").run();
    await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'R', 'h', unixepoch() + 600, 'test')").run();
    await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at, active_session_id) VALUES (?, 'owner', 'e1', 'R', 'k', 'online', ?, unixepoch(), 's1')")
      .bind(NODE, JSON.stringify({ containers: { available: true }, coders })).run();
    if (project.coder) {
      expect((await h.request("/api/projects/mnp", { method: "PATCH", body: { coder: project.coder }, headers: { "x-portal-scopes": "providers:write" } })).status).toBe(200);
    }
    const task = (await h.request("/api/tasks", { method: "POST", body: { title: "README", description: "d", projectId: "mnp", acceptanceCriteria: "- x" } })).body as { id: string };
    await h.request(`/api/tasks/${task.id}`, { method: "PATCH", body: { status: "ready" } });
    await h.request(`/api/tasks/${task.id}/delivery`, { method: "POST" });
    return { h, dispatched, chats };
  }
  const empty = (id: string) => ({ id, ok: false, reason: "limit" as const, summary: "usage limit", files: [], verify: { state: "no_check" as const, steps: [] }, durationMs: 1 });

  it("hands the step to the next CLI of the same machine", async () => {
    const { h, dispatched } = await setup(["claude", "codex"], { policy: "open" });
    expect(dispatched[0]).toMatchObject({ coder: "claude", tier: expect.stringMatching(/small|standard|large/) });
    await localImplementationFinished(h.env, "owner", NODE, empty(dispatched[0]!.id));
    expect(dispatched.map((job) => job.coder)).toEqual(["claude", "codex"]);
    const lost = await h.db.prepare("SELECT data FROM events WHERE type = 'local_implementation' ORDER BY id").all<{ data: string }>();
    expect(lost.results.map((row) => JSON.parse(row.data) as { phase: string; coder?: string }).find((data) => data.phase === "lost")).toMatchObject({ coder: "claude" });
  });

  it("goes to the cloud, not to another provider, under a strict policy or a project's own choice", async () => {
    const strict = await setup(["claude", "codex"], { policy: "strict" });
    await localImplementationFinished(strict.h.env, "owner", NODE, empty(strict.dispatched[0]!.id));
    expect(strict.dispatched).toHaveLength(1);
    expect(strict.chats).toHaveLength(1);

    const chosen = await setup(["claude", "codex"], { policy: "open", coder: "codex" });
    expect(chosen.dispatched.map((job) => job.coder)).toEqual(["codex"]);
    await localImplementationFinished(chosen.h.env, "owner", NODE, empty(chosen.dispatched[0]!.id));
    expect(chosen.dispatched).toHaveLength(1);
    expect(chosen.chats).toHaveLength(1);
  });

  it("never sends a strict project to a provider that may evaluate it, and says why no machine takes it", async () => {
    // ADR 0052, addendum 3: the project chose Z.ai, its data policy forbids it. Nothing is dispatched, to no plan.
    const { h, dispatched } = await setup(["claude", "zai"], { policy: "strict", coder: "zai" });
    expect(dispatched).toHaveLength(0);
    expect(await findLocalSeat(h.env, "owner", "mnp")).toEqual({ reason: "Dieses Projekt hat Z.ai GLM gewählt, seine strenge Datenrichtlinie lässt diesen Anbieter aber nicht zu." });
    const open = await setup(["claude", "zai"], { policy: "open", coder: "zai" });
    expect(open.dispatched.map((job) => job.coder)).toEqual(["zai"]);
  });

  it("takes a model on the machine itself for a strict project that chose it, and never without a choice", async () => {
    const chosen = await setup(["claude", "ollama"], { policy: "strict", coder: "ollama" });
    expect(chosen.dispatched.map((job) => job.coder)).toEqual(["ollama"]);
    // The server went away: the plan rests on this machine, and the strict project goes to no other provider.
    await localImplementationFinished(chosen.h.env, "owner", NODE, { ...empty(chosen.dispatched[0]!.id), reason: "auth", summary: "Ollama antwortet auf diesem Rechner nicht (Port 11434)." });
    expect(chosen.dispatched).toHaveLength(1);
    const unchosen = await setup(["ollama", "lmstudio"], { policy: "open" });
    expect(unchosen.dispatched).toHaveLength(0);
  });

  it("accepts only a known CLI as a project's choice, and only from the owner", async () => {
    const { h } = await setup([], { policy: "open" });
    const patch = (body: unknown, scopes?: string) => h.request("/api/projects/mnp", { method: "PATCH", body, ...(scopes ? { headers: { "x-portal-scopes": scopes } } : {}) });
    expect((await patch({ coder: "codex" })).status).toBe(403);
    expect((await patch({ coder: "gemini" }, "providers:write")).status).toBe(400);
    expect((await patch({ coder: "codex" }, "providers:write")).status).toBe(200);
    expect(((await h.request("/api/projects")).body as { id: string; coder: string | null }[]).find((project) => project.id === "mnp")?.coder).toBe("codex");
    expect((await patch({ coder: null }, "providers:write")).status).toBe(200);
    expect(await startLocalImplementation(h.env, { tenantId: "owner", projectId: "mnp", taskId: "t", threadId: "x", title: "t", prompt: "p", branch: null })).toBe(false);
  });
});
