import { CoderStream } from "../commands/coder-stream.ts";
import { CLAUDE_ENV, CLAUDE_PACKAGE, CLAUDE_VERSION, claudeCommand } from "./claude.ts";
import { LOCAL_MODEL_ENV } from "../egress/egress.ts";
import { LM_STUDIO, type LocalService, modelName, OLLAMA } from "./local.ts";
import { commonFailure, type CoderAdapter, type CoderFailure, type CoderTier } from "./port.ts";

/**
 * Claude Code with another plan than Anthropic's (ADR 0052, addendum 3). The program, its image and the way its
 * output is read stay the same; what changes is where it sends the code and what it signs in with. Every address is
 * fixed here: neither a job nor the platform can point the CLI and its key somewhere else.
 *
 * Anthropic documents ANTHROPIC_BASE_URL and ANTHROPIC_AUTH_TOKEN, and says that it does not support other models
 * behind them. None of these plans gets the Anthropic token: a session carries exactly one plan's sign-in.
 */
const claudeCode = { cli: "claude", package: CLAUDE_PACKAGE, version: CLAUDE_VERSION, reader: () => new CoderStream() } as const;

/**
 * Z.ai's key in a copied text. Its shape is not documented, so nothing is assumed beyond "one word": the key is tested
 * in the container before it is stored. A token of another provider is refused here: it must never be sent to Z.ai.
 */
export function extractZaiKey(text: string): string | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const key = words.length === 1 ? words[0]! : words.find((word) => /^[0-9a-f]{32}\.[A-Za-z0-9]{8,}$/.test(word));
  if (!key || !/^[A-Za-z0-9._-]{24,200}$/.test(key)) return null;
  return /^(sk-ant-|sk-proj-|github_pat_|gh[pousr]_|eyJ)/.test(key) ? null : key;
}

/** Z.ai's own words for a used-up plan (docs.z.ai/api-reference/api-code, codes 1308 to 1317 and 1113). */
const ZAI_LIMIT = /limit exhausted|insufficient balance|fair usage policy/i;

/**
 * Z.ai's GLM Coding Plan through its Anthropic-compatible endpoint. The model names and the timeout are the ones Z.ai's
 * page for Claude Code gives (docs.z.ai/devpack/tool/claude, manual configuration); the tiers stay Claude Code's
 * aliases, which these variables resolve.
 */
const ZAI_HOST = "api.z.ai";
export const ZAI_MODELS = { small: "glm-5.3-flash[1m]", standard: "glm-5.4[1m]", large: "glm-5.4[1m]" } as const;
/**
 * What a tier asks Claude Code for. Two aliases are enough: Z.ai's page maps "sonnet" and "opus" to the same model, so
 * a critical ticket gets no other one than a standard ticket. The owner may choose between the two per tier (ADR 0057).
 */
const ZAI_ALIASES: Record<CoderTier, string> = { small: "haiku", standard: "sonnet", large: "sonnet" };
const ZAI_ALIAS = /^(haiku|sonnet)$/;

export const zai: CoderAdapter = {
  ...claudeCode,
  id: "zai",
  label: "Z.ai GLM",
  credential: { kind: "env", variable: "ANTHROPIC_AUTH_TOKEN" },
  env: {
    ...CLAUDE_ENV,
    ANTHROPIC_BASE_URL: `https://${ZAI_HOST}/api/anthropic`,
    API_TIMEOUT_MS: "3000000",
    ANTHROPIC_DEFAULT_HAIKU_MODEL: ZAI_MODELS.small,
    ANTHROPIC_DEFAULT_SONNET_MODEL: ZAI_MODELS.standard,
    ANTHROPIC_DEFAULT_OPUS_MODEL: ZAI_MODELS.large,
  },
  hosts: [ZAI_HOST],
  instructions: "Lege in deinem Z.ai-Konto unter „API Keys“ einen Schlüssel für deinen GLM Coding Plan an und kopiere ihn (nur den Schlüssel, ohne Text drumherum).",
  caution:
    "Z.ai erlaubt den GLM Coding Plan nur in unterstützten Werkzeugen; Claude Code gehört dazu. Zu unbeaufsichtigten Läufen sagen die Bedingungen nichts; bei einem Verstoß kann Z.ai das Kontingent kürzen oder das Konto sperren. Bei privaten Konten darf Z.ai Inhalte zur Verbesserung seiner Dienste verarbeiten: Projekte mit strenger Datenrichtlinie gehen deshalb nie an Z.ai.",
  extract: extractZaiKey,
  // A Claude model's name would mean nothing to Z.ai: only the two aliases its variables resolve.
  accepts: (model) => ZAI_ALIAS.test(model),
  command: (tier, model) => claudeCommand(model && ZAI_ALIAS.test(model) ? model : ZAI_ALIASES[tier]),
  failure: (output): CoderFailure | undefined => commonFailure(output) ?? (ZAI_LIMIT.test(output.slice(-2_000)) ? "limit" : undefined),
};

/**
 * A server that is gone or no longer has the model: the plan is left out like one whose sign-in died. Claude Code's own
 * words, read from runs of 2.1.332 on 01.12.2026: "API Error: Connection refused — a firewall or proxy may be blocking
 * it (ECONNREFUSED)" and "There's an issue with the selected model (…). It may not exist or you may not have access".
 */
const LOCAL_GONE = /connection refused|ECONNREFUSED|issue with the selected model/i;

/**
 * Claude Code with a model on this machine. Its container reaches the package registries and, through the run's proxy,
 * the model server's model calls; no host of any provider. So this is the strictest place a project's code can go. The model is the one the owner chose at sign-in, for every
 * tier: a machine usually holds one model in memory, and swapping costs minutes. The context window is the server's
 * setting; Claude Code is told 64k, the least both servers' pages ask for it.
 */
function local(id: "ollama" | "lmstudio", label: string, service: LocalService, token: string, env: Record<string, string>, instructions: string): CoderAdapter {
  return {
    ...claudeCode,
    id,
    label,
    credential: {
      kind: "local",
      variable: "ANTHROPIC_MODEL",
      // The aliases too: Claude Code uses "haiku" for work in the background and for its subagents.
      also: ["ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL"],
      service,
    },
    // The token is the placeholder the server's page names; it is no secret and the server ignores it.
    env: { ...CLAUDE_ENV, ...LOCAL_MODEL_ENV, ANTHROPIC_AUTH_TOKEN: token, CLAUDE_CODE_MAX_CONTEXT_TOKENS: "64000", ...env },
    hosts: [],
    instructions,
    extract: modelName,
    // The model is the one chosen on the machine; the platform has nothing to choose here.
    accepts: () => false,
    command: () => claudeCommand(),
    failure: (output): CoderFailure | undefined => commonFailure(output) ?? (LOCAL_GONE.test(output.slice(-2_000)) ? "auth" : undefined),
  };
}

export const ollama = local(
  "ollama", "Ollama (lokal)", OLLAMA, "ollama", {},
  "Starte Ollama (ab 0.14) und lade ein Modell, das Werkzeuge aufrufen kann (ollama pull <modell>). Stelle das Kontextfenster auf mindestens 64k: OLLAMA_CONTEXT_LENGTH=64000, der Standard von 4096 reicht nicht. Unter Linux muss Ollama für Docker erreichbar sein: OLLAMA_HOST=0.0.0.0:11434.",
);

export const lmstudio = local(
  "lmstudio", "LM Studio (lokal)", LM_STUDIO, "lmstudio", { CLAUDE_CODE_ATTRIBUTION_HEADER: "0" },
  "Starte den Server von LM Studio (ab 0.4.1; lms server start --port 1234) und lade ein Modell, das Werkzeuge aufrufen kann, mit mindestens 64k Kontext. Unter Linux muss der Server für Docker erreichbar sein (lms server start --bind 0.0.0.0). Verlangt der Server eine Anmeldung, geht dieser Weg noch nicht.",
);

/**
 * Claude Code with the platform's own models (dauerbetrieb-plan.md, D2): the last link of a machine's chain, taken when
 * its plans are held back or signed out. Its model calls go to the API this node is paired with, under the job's path
 * and with the job's one-time token (apps/api nodes/model-gateway.ts); the router there picks the model with the
 * role's floor and the project's data policy. Nothing to sign in, no plan to measure.
 */
const PLATFORM_BUSY = /overloaded|ausgelastet/i;

export const platform: CoderAdapter = {
  ...claudeCode,
  id: "platform",
  label: "Plattform-Modelle",
  credential: { kind: "job" },
  // The router can take minutes when it has to try several models; Claude Code would give up after ten.
  env: { ...CLAUDE_ENV, API_TIMEOUT_MS: "1800000", CLAUDE_CODE_MAX_CONTEXT_TOKENS: "120000" },
  // The API's host comes from the node's own pairing, never from the job (node-implement.ts).
  hosts: [],
  instructions: "Keine Anmeldung nötig: Der Rechner nutzt die Modelle der Plattform, sobald seine Abos zurückgehalten sind.",
  extract: () => null,
  // The router chooses; a model name from the job would mean nothing here.
  accepts: () => false,
  command: () => claudeCommand("sonnet"),
  failure: (output): CoderFailure | undefined => commonFailure(output) ?? (PLATFORM_BUSY.test(output.slice(-2_000)) ? "limit" : undefined),
};
