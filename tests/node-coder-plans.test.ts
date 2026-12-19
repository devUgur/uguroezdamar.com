import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CODER_PROVIDER } from "../apps/api/src/nodes/coder-usage.ts";
import { CODER_LABELS, CODER_MODELS, CODER_PLACES, CODER_SERVICES, coderAllowed, coderLostCause, NODE_CODERS, offeredCoders as offeredOnPlatform, pickCoder } from "../apps/api/src/nodes/port.ts";
import { accountText, CODER_IDS as OFFICE_IDS, CODER_LABELS as OFFICE_LABELS, codersText, LOCAL_CODERS, OPEN_CODERS } from "../apps/office/src/lib/seat.ts";
import { CODERS as PORTAL_CODERS } from "../apps/portal/src/features/machines/setup.ts";
import { extractZaiKey, ZAI_MODELS } from "../tooling/cli/src/coders/claude-plans.ts";
import { scanClis } from "../tooling/cli/src/coders/inventory.ts";
import { localModels, modelName, OLLAMA } from "../tooling/cli/src/coders/local.ts";
import { CODER_IDS, CODER_TIERS } from "../tooling/cli/src/coders/port.ts";
import { CoderStream } from "../tooling/cli/src/commands/coder-stream.ts";
import { CODERS, offeredCoders } from "../tooling/cli/src/coders/registry.ts";
import { CoderVault } from "../tooling/cli/src/coders/vault.ts";
import { loginChoices } from "../tooling/cli/src/commands/node-coder.ts";
import { coderArgs, coderImage, localProblem, withoutSecrets } from "../tooling/cli/src/commands/node-implement.ts";
import { workplaceReport } from "../tooling/cli/src/commands/node.ts";

/**
 * ADR 0052, addendum 3: one CLI, several plans. An id names who receives the code. Claude Code serves four of them:
 * Anthropic's plan, Z.ai's coding plan, and a model on the machine itself in Ollama or LM Studio.
 */
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  execFileSync: () => "S-1-5-21-1",
}));
const folders: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  for (const path of folders.splice(0)) rmSync(path, { recursive: true, force: true });
});

const NODE = "d6fd9abe-5902-40bc-a333-d2176ffbb709";
const args = (id: (typeof CODER_IDS)[number], env: Record<string, string> = {}) => coderArgs("/job/work", "c", "1000:1000", CODERS[id], { env, mounts: [] }, CODERS[id].command("standard"));
const served = (models: string[] | null) =>
  vi.stubGlobal("fetch", vi.fn(async () => {
    if (!models) throw new Error("connect ECONNREFUSED");
    return new Response(JSON.stringify({ models: models.map((name) => ({ name })) }));
  }));

describe("the plans", () => {
  it("are the same on the node, on the platform, in the Office and in the portal", () => {
    expect([...OFFICE_IDS]).toEqual([...NODE_CODERS]);
    expect(PORTAL_CODERS.map((coder) => coder.id)).toEqual([...NODE_CODERS]);
    for (const id of NODE_CODERS) expect(OFFICE_LABELS[id]).toBe(CODER_LABELS[id]);
    expect([...OPEN_CODERS]).toEqual(NODE_CODERS.filter((id) => CODER_PLACES[id] === "open"));
    expect([...LOCAL_CODERS]).toEqual(NODE_CODERS.filter((id) => CODER_PLACES[id] === "local"));
    // A local plan names the same server on both sides.
    for (const id of CODER_IDS) {
      const { credential } = CODERS[id];
      expect(credential.kind === "local" ? credential.service.name : undefined).toBe(CODER_SERVICES[id]);
    }
  });

  it("of one CLI share its image and differ in variables only", () => {
    for (const id of ["zai", "ollama", "lmstudio"] as const) {
      expect(CODERS[id].cli).toBe("claude");
      expect(coderImage(CODERS[id])).toBe(coderImage(CODERS.claude));
      expect(CODERS[id].command("standard")[0]).toBe("claude");
    }
    expect(coderImage(CODERS.codex)).not.toBe(coderImage(CODERS.claude));
  });
});

describe("the account and the model of a plan (ADR 0057)", () => {
  it("lets the owner choose between Z.ai's two models per tier, and nothing for a model on the machine", () => {
    expect(CODER_MODELS.zai.options.map((option) => option.id)).toEqual(["haiku", "sonnet"]);
    expect(CODER_MODELS.zai.tiers).toEqual({ small: "haiku", standard: "sonnet", large: "sonnet" });
    for (const id of ["ollama", "lmstudio"] as const) expect(CODER_MODELS[id]).toEqual({ options: [], tiers: null });
  });

  it("books every plan under a name of its own, so a plan and a company's API stay apart", () => {
    expect(new Set(Object.values(CODER_PROVIDER)).size).toBe(NODE_CODERS.length);
    expect(CODER_PROVIDER.zai).toBe("zai-coding-plan");
  });

  it("shows the chosen model where another plan has its account", () => {
    expect(accountText({ mode: "subscription", label: "qwen3-coder 30b" }, "ollama")).toBe("Modell „qwen3-coder 30b“");
    expect(accountText({ mode: "subscription", label: "GLM Pro" }, "zai")).toBe("Abo „GLM Pro“");
    expect(codersText({ containers: true, coders: ["claude", "ollama"], accounts: [{ coder: "claude", mode: "subscription", label: "Max privat" }, { coder: "ollama", mode: "subscription", label: "qwen3-coder 30b" }] }))
      .toBe("Claude Code (Abo „Max privat“), Ollama (lokal) (Modell „qwen3-coder 30b“)");
  });
});

describe("who gets a project's code", () => {
  it("never is a provider that may evaluate it when the data policy is strict, not even by the project's choice", () => {
    expect(coderAllowed("zai", true)).toBe(false);
    expect(pickCoder(["claude", "zai"], { coder: "zai", strict: true })).toBeNull();
    expect(pickCoder(["claude", "zai"], { coder: "zai", strict: false })).toBe("zai");
    // Without a choice a strict project stays with Claude Code, whatever else is signed in.
    expect(pickCoder(["zai", "ollama"], { coder: null, strict: true })).toBeNull();
  });

  it("may always be a model on the machine itself, but only when the project chose it", () => {
    expect(pickCoder(["claude", "ollama"], { coder: "ollama", strict: true })).toBe("ollama");
    expect(pickCoder(["lmstudio"], { coder: "lmstudio", strict: false })).toBe("lmstudio");
    expect(pickCoder(["ollama", "lmstudio"], { coder: null, strict: false })).toBeNull();
    expect(pickCoder(["ollama", "claude"], { coder: null, strict: true })).toBe("claude");
  });

  it("goes to the subscriptions in their order when the project is open and chose nothing", () => {
    expect(pickCoder(["zai", "copilot"], { coder: null, strict: false })).toBe("copilot");
    expect(pickCoder(["ollama", "zai"], { coder: null, strict: false })).toBe("zai");
  });

  it("says what a local model lacks in its own words", () => {
    expect(coderLostCause("zai", "limit")).toBe("Das Kontingent von Z.ai GLM ist aufgebraucht.");
    expect(coderLostCause("ollama", "auth")).toContain("Modellserver");
  });
});

describe("a model on the machine itself", () => {
  it("is offered only while its server answers, on the node and again on the platform", () => {
    expect(offeredCoders(["claude", "ollama", "lmstudio"], [{ name: "LM Studio" }])).toEqual(["claude", "lmstudio"]);
    expect(offeredCoders(["ollama"], [])).toEqual([]);
    expect(offeredOnPlatform(["claude", "ollama"], [])).toEqual(["claude"]);
    expect(offeredOnPlatform(["claude", "ollama"], [{ name: "Ollama" }])).toEqual(["claude", "ollama"]);
    const choices = (services: { name: string; models: string[] }[]) => loginChoices(scanClis({ home: "/nowhere", path: "" }), [], services).map((choice) => choice.coder);
    expect(choices([])).toEqual(["claude", "codex", "copilot", "zai"]);
    expect(choices([{ name: "Ollama", models: ["qwen3-coder:30b"] }])).toEqual(["claude", "codex", "copilot", "zai", "ollama"]);
  });

  it("is asked through the run's proxy; its container gets no name for the machine and no provider's host", () => {
    // What the proxy passes on, and that nothing else of the machine is reachable: tests/node-egress.test.ts.
    for (const id of ["ollama", "lmstudio"] as const) {
      expect(CODERS[id].env.ANTHROPIC_BASE_URL).toBe("http://egress:3128");
      expect(CODERS[id].hosts).toEqual([]);
      expect(args(id).join(" ")).not.toMatch(/--add-host|host\.docker\.internal|11434|:1234/);
    }
    expect(CODERS.zai.hosts).toEqual(["api.z.ai"]);
  });

  it("is the model the owner chose, for every tier, with nothing secret in the session", async () => {
    const directory = mkdtempSync(join(tmpdir(), "ugur-vault-test-"));
    folders.push(directory);
    const vault = new CoderVault(NODE, "passphrase", directory);
    expect(await vault.write("ollama", CODERS.ollama.extract(" qwen3-coder:30b\n")!)).toBe(true);
    expect(vault.available()).toEqual(["ollama"]);
    const session = (await vault.open(CODERS.ollama))!;
    expect(session.secrets).toEqual([]);
    expect(session.mounts).toEqual([]);
    expect(Object.keys(session.env).sort()).toEqual(["ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL"]);
    expect(new Set(Object.values(session.env))).toEqual(new Set(["qwen3-coder:30b"]));
    // No model in the command: the variables carry it, the same for every tier.
    for (const tier of CODER_TIERS) expect(CODERS.ollama.command(tier)).not.toContain("--model");
    expect(args("ollama", session.env).join(" ")).not.toContain("qwen3-coder");
    expect([modelName("openai/gpt-oss-20b"), modelName("a b"), modelName("$(rm -rf)"), modelName("")]).toEqual(["openai/gpt-oss-20b", null, null, null]);
  });

  it("is asked for before the container starts: a missing server or model is said at once", async () => {
    const session = { env: { ANTHROPIC_MODEL: "qwen3-coder:30b" } };
    served(null);
    expect(await localModels(OLLAMA)).toBeNull();
    expect(await localProblem(CODERS.ollama, session)).toContain("Ollama antwortet auf diesem Rechner nicht");
    served(["llama3.2:3b"]);
    expect(await localProblem(CODERS.ollama, session)).toContain("hat das gewählte Modell „qwen3-coder:30b“ nicht mehr");
    served(["qwen3-coder:30b"]);
    expect(await localProblem(CODERS.ollama, session)).toBeNull();
    // Every other plan has no server to ask.
    expect(await localProblem(CODERS.claude, { env: {} })).toBeNull();
  });

  it("rests when its server is not running, and the agent says so", () => {
    expect(workplaceReport("dev", true, ["claude"], ["ollama"])).toEqual([
      "Programmiert mit deinem Abo: Claude Code.",
      "Gewählt, aber der Modellserver läuft gerade nicht: Ollama (lokal).",
      "Arbeitsbereit: Tickets kommen von selbst, sobald ein Projekt sie auf deinen Rechnern umsetzt; ist kein Abo frei, mit den Plattform-Modellen.",
    ]);
    expect(workplaceReport("dev", true, ["ollama"])[0]).toBe("Programmiert mit: Ollama (lokal).");
    // Without a running plan the machine still works, with the platform's models (D2).
    expect(workplaceReport("dev", true, [], ["ollama"]).at(-1)).toContain("Arbeitsbereit");
  });

  it("counts a server that went away during a run like a dead sign-in", () => {
    // Claude Code's own words, from runs in its container on 01.12.2026.
    expect(CODERS.ollama.failure("API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)")).toBe("auth");
    expect(CODERS.lmstudio.failure("There's an issue with the selected model (probe-model:latest). It may not exist or you may not have access to it.")).toBe("auth");
    expect(CODERS.lmstudio.failure("something else went wrong")).toBeUndefined();
  });
});

describe("Claude Code with Z.ai's coding plan", () => {
  it("sends its key to Z.ai's fixed address and to nobody else", () => {
    const zai = args("zai", { ANTHROPIC_AUTH_TOKEN: "GEHEIM" });
    expect(zai).toEqual(expect.arrayContaining(["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL=https://api.z.ai/api/anthropic"]));
    const line = zai.join(" ");
    expect(line).not.toContain("GEHEIM");
    // Neither Anthropic's key nor the Anthropic plan's token travels with it.
    expect(line).not.toMatch(/ANTHROPIC_API_KEY|CLAUDE_CODE_OAUTH_TOKEN/);
    // And the Anthropic plan is not sent anywhere but to Anthropic.
    expect(args("claude", { CLAUDE_CODE_OAUTH_TOKEN: "x" }).join(" ")).not.toMatch(/ANTHROPIC_BASE_URL|ANTHROPIC_AUTH_TOKEN/);
  });

  it("maps the tiers through Claude Code's aliases to the models Z.ai names", () => {
    expect(CODER_TIERS.map((tier) => CODERS.zai.command(tier)[3])).toEqual(["haiku", "sonnet", "sonnet"]);
    // The owner may choose between the two aliases per tier (ADR 0057); a Claude model's name never goes to Z.ai.
    expect(CODERS.zai.command("large", "haiku")[3]).toBe("haiku");
    expect(CODERS.zai.command("small", "claude-opus-5-5")[3]).toBe("haiku");
    expect(CODERS.ollama.command("standard", "sonnet")).toEqual(CODERS.ollama.command("standard"));
    expect([CODERS.zai.env.ANTHROPIC_DEFAULT_HAIKU_MODEL, CODERS.zai.env.ANTHROPIC_DEFAULT_SONNET_MODEL, CODERS.zai.env.ANTHROPIC_DEFAULT_OPUS_MODEL]).toEqual([ZAI_MODELS.small, ZAI_MODELS.standard, ZAI_MODELS.large]);
  });

  it("takes a key only as one word and never another provider's token", () => {
    const key = `${"0123456789abcdef".repeat(2)}.AbCdEf0123456789`;
    expect(extractZaiKey(` ${key}\n`)).toBe(key);
    expect(extractZaiKey(`Dein Schlüssel: ${key} (kopiert)`)).toBe(key);
    expect(extractZaiKey("das ist kein Schlüssel sondern ein Satz")).toBeNull();
    expect(extractZaiKey(`sk-ant-${"oat01"}-${"x".repeat(90)}`)).toBeNull();
    expect(extractZaiKey(`github_pat_${"A1_".repeat(20)}`)).toBeNull();
  });

  it("reads Z.ai's words for a used-up plan and a dead key", () => {
    expect(CODERS.zai.failure('API Error: 429 {"error":{"code":"1308","message":"Usage limit reached for 5 hour. Your limit will reset at 2026-12-01 18:00:00"}}')).toBe("limit");
    expect(CODERS.zai.failure("Weekly/Monthly Limit Exhausted. Your limit will reset at 2026-12-07")).toBe("limit");
    expect(CODERS.zai.failure("API Error: 401 token expired or incorrect")).toBe("auth");
    expect(CODERS.zai.failure("TypeError: x is not a function")).toBeUndefined();
  });

  it("warns the owner before the sign-in, in the terms' own limits", () => {
    expect(CODERS.zai.caution).toContain("unbeaufsichtigten Läufen");
    expect(CODERS.claude.caution).toBeUndefined();
  });
});

describe("a sign-in the provider refuses", () => {
  // The line Claude Code 2.1.332 wrote for an invented key at Z.ai, 01.12.2026; it would retry ten times.
  const retry = (attempt: number, status: number | null, error: string) =>
    JSON.stringify({ type: "system", subtype: "api_retry", attempt, max_retries: 10, retry_delay_ms: 598, error_status: status, error, session_id: "s", uuid: "u" });

  it("ends the run at the second refusal instead of after three minutes of retries", () => {
    const reader = new CoderStream();
    expect(reader.push(`${retry(1, 401, "authentication_failed")}\n`)).toEqual([]);
    expect(reader.push(`${retry(2, 401, "authentication_failed")}\n`)).toEqual([
      { items: [], result: { text: "Der Anbieter lehnt die Anmeldung ab (HTTP 401, authentication_failed).", ok: false }, failure: "auth" },
    ]);
  });

  it("lets Claude Code retry what can pass: a busy provider or a connection that dropped", () => {
    const reader = new CoderStream();
    expect(reader.push(`${retry(4, 429, "rate_limit")}\n${retry(5, null, "unknown")}\n`)).toEqual([]);
  });
});

describe("a key without a known shape", () => {
  it("is removed from everything the CLI wrote, by value", () => {
    const key = `${"0123456789abcdef".repeat(2)}.AbCdEf0123456789`;
    const lines = [{ items: [{ kind: "tool_result" as const, step: 1, callId: "c", ok: true, preview: `ANTHROPIC_AUTH_TOKEN=${key}` }], delta: `x ${key} y`, result: { text: key, ok: true } }];
    const clean = withoutSecrets(lines, [key]);
    expect(JSON.stringify(clean)).not.toContain(key);
    expect(clean[0]!.delta).toBe("x [geschwärzt] y");
    expect(withoutSecrets(`stderr ${key}`, [key])).toBe("stderr [geschwärzt]");
    // Nothing to remove: the lines pass unchanged, and a short word is not taken for a secret.
    expect(withoutSecrets(lines, [])).toBe(lines);
    expect(withoutSecrets("ollama", ["ollama"])).toBe("ollama");
  });
});
