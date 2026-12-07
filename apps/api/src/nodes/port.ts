import type { StepResult } from "../workstation/port.ts";

/**
 * The seam to one registered local node (ADR 0042). Presence comes over its WebSocket; since L1 a node can also run
 * a check job (local-developer-plan.md): the platform names the steps, the node runs them in a fresh container and
 * sends the result back over the same socket.
 */
export interface NodeSessionPort {
  fetch(request: Request): Promise<Response>;
  revoke(): Promise<void>;
  /** Sends the job to the connected node and waits for its result; null when no authenticated socket is open. */
  run(job: NodeJob): Promise<NodeJobResult | null>;
  /** Hands an implementation or a question to the node without waiting (it runs for minutes); false when the node is not connected. */
  dispatch(job: ImplementJob | AskJob): Promise<boolean>;
}

export function nodeSessionName(nodeId: string): string {
  return `node:${nodeId}`;
}

/** Package managers a node may start; every step's argv begins with one of them, never with a shell. */
export const NODE_PROGRAMS = ["pnpm", "npm", "yarn"] as const;
export type NodeProgram = (typeof NODE_PROGRAMS)[number];

/** One step as the platform decided it: from the allowlist in workstation/commands.ts, never from a model. */
export interface NodeStep {
  name: string;
  argv: string[];
  timeoutSeconds: number;
  /** Only installing may reach the network (package registries); every other step runs without one. */
  network: boolean;
}

/** Version 1 of the job contract. The node refuses anything else. */
export interface NodeJob {
  version: 1;
  id: string;
  repo: string;
  /** Exact commit; the node checks out nothing else. */
  sha: string;
  steps: NodeStep[];
  /** Wall time of the whole job; the node kills its container after it. */
  maxSeconds: number;
  maxOutputChars: number;
  /**
   * Where the node fetches the source archive: a path on the API it is connected to (the node adds its own origin,
   * so a job can never send it elsewhere), with this job's one-time token. Never GitHub itself.
   */
  source: { path: string; token: string };
}

export interface NodeJobResult {
  id: string;
  ok: boolean;
  /** "source", a step name, or "timeout". */
  failedAt: string | null;
  steps: StepResult[];
  durationMs: number;
}

/** Validates a step list against the contract; used by the platform before sending and by the node before running. */
export function validSteps(steps: unknown): steps is NodeStep[] {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 4) return false;
  return steps.every((step) => {
    if (!step || typeof step !== "object") return false;
    const { name, argv, timeoutSeconds, network } = step as Record<string, unknown>;
    return (
      typeof name === "string" && /^[a-z]{1,20}$/.test(name) &&
      Array.isArray(argv) && argv.length >= 2 && argv.length <= 8 &&
      NODE_PROGRAMS.includes(argv[0] as NodeProgram) &&
      argv.every((part) => typeof part === "string" && /^[A-Za-z0-9@._:=/-]{1,60}$/.test(part)) &&
      typeof timeoutSeconds === "number" && timeoutSeconds > 0 && timeoutSeconds <= 600 &&
      typeof network === "boolean"
    );
  });
}

/**
 * The plans a node may work with as the developer (ADR 0052), in the order they are taken when a project chose none.
 * An id names a plan and with it who receives the code, not a program: "zai", "ollama" and "lmstudio" all run Claude
 * Code (addendum 3). The node's list is the same (tooling/cli coders/port.ts); a test holds them equal.
 * "platform" comes last: Claude Code with the platform's own models (nodes/model-gateway.ts), taken when every plan of
 * the machine is held back or signed out (dauerbetrieb-plan.md, D2).
 */
export const NODE_CODERS = ["claude", "codex", "copilot", "zai", "ollama", "lmstudio", "platform"] as const;
export type NodeCoder = (typeof NODE_CODERS)[number];
export const CODER_LABELS: Record<NodeCoder, string> = { claude: "Claude Code", codex: "Codex", copilot: "GitHub Copilot", zai: "Z.ai GLM", ollama: "Ollama (lokal)", lmstudio: "LM Studio (lokal)", platform: "Plattform-Modelle" };

export function isNodeCoder(value: unknown): value is NodeCoder {
  return NODE_CODERS.includes(value as NodeCoder);
}

/**
 * Where a plan sends a project's code.
 * - plan: one of the owner's subscriptions with the CLI's own provider (Anthropic, OpenAI, GitHub).
 * - open: a provider that may evaluate what it receives (ADR 0033). Never for a project with a strict data policy,
 *   not even when the project chose it.
 * - local: a model server on the machine itself. Nothing leaves the computer, so this is the strictest place there is
 *   and every policy allows it. It is taken only when a project chose it: whether such a model gets a ticket done is
 *   not measured, so it never is the silent default.
 * - platform: the platform's model router. It applies the project's data policy itself (privateContent), so every
 *   policy allows it; it has no plan quota, only the router's mode, budget and the role's quality floor.
 */
export type CoderPlace = "plan" | "open" | "local" | "platform";
export const CODER_PLACES: Record<NodeCoder, CoderPlace> = { claude: "plan", codex: "plan", copilot: "plan", zai: "open", ollama: "local", lmstudio: "local", platform: "platform" };
/** The model server a local plan needs, as a node's heartbeat names it (localModelServices). */
export const CODER_SERVICES: Partial<Record<NodeCoder, string>> = { ollama: "Ollama", lmstudio: "LM Studio" };

/** Whether a project's data policy lets its code go to this plan at all. */
export function coderAllowed(coder: NodeCoder, strict: boolean): boolean {
  return !(strict && CODER_PLACES[coder] === "open");
}

/** A node counts as reachable while its last heartbeat is this recent; it sends one every 4 minutes. */
export const SEEN_WITHIN_SECONDS = 12 * 60;
/** Set while a CLI on a node is left out: its quota is used up or its sign-in failed (nodes/implement.ts). */
export const coderOutKey = (nodeId: string, coder: NodeCoder) => `node-coder-out:${nodeId}:${coder}`;

/** How demanding a ticket is; the node's adapter maps it to its own models. */
export const CODER_TIERS = ["small", "standard", "large"] as const;
export type CoderTier = (typeof CODER_TIERS)[number];

/**
 * The planned model class of a ticket (ADR 0043) as the CLI's tier. "standard" is the rule (Claude Code: Sonnet):
 * only a ticket classified as mechanical or simple goes lower, only a critical one higher. A ticket QA sent back
 * (`escalated`) runs one tier higher than planned: the cheaper model had its try.
 */
export function coderTier(modelTier: string | null | undefined, escalated = false): CoderTier {
  const planned: CoderTier = modelTier === "T0" || modelTier === "T1" ? "small" : modelTier === "T4" ? "large" : "standard";
  return escalated ? CODER_TIERS[Math.min(CODER_TIERS.indexOf(planned) + 1, CODER_TIERS.length - 1)]! : planned;
}

/**
 * What a CLI can be told to use for a tier (ADR 0057). The platform owns this list and the tenant's choice from it; the
 * node only checks the shape its adapter accepts, so a new model needs no new agent. Claude Code takes aliases (the
 * newest model of a family the plan offers) or one exact model; Codex thinks more or less on its standard model;
 * Copilot has nothing to choose.
 */
export interface CoderModelOption {
  id: string;
  label: string;
  note?: string;
}

export const CODER_MODELS: Record<NodeCoder, { options: readonly CoderModelOption[]; tiers: Record<CoderTier, string> | null }> = {
  claude: {
    options: [
      { id: "haiku", label: "Haiku", note: "neuestes Haiku des Abos; schnell, schont das Kontingent" },
      { id: "sonnet", label: "Sonnet", note: "neuestes Sonnet des Abos; die Regel" },
      { id: "opus", label: "Opus", note: "neuestes Opus des Abos; engstes Kontingent" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", note: "feste Version" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", note: "feste Version" },
      { id: "claude-opus-5-5", label: "Claude Opus 5.5", note: "feste Version" },
      { id: "claude-fable-5-2", label: "Claude Fable 5.2", note: "feste Version; nur wenn das Abo es anbietet" },
    ],
    tiers: { small: "haiku", standard: "sonnet", large: "opus" },
  },
  codex: {
    options: [
      { id: "low", label: "Wenig Nachdenken", note: "Standardmodell von Codex" },
      { id: "medium", label: "Mittleres Nachdenken", note: "Standardmodell von Codex" },
      { id: "high", label: "Viel Nachdenken", note: "Standardmodell von Codex" },
    ],
    tiers: { small: "low", standard: "medium", large: "high" },
  },
  copilot: { options: [], tiers: null },
  // Claude Code's two aliases, which Z.ai's variables resolve (tooling/cli coders/claude-plans.ts); a critical ticket
  // gets the same model as a standard one, because Z.ai's page names one model for both.
  zai: {
    options: [
      { id: "haiku", label: "GLM-5.3-Flash", note: "schnell, schont das Kontingent" },
      { id: "sonnet", label: "GLM-5.4", note: "die Regel" },
    ],
    tiers: { small: "haiku", standard: "sonnet", large: "sonnet" },
  },
  // The model is chosen on the machine, where it is loaded; the platform has nothing to choose.
  ollama: { options: [], tiers: null },
  lmstudio: { options: [], tiers: null },
  // The platform's router chooses, with the role's alias and the ticket's tier.
  platform: { options: [], tiers: null },
};

/** A model as a job may name it; which ones a CLI takes is its adapter's check. */
export const CODER_MODEL_ID = /^[a-z0-9][a-z0-9.-]{0,59}$/;

/** How a CLI is signed in on a node: with the owner's plan, or with an API key that is billed per token. */
export const CODER_MODES = ["subscription", "api"] as const;
export type CoderMode = (typeof CODER_MODES)[number];

/**
 * Which account stands behind a CLI's sign-in on a node (ADR 0057): the owner's own name for it, never a credential.
 * Two machines with the same name use the same plan, and usage adds up under it.
 */
export interface CoderAccount {
  coder: NodeCoder;
  mode: CoderMode;
  label: string;
}

export const DEFAULT_ACCOUNT_LABEL = "Abo";

/** The accounts a node names, cut to known CLIs and plain names. */
export function safeAccounts(value: unknown): CoderAccount[] {
  if (!Array.isArray(value)) return [];
  const accounts: CoderAccount[] = [];
  for (const item of value.slice(0, NODE_CODERS.length * 2)) {
    const { coder, mode, label } = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    if (!isNodeCoder(coder) || accounts.some((account) => account.coder === coder)) continue;
    const name = typeof label === "string" ? label.replace(/[^\p{L}\p{N} ._@+-]/gu, "").trim().slice(0, 40) : "";
    accounts.push({ coder, mode: mode === "api" ? "api" : "subscription", label: name || DEFAULT_ACCOUNT_LABEL });
  }
  return accounts;
}

/** The plans a node says it is signed in with, cut to the known ones. */
export function safeCoders(value: unknown): NodeCoder[] {
  return Array.isArray(value) ? NODE_CODERS.filter((coder) => value.includes(coder)) : [];
}

/** A plan with a model on the machine counts only while the node reports its server in the same heartbeat. */
export function offeredCoders(coders: readonly NodeCoder[], services: readonly { name: string }[]): NodeCoder[] {
  return coders.filter((coder) => !CODER_SERVICES[coder] || services.some((service) => service.name === CODER_SERVICES[coder]));
}

/** The AI CLIs a node found on its machine: names only, for display. */
export function safeClis(value: unknown): { id: string; desktopLogin: boolean }[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).flatMap((item: unknown) => {
    const { id, desktopLogin } = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return typeof id === "string" && /^[a-z0-9-]{1,30}$/.test(id) ? [{ id, desktopLogin: desktopLogin === true }] : [];
  });
}

/**
 * The plan that takes a ticket on one node. A project's own choice is final: its code goes to no other provider, and
 * to this one only when the data policy allows it (coderAllowed). Without a choice, a project with a strict data
 * policy stays with Claude Code, as before there were others; an open one takes the first that is signed in and has
 * quota left. A local model is never taken without a choice (CODER_PLACES).
 */
export function pickCoder(available: readonly NodeCoder[], project: { coder: NodeCoder | null; strict: boolean }): NodeCoder | null {
  const allowed: readonly NodeCoder[] = project.coder
    ? coderAllowed(project.coder, project.strict) ? [project.coder] : []
    : project.strict ? ["claude", "platform"] : NODE_CODERS.filter((coder) => CODER_PLACES[coder] !== "local");
  return allowed.find((coder) => available.includes(coder)) ?? null;
}

/** Why a plan gave a job back, in a sentence for the owner: a subscription has a quota and a sign-in, a local model has a server. */
export function coderLostCause(coder: NodeCoder, reason: "limit" | "auth"): string {
  const label = CODER_LABELS[coder];
  if (CODER_PLACES[coder] === "local") return `${label} antwortet auf dem Rechner nicht: Der Modellserver läuft nicht, oder das gewählte Modell fehlt.`;
  return reason === "limit" ? `Das Kontingent von ${label} ist aufgebraucht.` : `${label} ist auf diesem Rechner nicht mehr angemeldet.`;
}

/**
 * An implementation job (L3): the coding CLI works on a fresh checkout of `sha` in a container, the node returns the
 * changed files and its own check of them. The node never pushes; the platform commits through the GitHub App.
 */
export interface ImplementJob {
  version: 1;
  kind: "implement";
  id: string;
  repo: string;
  sha: string;
  coder: NodeCoder;
  tier?: CoderTier;
  /** The owner's choice for this tier (CODER_MODELS); an agent from before it only reads the tier. */
  model?: string;
  /** Ticket, criteria, handoffs and rules, as the cloud developer would get them. */
  prompt: string;
  maxSeconds: number;
  source: { path: string; token: string };
}

export interface ChangedFile {
  path: string;
  content?: string;
  delete?: boolean;
}

export interface ImplementResult {
  id: string;
  ok: boolean;
  /** What the CLI said at the end, including its "Übergabe:". */
  summary: string;
  files: ChangedFile[];
  /** The node's check of the changed tree: install and the "check" script, or no_check without one. */
  verify: { state: "passed" | "failed" | "no_check"; steps: StepResult[] };
  durationMs: number;
  /** The plan's quota is used up, or the sign-in no longer counts: another CLI or the cloud takes the step. */
  reason?: "limit" | "auth";
}

export function validImplementJob(value: unknown): value is ImplementJob {
  return !!value && typeof value === "object" && (value as Record<string, unknown>).kind === "implement" && validJobBase(value as Record<string, unknown>);
}

/**
 * What a node's agent can be asked to do beyond check jobs. An agent closes its connection on a message it does not
 * know, so the platform sends a kind only to a node that names it with its heartbeat (`capabilities.jobs`). Agents
 * from before the list implement and do not answer questions.
 */
export const NODE_JOB_KINDS = ["implement", "ask"] as const;
export type NodeJobKind = (typeof NODE_JOB_KINDS)[number];

/** The kinds a node says it takes, cut to the known ones. */
export function safeJobs(value: unknown): NodeJobKind[] {
  return Array.isArray(value) ? NODE_JOB_KINDS.filter((kind) => value.includes(kind)) : [];
}

/**
 * A question in a conversation (ADR 0055): the coding CLI reads a fresh checkout of `sha` in a container, as for an
 * implementation, and answers with text. It changes nothing: the node throws the tree away and returns no files.
 */
export interface AskJob {
  version: 1;
  kind: "ask";
  id: string;
  repo: string;
  sha: string;
  coder: NodeCoder;
  tier?: CoderTier;
  model?: string;
  /** Rules, the conversation so far and the new message. */
  prompt: string;
  maxSeconds: number;
  source: { path: string; token: string };
}

export interface AskResult {
  id: string;
  ok: boolean;
  /** The CLI's answer; on a failure what it said last. */
  text: string;
  /** Files the CLI changed against the rule; the node dropped them and only says how many. */
  discarded: number;
  durationMs: number;
  reason?: "limit" | "auth";
}

const validJobBase = (job: Record<string, unknown>): boolean => {
  const source = job.source as Record<string, unknown> | undefined;
  return (
    job.version === 1 &&
    typeof job.id === "string" && /^[0-9a-f-]{36}$/.test(job.id) &&
    typeof job.repo === "string" && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(job.repo) &&
    typeof job.sha === "string" && /^[0-9a-f]{40}$/.test(job.sha) &&
    isNodeCoder(job.coder) &&
    (job.tier === undefined || CODER_TIERS.includes(job.tier as CoderTier)) &&
    (job.model === undefined || (typeof job.model === "string" && CODER_MODEL_ID.test(job.model))) &&
    typeof job.prompt === "string" && job.prompt.length > 0 && job.prompt.length <= 60_000 &&
    typeof job.maxSeconds === "number" && job.maxSeconds > 0 && job.maxSeconds <= 3_600 &&
    !!source && typeof source.path === "string" && /^\/api\/nodes\/jobs\/[0-9a-f-]{36}\/source$/.test(source.path) &&
    typeof source.token === "string" && /^[0-9a-f]{64}$/.test(source.token)
  );
};

export function validAskJob(value: unknown): value is AskJob {
  return !!value && typeof value === "object" && (value as Record<string, unknown>).kind === "ask" && validJobBase(value as Record<string, unknown>);
}

/** An answer as the node sent it, cut to the contract; null when it does not fit. */
export function askResult(value: unknown): AskResult | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || typeof raw.ok !== "boolean") return null;
  return {
    id: raw.id,
    ok: raw.ok,
    text: typeof raw.text === "string" ? raw.text.slice(-24_000) : "",
    discarded: whole(raw.discarded, 10_000),
    durationMs: whole(raw.durationMs),
    ...(raw.reason === "limit" || raw.reason === "auth" ? { reason: raw.reason } : {}),
  };
}

/**
 * One step of a coding CLI on a node (ADR 0049), as the node read it from the CLI's stream: text, thinking, a tool
 * call or its result, the tokens of one model turn, and the run's result. The node cuts and redacts previews; the
 * platform checks the shape and the limits again and stores each item as a `coder_step` event.
 */
export type CoderItem =
  | { kind: "text"; step: number; text: string }
  | { kind: "thinking"; step: number; text: string }
  | { kind: "tool_call"; step: number; callId: string; tool: string; args: string }
  | { kind: "tool_result"; step: number; callId: string; ok: boolean; preview: string }
  | { kind: "usage"; step: number; model?: string; tokensIn: number; tokensOut: number; cacheReadTokens: number }
  | { kind: "result"; step: number; ok: boolean; turns: number; durationMs: number; tokensIn: number; tokensOut: number; notionalUsd: number }
  /** The plan's own report about its limit on a turn (ADR 0061, R1); stored as a measurement, not as a step. */
  | { kind: "limit"; step: number; status: "allowed" | "warning" | "rejected"; window: "session" | "week" | null; usedPercent: number | null; resetsAt: number | null };

/** Items per message and characters per text; anything beyond is cut, not refused. */
export const MAX_CODER_ITEMS = 40;
const CODER_TEXT_LIMIT = 4_100;
const CODER_PREVIEW_LIMIT = 700;

const cut = (value: unknown, max: number): string => (typeof value === "string" ? (value.length > max ? `${value.slice(0, max)}…` : value) : "");
const whole = (value: unknown, max = 100_000_000): number => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : 0);

/** The valid items of a node's message, normalised; unknown kinds are dropped. */
export function coderItems(value: unknown): CoderItem[] {
  if (!Array.isArray(value)) return [];
  const items: CoderItem[] = [];
  for (const raw of value.slice(0, MAX_CODER_ITEMS)) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const step = whole(item.step, 10_000);
    switch (item.kind) {
      case "text":
      case "thinking":
        if (typeof item.text === "string" && item.text.trim()) items.push({ kind: item.kind, step, text: cut(item.text, CODER_TEXT_LIMIT) });
        break;
      case "tool_call":
        if (typeof item.tool === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(item.tool)) {
          items.push({ kind: "tool_call", step, callId: cut(item.callId, 80), tool: item.tool, args: cut(item.args, CODER_PREVIEW_LIMIT) });
        }
        break;
      case "tool_result":
        items.push({ kind: "tool_result", step, callId: cut(item.callId, 80), ok: item.ok !== false, preview: cut(item.preview, CODER_PREVIEW_LIMIT) });
        break;
      case "usage":
        items.push({ kind: "usage", step, model: typeof item.model === "string" ? cut(item.model, 80) : undefined, tokensIn: whole(item.tokensIn), tokensOut: whole(item.tokensOut), cacheReadTokens: whole(item.cacheReadTokens) });
        break;
      case "result":
        items.push({ kind: "result", step, ok: item.ok === true, turns: whole(item.turns, 10_000), durationMs: whole(item.durationMs), tokensIn: whole(item.tokensIn), tokensOut: whole(item.tokensOut), notionalUsd: typeof item.notionalUsd === "number" && item.notionalUsd > 0 && item.notionalUsd < 10_000 ? item.notionalUsd : 0 });
        break;
      case "limit":
        if (item.status === "allowed" || item.status === "warning" || item.status === "rejected") {
          const used = typeof item.usedPercent === "number" && Number.isFinite(item.usedPercent) ? Math.min(100, Math.max(0, item.usedPercent)) : null;
          const resets = typeof item.resetsAt === "number" && Number.isFinite(item.resetsAt) && item.resetsAt > 0 ? Math.floor(item.resetsAt) : null;
          items.push({ kind: "limit", step, status: item.status, window: item.window === "session" || item.window === "week" ? item.window : null, usedPercent: used, resetsAt: resets });
        }
        break;
      default:
        break;
    }
  }
  return items;
}
