import { APPROVAL_TTL_SECONDS, approvalHash, describeApproval } from "../approvals.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { liveViewers } from "../live/presence.ts";
import { batchedLive } from "../runtime/live-batch.ts";
import { hubObjectName } from "../tenancy.ts";
import { anyStrict, effectivePolicy } from "../projects/policy.ts";
import { ModelRouter } from "../models/router.ts";
import { AGENTS } from "../agents/registry.ts";
import { AUTOMATIONS, type AutonomyLevel, reaches } from "../policy/catalog.ts";
import { agentLevel, decide, loadProjectPolicy, recordDecision } from "../policy/engine.ts";
import { ticketLevel } from "../policy/mandate.ts";
import { SubrequestBudget } from "../runtime/budget.ts";
import { gh } from "../tools/github.ts";
import type { ToolContext } from "../tools/port.ts";
import { toolByName } from "../tools/registry.ts";
import { finishRun, recordToolCall, startRun } from "../usage/ledger.ts";
import { taskBaseSha } from "../work/base.ts";
import { blockersOf, nodeSeat, type SeatBlocker } from "../work/seats.ts";
import { resumeWaitingSteps, stepFinished, stepLost } from "../workflow/engine.ts";
import { coderModel } from "./coder-models.ts";
import { pauseCoder, pauseText } from "./coder-pause.ts";
import { gateText, planGate, type PlanPolicy, type QuotaClass } from "../usage/plan-gate.ts";
import { quotaView, type QuotaWithGates } from "../usage/plan-policy.ts";
import { coderAccount, type CoderWorker, recordCoderLimit, recordCoderUsage } from "./coder-usage.ts";
import { BUSY, digest, type SourceGrant, sourceGrantKey } from "./executor.ts";
import { sameDigest } from "./routes.ts";
import { ticketBranch, ticketOf } from "../trace/convention.ts";
import { type ChangedFile, type CoderAccount, CODER_LABELS, CODER_PLACES, coderAllowed, coderItems, coderLostCause, coderTier, DEFAULT_ACCOUNT_LABEL, type ImplementJob, type ImplementResult, isNodeCoder, type NodeCoder, type NodeJobKind, coderOutKey, nodeSessionName, pickCoder, safeAccounts, safeCoders, safeJobs } from "./port.ts";

/**
 * The developer on the owner's machine (local-developer-plan.md, L3). The cloud orchestrates; a coding CLI on the
 * node does the work through the owner's subscription. The platform sends the step's prompt, the node returns the
 * changed files with its own check, and the platform commits them through the GitHub App, opens the pull request and
 * records the run. From there the workflow's guards, QA and the merge work exactly as for the cloud developer.
 */
const IMPLEMENT_SECONDS = 25 * 60;
const MAX_FILES = 40;
const pendingKey = (jobId: string) => `node-impl:${jobId}`;
/** The one job a node works on (an implementation or a question), so the platform can tell at once when the node no longer has it. */
export const openJobKey = (nodeId: string) => `node-impl-open:${nodeId}`;
export const IMPLEMENT_PHASES = ["source", "coding", "verify"] as const;
export type ImplementPhase = (typeof IMPLEMENT_PHASES)[number];

interface NodeRow {
  id: string;
  name: string;
  status: string;
  project_id: string | null;
  capabilities_json: string | null;
  last_seen_at: number | null;
}

interface Pending {
  tenantId: string;
  nodeId: string;
  /** Missing in jobs from before this field: Claude Code. */
  coder?: NodeCoder;
  /** The model the platform named and the account of the CLI's sign-in (ADR 0057); missing in jobs from before. */
  model?: string;
  account?: CoderWorker["account"];
  projectId: string;
  taskId: string;
  threadId: string;
  runId: string;
  repo: string;
  branch: string;
  title: string;
  /** Commit the node worked on and checked; missing in jobs from before this field. */
  sha?: string;
  /** The role the ticket belongs to (O3); missing in jobs from before this field: the developer. */
  agentId?: string;
}

/**
 * What is left of a node's delivery when a call of it waits for Ugur. It travels in the approval, so after his yes the
 * platform finishes the delivery itself (continueAfterApproval) instead of waking the cloud developer for it.
 */
interface FollowUp {
  pending: Pending;
  jobId: string;
  summary: string;
  verify: ImplementResult["verify"]["state"];
  checks: string;
  durationMs: number;
  files: number;
}

function followUpOf(pending: Pending, result: ImplementResult, files: number): FollowUp {
  const checks = result.verify.steps.map((step) => `${step.name}: Exit ${step.exitCode}`).join(", ");
  return { pending, jobId: result.id, summary: result.summary.slice(0, 6_000), verify: result.verify.state, checks, durationMs: result.durationMs, files };
}

/** The follow-up a stored approval carries, or null for every other approval. */
export function followUpIn(details: unknown): FollowUp | null {
  const follow = details && typeof details === "object" ? (details as { follow?: unknown }).follow : undefined;
  if (!follow || typeof follow !== "object") return null;
  const { pending, jobId } = follow as Partial<FollowUp>;
  return pending && typeof pending.threadId === "string" && typeof jobId === "string" ? (follow as FollowUp) : null;
}

const coderOf = (pending: Pick<Pending, "coder">): NodeCoder => pending.coder ?? "claude";
/** Who works through the machine: the ticket's role (O3). */
const workerOf = (pending: Pick<Pending, "agentId">): string => pending.agentId ?? "developer";

/** The project's say in who implements it: its CLI, and whether its content is restricted (ADR 0033, 0052). */
async function coderChoice(env: Env, tenantId: string, projectId: string): Promise<{ coder: NodeCoder | null; strict: boolean }> {
  const row = await env.DB.prepare("SELECT coder, visibility, model_policy FROM projects WHERE tenant_id = ? AND id = ?")
    .bind(tenantId, projectId).first<{ coder: string | null; visibility: string | null; model_policy: string | null }>();
  return { coder: isNodeCoder(row?.coder) ? row.coder : null, strict: !row || effectivePolicy(row) === "strict" };
}

/** The node's CLIs that have quota and a working sign-in, as far as the platform knows. */
async function withQuota(env: Env, nodeId: string, coders: NodeCoder[]): Promise<NodeCoder[]> {
  const out = await Promise.all(coders.map((coder) => env.CONFIG.get(coderOutKey(nodeId, coder))));
  return coders.filter((_coder, index) => !out[index]);
}

/** A machine that takes the work now, with the CLI it will use. */
export interface LocalSeat {
  nodeId: string;
  name: string;
  coder: NodeCoder;
}

/** Why no machine takes the work now, in a sentence for the owner. */
export interface NoLocalSeat {
  reason: string;
  /** There is no machine to speak of (none paired, or this host has none): the cloud is the plain case, not a fallback. */
  none?: boolean;
  /**
   * A machine could take it, but its plan is held back for this class of work (ADR 0059, Z2): the work waits for the
   * plan rather than going to paid API calls.
   */
  throttled?: boolean;
  /** No machine can be reached at all (none connected, offline, not ready, not signed in); not: busy or out of quota. */
  unreachable?: boolean;
}

interface SeatQuery {
  /** Only this machine ("node:<id>"): a ticket or a conversation that belongs to it. */
  seatId?: string | null;
  /** What the machine is asked to do; a question changes nothing and needs no autonomy level. */
  kind?: NodeJobKind;
  /** Content that must stay with providers that do not evaluate it, whatever the project says. */
  strict?: boolean;
  /** The class of the work for the plan's quota; by default a ticket is P1 and a question P0. */
  klass?: QuotaClass;
  /** Whose autonomy decides whether a ticket may run on a machine (O3); by default the developer's. */
  agentId?: string;
  /** The ticket, when there is one: one the owner ordered works at "max" (policy/mandate.ts, ticketLevel). */
  taskId?: string | null;
}

/** The plan accounts' gates for one class, read once per search; a CLI on an API key is never held back by them. */
function planGates(env: Env, tenantId: string, klass: QuotaClass) {
  let loaded: Promise<{ accounts: QuotaWithGates[]; policy: PlanPolicy }> | null = null;
  return async (coder: NodeCoder, account: CoderAccount | undefined): Promise<string | null> => {
    // The platform's models have no plan: their limits are the router's mode, budget and floor (model-gateway.ts).
    if (klass === "P0" || coder === "platform" || (account && account.mode !== "subscription")) return null;
    loaded ??= quotaView(env, tenantId);
    const { accounts, policy } = await loaded;
    const label = account?.label ?? DEFAULT_ACCOUNT_LABEL;
    const quota = accounts.find((entry) => entry.coder === coder && entry.account === label);
    // No run on this plan yet: nothing to measure, only the hours apply.
    const gate = quota ? quota.gates.find((entry) => entry.klass === klass)! : (() => {
      const open = planGate(klass, { session: { units: 0, ceiling: null, resetsAt: null }, week: { units: 0, ceiling: null, startedAt: null, resetsAt: null, resetKnown: false } }, policy, Date.now());
      return open.ok ? { ok: true, text: null } : { ok: false, text: gateText(open, klass, policy, label) };
    })();
    return gate.ok ? null : gate.text;
  };
}

/** The levels as the Office names them, for the sentence that says why a machine does not implement. */
const LEVEL_WORDS: Record<AutonomyLevel, string> = { manual: "Manuell", balanced: "Ausgewogen", high: "Hoch", max: "Maximal" };

const BLOCKER_WORDS: Record<SeatBlocker, string> = {
  offline: "ist offline",
  silent: "hat sich seit einigen Minuten nicht gemeldet",
  no_containers: "hat kein laufendes Docker",
  no_coder: "hat kein angemeldetes Coding-CLI",
  coder_paused: "hat kein Coding-CLI mit Kontingent",
};

/**
 * The machine that can do this now, or the reason none can. The conditions are the ones the Office shows as a seat's
 * readiness (work/seats.ts, blockersOf): connected, a sign of life, containers, a CLI that is signed in and has quota.
 * On top of them: the machine serves this project, has the CLI the project chose, takes this kind of job, and is free.
 * One job per machine (office master plan, S2): a machine that works is skipped, so a second machine takes the second
 * ticket. An implementation also needs the level local work starts from (the commit to the ticket's branch then needs
 * no approval; the pull request follows the level).
 */
export async function findLocalSeat(env: Env, tenantId: string, projectId: string, query: SeatQuery = {}): Promise<LocalSeat | NoLocalSeat> {
  const kind = query.kind ?? "implement";
  if (!env.NODE_SESSIONS) return { reason: "Rechner sind an diesem Host nicht angebunden.", none: true, unreachable: true };
  const wanted = query.seatId?.startsWith("node:") ? query.seatId.slice(5) : null;
  if (query.seatId && !wanted) return { reason: "Der gewünschte Arbeitsplatz ist kein Rechner." };
  const columns = "id, name, status, project_id, capabilities_json, last_seen_at";
  const { results } = wanted
    ? await env.DB.prepare(`SELECT ${columns} FROM execution_nodes WHERE tenant_id = ? AND id = ? AND status <> 'revoked'`).bind(tenantId, wanted).all<NodeRow>()
    : await env.DB.prepare(
        `SELECT ${columns} FROM execution_nodes
          WHERE tenant_id = ? AND status = 'online' AND (project_id IS NULL OR project_id = ?) ORDER BY last_seen_at DESC LIMIT 8`,
      ).bind(tenantId, projectId).all<NodeRow>();
  if (!results.length) {
    if (wanted) return { reason: "Der gewünschte Rechner ist nicht mehr gekoppelt.", unreachable: true };
    const paired = await env.DB.prepare("SELECT 1 FROM execution_nodes WHERE tenant_id = ? AND status <> 'revoked' AND (project_id IS NULL OR project_id = ?) LIMIT 1").bind(tenantId, projectId).first();
    return paired ? { reason: "Kein Rechner ist verbunden.", unreachable: true } : { reason: "Für dieses Projekt ist kein Rechner gekoppelt.", none: true, unreachable: true };
  }

  if (kind === "implement") {
    const { level } = await agentLevel(env.DB, tenantId, projectId, query.agentId ?? "developer", await ticketLevel(env.DB, tenantId, query.taskId, (await loadProjectPolicy(env.DB, tenantId, projectId)).level));
    if (!reaches(level, AUTOMATIONS.local.from)) return { reason: `Die Umsetzung auf Rechnern beginnt ab Autonomie „${LEVEL_WORDS[AUTOMATIONS.local.from]}“; ${query.agentId === "devops" ? "DevOps" : "der Entwickler"} steht in diesem Projekt darunter.` };
  }

  const choice = await coderChoice(env, tenantId, projectId);
  if (query.strict) choice.strict = true;
  // The project chose a provider its own data policy rules out: no machine can help, and no other plan may step in.
  if (choice.coder && !coderAllowed(choice.coder, choice.strict)) return { reason: `Dieses Projekt hat ${CODER_LABELS[choice.coder]} gewählt, seine strenge Datenrichtlinie lässt diesen Anbieter aber nicht zu.` };
  const now = Math.floor(Date.now() / 1000);
  // The reason that says most about why nothing runs: a busy machine is closer to working than one without Docker.
  let best = { rank: 0, reason: "Kein Rechner ist arbeitsbereit.", throttled: false, unreachable: true };
  // `reached`: the machine is there and could work, it is only busy, resting or saving its plan.
  const miss = (rank: number, reason: string, throttled = false, reached = throttled) => {
    if (rank > best.rank) best = { rank, reason, throttled, unreachable: !reached };
  };
  const gate = planGates(env, tenantId, query.klass ?? (kind === "implement" ? "P1" : "P0"));
  for (const row of results) {
    const machine = `Der Rechner „${row.name}“`;
    if (row.project_id && row.project_id !== projectId) {
      miss(1, `${machine} ist an ein anderes Projekt gebunden.`);
      continue;
    }
    let caps: { containers?: { available?: boolean }; coders?: unknown; jobs?: unknown; accounts?: unknown } = {};
    try {
      caps = (JSON.parse(row.capabilities_json ?? "{}") ?? {}) as typeof caps;
    } catch {
      // Unreadable capabilities: not a coder.
    }
    // Only an implementation reaches the platform's models (the gateway knows implementation jobs only).
    const coders = safeCoders(caps.coders).filter((entry) => entry !== "platform" || kind === "implement");
    const usable = await withQuota(env, row.id, coders);
    const blockers = blockersOf(
      { online: row.status === "online", lastSeenAt: row.last_seen_at, capabilities: { containers: caps.containers?.available === true, coders, clis: [] } },
      coders.filter((coder) => !usable.includes(coder)),
      now,
    );
    if (blockers.length) {
      miss(blockers.includes("offline") ? 2 : 3, `${machine} ${BLOCKER_WORDS[blockers[0]!]}.`, false, blockers[0] === "coder_paused");
      continue;
    }
    // An agent from before the list of kinds implements and nothing else.
    const kinds: readonly NodeJobKind[] = Array.isArray(caps.jobs) ? safeJobs(caps.jobs) : ["implement"];
    if (!kinds.includes(kind)) {
      miss(3, `${machine} läuft mit einem älteren Agenten, der das noch nicht kann; starte ihn dort neu.`);
      continue;
    }
    if (!pickCoder(usable, choice)) {
      const need = choice.coder ? CODER_LABELS[choice.coder] : choice.strict ? CODER_LABELS.claude : "ein passendes Coding-CLI";
      const local = choice.coder !== null && CODER_PLACES[choice.coder] === "local";
      const resting = Boolean(pickCoder(coders, choice));
      miss(4, resting
        ? `Auf dem Rechner „${row.name}“ pausiert ${need} (${local ? "Modellserver oder Modell fehlte" : "Kontingent oder Anmeldung"}).`
        : local
          ? `Auf dem Rechner „${row.name}“ ist ${need} nicht bereit (kein Modell gewählt, oder der Modellserver läuft nicht); dieses Projekt verlangt es.`
          : `Auf dem Rechner „${row.name}“ ist ${need} nicht angemeldet; dieses Projekt verlangt es.`, false, resting);
      continue;
    }
    // The plan's quota for this class of work (ADR 0059, Z2): a held-back plan says most, since the machine could work.
    const accounts = safeAccounts(caps.accounts);
    const held = await Promise.all(usable.map((entry) => gate(entry, accounts.find((account) => account.coder === entry))));
    const open = usable.filter((_entry, index) => held[index] === null);
    let coder = pickCoder(open, choice);
    // The last link of the chain: the platform's models, only while one of them is fit for the role (D2).
    if (coder === "platform" && !(await platformCanCode(env, tenantId, projectId, query.agentId ?? "developer"))) {
      coder = pickCoder(open.filter((entry) => entry !== "platform"), choice);
      if (!coder) {
        const plan = held.find((text) => text !== null);
        miss(6, `${plan ?? `${machine} schont sein Abo.`} Die Plattform-Modelle erreichen für diese Rolle gerade kein ausreichend starkes Modell.`, true);
        continue;
      }
    }
    if (!coder) {
      miss(6, held.find((text) => text !== null) ?? `${machine} schont sein Abo.`, true);
      continue;
    }
    if ((await env.CONFIG.get(openJobKey(row.id))) || (await seatWorks(env, tenantId, row.id))) {
      miss(5, `${machine} arbeitet gerade an einem anderen Auftrag.`, false, true);
      continue;
    }
    return { nodeId: row.id, name: row.name, coder };
  }
  return best.throttled ? { reason: best.reason, throttled: true } : { reason: best.reason, ...(best.unreachable ? { unreachable: true } : {}) };
}

/**
 * Why a free machine takes no ticket because of its own accounts (dauerbetrieb-plan.md, D1): every plan held back or
 * out, and the platform's models not there or not fit. With what would change that. Null: its accounts could work, so
 * the reason lies elsewhere (the projects, work/reason.ts).
 */
export async function seatHeldReason(env: Env, tenantId: string, nodeId: string, caps: { coders: NodeCoder[]; accounts?: CoderAccount[]; clis: { id: string; desktopLogin: boolean }[] }): Promise<string | null> {
  const coders = caps.coders.filter((coder) => CODER_PLACES[coder] !== "local");
  const usable = await withQuota(env, nodeId, coders);
  const gate = planGates(env, tenantId, "P1");
  const held = await Promise.all(usable.map((coder) => gate(coder, caps.accounts?.find((account) => account.coder === coder))));
  const open = usable.filter((_coder, index) => held[index] === null);
  if (open.some((coder) => coder !== "platform")) return null;
  const platformFit = open.includes("platform") && (await platformCanServe(env, tenantId));
  if (platformFit) return null;
  const parts = [held.find((text) => text !== null) ?? (coders.some((coder) => coder !== "platform") ? "Kein Abo des Rechners hat gerade Kontingent." : "Auf dem Rechner ist kein Abo angemeldet.")];
  if (!caps.coders.includes("platform")) parts.push("Neu starten (pnpm ugur node), dann nimmt er die Plattform-Modelle.");
  else if (open.includes("platform")) parts.push("Die Plattform-Modelle erreichen für den Entwickler gerade kein ausreichend starkes Modell.");
  for (const cli of caps.clis) {
    if (cli.desktopLogin && isNodeCoder(cli.id) && CODER_PLACES[cli.id] === "plan" && !caps.coders.includes(cli.id)) {
      parts.push(`${CODER_LABELS[cli.id]} ist angemeldet, nicht für Tickets: pnpm ugur node coder login ${cli.id}.`);
    }
  }
  return parts.join(" ");
}

/** Whether the platform's models can take a developer's step in some project: without the project, its open content. */
async function platformCanServe(env: Env, tenantId: string): Promise<boolean> {
  try {
    return (await ModelRouter.load(env, tenantId)).canServe(AGENTS.developer?.modelAlias ?? "coder", { privateContent: false });
  } catch {
    return false;
  }
}

/** An implementation job that works with the platform's models, as the gateway needs it (model-gateway.ts). */
export interface PlatformJob {
  tenantId: string;
  projectId: string;
  taskId: string;
  threadId: string;
  runId: string;
  agentId: string;
  /** The ticket's class for the router (ADR 0066). */
  tier: string | null;
  /** The project's content may only go to providers that do not evaluate it. */
  strict: boolean;
}

/** The running job behind a gateway call: its source token must match and its CLI must be "platform"; null otherwise. */
export async function platformJob(env: Env, jobId: string, token: string): Promise<PlatformJob | null> {
  if (!/^[0-9a-f-]{36}$/i.test(jobId) || !/^[0-9a-f]{64}$/.test(token)) return null;
  const [grantRaw, pendingRaw] = await Promise.all([env.CONFIG.get(sourceGrantKey(jobId)), env.CONFIG.get(pendingKey(jobId))]);
  if (!grantRaw || !pendingRaw) return null;
  const grant = JSON.parse(grantRaw) as SourceGrant;
  const pending = JSON.parse(pendingRaw) as Pending;
  if (!sameDigest(await digest(token), grant.tokenHash) || coderOf(pending) !== "platform" || grant.tenantId !== pending.tenantId) return null;
  const task = await env.DB.prepare("SELECT model_tier FROM tasks WHERE tenant_id = ? AND id = ?").bind(pending.tenantId, pending.taskId).first<{ model_tier: string | null }>();
  return {
    tenantId: pending.tenantId,
    projectId: pending.projectId,
    taskId: pending.taskId,
    threadId: pending.threadId,
    runId: pending.runId,
    agentId: workerOf(pending),
    tier: task?.model_tier ?? null,
    strict: await anyStrict(env, pending.tenantId, [pending.repo]),
  };
}

/**
 * Whether the platform's models can take a step of this role in this project now: a key, a model above the role's
 * floor, allowed for the project's content. Without that, "platform" on a machine would only fail its run.
 */
export async function platformCanCode(env: Env, tenantId: string, projectId: string, agentId: string): Promise<boolean> {
  try {
    const project = await env.DB.prepare("SELECT repo FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ repo: string | null }>();
    const [router, strict] = await Promise.all([ModelRouter.load(env, tenantId), project?.repo ? anyStrict(env, tenantId, [project.repo]) : Promise.resolve(true)]);
    return router.canServe(AGENTS[agentId]?.modelAlias ?? "coder", { privateContent: strict });
  } catch (error) {
    console.error("platform model check failed", error instanceof Error ? error.message : error);
    return false;
  }
}

/** A node that can be the developer now; null when none can (findLocalSeat says why). */
export async function localCoder(env: Env, tenantId: string, projectId: string, seatId?: string | null): Promise<{ nodeId: string; coder: NodeCoder } | null> {
  const seat = await findLocalSeat(env, tenantId, projectId, { seatId });
  return "reason" in seat ? null : seat;
}

function context(env: Env, pending: Pick<Pending, "tenantId" | "projectId" | "taskId" | "threadId" | "repo" | "agentId">): ToolContext {
  return { env, tenantId: pending.tenantId, agentId: workerOf(pending), threadId: pending.threadId, projectId: pending.projectId, taskId: pending.taskId, repo: pending.repo, budget: new SubrequestBudget() };
}

function slug(title: string): string {
  return title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "ticket";
}

const LOCAL_RULES = [
  "Du arbeitest lokal im Arbeitsverzeichnis, einem frischen Checkout des Repositories. Die Werkzeuge repo_commit_files, repo_open_pull_request und code_verify gibt es hier nicht: Ändere die Dateien direkt.",
  "Committe und pushe nicht. Die Plattform committet deine Änderungen auf den Ticket-Branch, öffnet oder aktualisiert den Pull Request und prüft den Commit erneut.",
  "Prüfe selbst, bevor du aufhörst: Installiere mit dem Paketmanager des Repositories und führe das Skript „check“ aus package.json aus, bis es grün ist. Fehlt es, lege es an.",
  "Im Container gibt es Node, Python 3 (pip, venv) und Go; Pakete kommen aus npm, PyPI und dem Go-Proxy, sonst gibt es kein Netz. Das Skript „check“ ruft die echten Tests der Sprache auf (pytest, go vet und go test), kein Ersatz, der nur Dateien zählt. Die Plattform prüft danach mit „install“ (mit Netz) und „check“ (ohne Netz): Was „check“ braucht, installiert ein „postinstall“ in package.json (pip install -r …, go mod download).",
  "Ändere nichts außerhalb des Arbeitsverzeichnisses, keine Secrets, keine CI- oder Deploy-Konfiguration, wenn das Ticket es nicht verlangt.",
].join("\n");

/**
 * Starts the step on a node instead of the cloud developer. False when no node can take it; the caller then starts
 * the cloud developer as before.
 */
export async function startLocalImplementation(env: Env, input: { agentId?: string; tenantId: string; projectId: string; taskId: string; threadId: string; title: string; prompt: string; branch: string | null; seat?: { nodeId: string; coder: NodeCoder } }): Promise<boolean> {
  const coder = input.seat ?? (await localCoder(env, input.tenantId, input.projectId));
  if (!coder) return false;
  const project = await env.DB.prepare("SELECT repo, default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(input.tenantId, input.projectId).first<{ repo: string; default_branch: string | null; write_mode: string | null }>();
  if (!project) return false;
  const task = await env.DB.prepare("SELECT model_tier, escalated FROM tasks WHERE tenant_id = ? AND id = ?").bind(input.tenantId, input.taskId).first<{ model_tier: string | null; escalated: number | null }>();
  const tier = coderTier(task?.model_tier, task?.escalated === 1);
  const [model, account] = await Promise.all([coderModel(env, input.tenantId, coder.coder, tier), coderAccount(env, input.tenantId, coder.nodeId, coder.coder)]);
  // A new branch carries the ticket's key (ADR 0062, N4); without a key the old pattern stays.
  const ticket = await ticketOf(env, input.tenantId, input.taskId);
  const branch = input.branch ?? (ticket ? ticketBranch(ticket) : `agent/${slug(input.title)}-${input.taskId.slice(0, 6)}`);
  const ctx = context(env, { ...input, repo: project.repo });
  // Continue on the ticket's branch when it exists; otherwise start from the branch the PR will target.
  const base = project.write_mode === "dev-first" ? "dev" : project.default_branch || "main";
  const sha = await gh<{ object: { sha: string } }>(ctx, `/repos/${project.repo}/git/ref/heads/${branch}`)
    .then((ref) => ref.object.sha)
    // No branch yet: the head of the target branch, or the fixed commit of a task of the regression collection.
    .catch(async () => (await taskBaseSha(env, input.tenantId, input.taskId)) ?? (await gh<{ object: { sha: string } }>(ctx, `/repos/${project.repo}/git/ref/heads/${base}`)).object.sha);

  const id = crypto.randomUUID();
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const grant: SourceGrant = { tenantId: input.tenantId, nodeId: coder.nodeId, repo: project.repo, sha, tokenHash: await digest(token) };
  const runId = crypto.randomUUID();
  const pending: Pending = { agentId: input.agentId ?? "developer", tenantId: input.tenantId, nodeId: coder.nodeId, coder: coder.coder, model, account, projectId: input.projectId, taskId: input.taskId, threadId: input.threadId, runId, repo: project.repo, branch, title: input.title, sha };
  const ttl = IMPLEMENT_SECONDS + 15 * 60;
  await Promise.all([
    env.CONFIG.put(sourceGrantKey(id), JSON.stringify(grant), { expirationTtl: ttl }),
    env.CONFIG.put(pendingKey(id), JSON.stringify(pending), { expirationTtl: ttl }),
    env.CONFIG.put(openJobKey(coder.nodeId), id, { expirationTtl: ttl }),
  ]);
  const job: ImplementJob = {
    version: 1,
    kind: "implement",
    id,
    repo: project.repo,
    sha,
    coder: coder.coder,
    tier,
    ...(model ? { model } : {}),
    prompt: `${input.prompt}\n\n${LOCAL_RULES}`.slice(0, 60_000),
    maxSeconds: IMPLEMENT_SECONDS,
    source: { path: `/api/nodes/jobs/${id}/source`, token },
  };
  const sent = await env.NODE_SESSIONS?.get(nodeSessionName(coder.nodeId)).dispatch(job).catch(() => false);
  if (!sent) {
    await Promise.all([env.CONFIG.delete(sourceGrantKey(id)), env.CONFIG.delete(pendingKey(id)), env.CONFIG.delete(openJobKey(coder.nodeId))]);
    return false;
  }
  await startRun(env, { id: runId, tenantId: input.tenantId, agentId: pending.agentId ?? "developer", projectId: input.projectId, threadId: input.threadId, taskId: input.taskId, kind: "task", startedAt: Date.now(), seatId: nodeSeat(coder.nodeId), coder: coder.coder, account });
  await emit(env, {
    tenantId: input.tenantId,
    agentId: workerOf(pending),
    threadId: input.threadId,
    taskId: input.taskId,
    projectId: input.projectId,
    type: "local_implementation",
    data: { phase: "started", jobId: id, nodeId: coder.nodeId, coder: coder.coder, tier, model: model ?? null, account: account.label, accountMode: account.mode, raised: task?.escalated === 1, branch, base: sha },
  });
  return true;
}

/** Keeps only what the commit tool accepts: relative paths inside the repository, text content, no .git. */
export function committable(files: ChangedFile[]): ChangedFile[] | string {
  if (!files.length) return "keine Änderungen";
  if (files.length > MAX_FILES) return `zu viele Dateien (${files.length}, höchstens ${MAX_FILES})`;
  for (const file of files) {
    // "./x" or "a//b" would slip past the policy's path rules: every segment must be a plain name.
    const plain = file.path.split("/").every((segment) => segment !== "" && segment !== "." && segment !== ".." && segment.toLowerCase() !== ".git");
    if (!plain || !/^[A-Za-z0-9._@/ -]{1,300}$/.test(file.path)) return `ungültiger Pfad: ${file.path.slice(0, 80)}`;
    if (!file.delete && typeof file.content !== "string") return `kein Inhalt für ${file.path}`;
  }
  return files.map((file) => (file.delete ? { path: file.path, delete: true } : { path: file.path, content: file.content }));
}

/**
 * Runs a writing tool for the node's result under the same policy as the cloud developer's calls: the project's level
 * as it is now, not as it was when the job started. What needs Ugur becomes an ordinary approval with the exact
 * arguments; the step then waits for him. Null when it waits.
 */
async function underPolicy<T>(env: Env, ctx: ToolContext, follow: FollowUp, tool: "repo_commit_files" | "repo_open_pull_request", args: Record<string, unknown>): Promise<T | null> {
  const { pending } = follow;
  const target = toolByName(tool);
  if (!target) throw new Error("GitHub-Werkzeuge fehlen.");
  const { tenantId, projectId, threadId, taskId, runId, repo } = pending;
  const project = await env.DB.prepare("SELECT default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(tenantId, projectId).first<{ default_branch: string | null; write_mode: string | null }>();
  if (!project) throw new Error("Projekt nicht aktiv.");
  const writeMode = project.write_mode === "dev-first" ? "dev-first" as const : "pr-only" as const;
  const { level, projectLevel } = await agentLevel(env.DB, tenantId, projectId, workerOf(pending), await ticketLevel(env.DB, tenantId, taskId, (await loadProjectPolicy(env.DB, tenantId, projectId)).level));
  const decision = decide({ tool, args, writes: true, needsProject: true, repo, level, projectLevel, writeMode });
  if (decision.decision === "allow") {
    await recordDecision(env.DB, { tenantId, runId, threadId, agentId: workerOf(pending), projectId, tool, decision });
    return (await target.run(args, ctx)) as T;
  }
  const approvalId = decision.decision === "approve" ? crypto.randomUUID() : null;
  await recordDecision(env.DB, { tenantId, runId, threadId, agentId: workerOf(pending), projectId, tool, decision, approvalId });
  if (!approvalId) throw new Error(decision.reason);
  const card = describeApproval(tool, args, { writeMode, defaultBranch: project.default_branch ?? undefined });
  await env.DB.prepare(
    `INSERT INTO approvals (id, tenant_id, agent_id, thread_id, task_id, action, details, summary, risk, warnings, expires_at, args_hash)
     VALUES (?, ?, 'developer', ?, ?, ?, ?, ?, ?, ?, unixepoch() + ?, ?)`,
  ).bind(
    approvalId, tenantId, threadId, taskId, tool,
    JSON.stringify({ args, projectId, repo, policy: { class: decision.class, level: decision.level, version: decision.policyVersion }, follow }),
    card.summary, card.risk, JSON.stringify([...card.warnings, `Regel: ${decision.reason}`]), APPROVAL_TTL_SECONDS, await approvalHash(tool, { args, projectId, repo }),
  ).run();
  await emit(env, { tenantId, agentId: workerOf(pending), threadId, taskId, projectId, type: "approval_requested", data: { approvalId, tool, summary: card.summary, risk: card.risk, source: "node" } });
  return null;
}

/** Opens the ticket's pull request unless the branch already has an open one. False when it waits for Ugur. */
async function ensurePullRequest(env: Env, ctx: ToolContext, follow: FollowUp): Promise<boolean> {
  const { pending } = follow;
  const owner = pending.repo.split("/")[0] ?? "";
  const open = await gh<{ number: number }[]>(ctx, `/repos/${pending.repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${pending.branch}`)}&per_page=1`);
  if (open.length) return true;
  const pull = await underPolicy<{ number: number }>(env, ctx, follow, "repo_open_pull_request", { branch: pending.branch, title: pending.title.slice(0, 120), body: `${follow.summary}\n\nLokal umgesetzt (${CODER_LABELS[coderOf(pending)]} auf dem Node des Owners), Prüfung auf dem Node: ${follow.verify}.` });
  if (!pull) return false;
  await recordToolCall(env, { tenantId: pending.tenantId, runId: pending.runId, agentId: workerOf(pending), projectId: pending.projectId, tool: "repo_open_pull_request", argsPreview: JSON.stringify({ branch: pending.branch }), ok: true, resultPreview: JSON.stringify(pull) });
  return true;
}

/**
 * The CLI changed nothing. When the ticket's branch still is the commit it worked on and holds work of its own, the
 * work was already done in an earlier round: that commit gets its pull request and the node's run as evidence.
 * False when there is nothing to deliver.
 */
async function deliverUnchanged(env: Env, ctx: ToolContext, pending: Pending, result: ImplementResult): Promise<boolean> {
  if (!pending.sha) return false;
  const project = await env.DB.prepare("SELECT default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ?")
    .bind(pending.tenantId, pending.projectId).first<{ default_branch: string | null; write_mode: string | null }>();
  const base = project?.write_mode === "dev-first" ? "dev" : project?.default_branch || "main";
  const head = await gh<{ object: { sha: string } }>(ctx, `/repos/${pending.repo}/git/ref/heads/${pending.branch}`).then((ref) => ref.object.sha).catch(() => null);
  // No branch yet, or someone moved it: the node's run says nothing about what is there now.
  if (head !== pending.sha) return false;
  const compare = await gh<{ ahead_by: number }>(ctx, `/repos/${pending.repo}/compare/${encodeURIComponent(base)}...${pending.sha}`);
  if (!compare.ahead_by) return false;
  await emit(env, { tenantId: pending.tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId, type: "code_verified", data: { way: "node", state: result.verify.state, ref: pending.branch, commit: pending.sha } });
  await ensurePullRequest(env, ctx, followUpOf(pending, result, 0));
  return true;
}

/**
 * The node's answer: commit, pull request, the run's evidence, then the step ends like any other, so the workflow's
 * guards decide (no PR or no green run → another round; green → QA).
 */
export async function localImplementationFinished(env: Env, tenantId: string, nodeId: string, result: ImplementResult): Promise<void> {
  try {
    await deliver(env, tenantId, nodeId, result);
  } finally {
    await machineFree(env, tenantId);
  }
}

/** A machine has room again: tickets that waited for one get their chance (workflow/engine.ts). Never fails its caller. */
export async function machineFree(env: Env, tenantId: string): Promise<void> {
  await resumeWaitingSteps(env, tenantId).catch((error: unknown) => console.error("waiting steps not resumed", error instanceof Error ? error.message : error));
}

/**
 * Whether the machine's seat has a job running, read from the runs. The note in the configuration store alone is not
 * enough: it is only eventually consistent, so two tickets started within seconds both saw a free machine. The second
 * was refused by the machine, and its answer cleared the note of the first; from then on every ticket was sent to the
 * busy machine and failed within seconds (dev, 11.12.2026).
 */
async function seatWorks(env: Env, tenantId: string, nodeId: string): Promise<boolean> {
  const since = Date.now() - (IMPLEMENT_SECONDS + 15 * 60) * 1000;
  return Boolean(await env.DB.prepare("SELECT 1 FROM runs WHERE tenant_id = ? AND seat_id = ? AND status = 'running' AND started_at > ?").bind(tenantId, nodeSeat(nodeId), since).first());
}

/** The machine's note goes only with the job it names: an answer to another job must not free a machine that works. */
async function closeOpenJob(env: Env, nodeId: string, id: string): Promise<void> {
  if ((await env.CONFIG.get(openJobKey(nodeId))) === id) await env.CONFIG.delete(openJobKey(nodeId));
}

async function deliver(env: Env, tenantId: string, nodeId: string, result: ImplementResult): Promise<void> {
  const raw = await env.CONFIG.get(pendingKey(result.id));
  if (!raw) return;
  const pending = JSON.parse(raw) as Pending;
  if (pending.tenantId !== tenantId || pending.nodeId !== nodeId) return;
  await Promise.all([env.CONFIG.delete(pendingKey(result.id)), env.CONFIG.delete(sourceGrantKey(result.id)), closeOpenJob(env, nodeId, result.id)]);

  const finish = async (outcome: "done" | "failed", output: string) => {
    await emit(env, { tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId, type: "message", data: { text: output.slice(0, 8_000) }, runId: pending.runId });
    await finishRun(env, tenantId, pending.runId, outcome === "done" ? "done" : "failed", { outcome: output.slice(0, 500) });
    await stepFinished(env, { tenantId, threadId: pending.threadId, outcome, output });
  };

  // The step may be over by now (time limit, cancelled): a late answer is recorded and changes nothing in the repository.
  const open = await env.DB.prepare("SELECT 1 FROM workflow_steps WHERE tenant_id = ? AND thread_id = ? AND status IN ('running', 'waiting_approval')").bind(tenantId, pending.threadId).first();
  if (!open) {
    await finishRun(env, tenantId, pending.runId, "failed", { outcome: "Antwort des Nodes kam nach dem Ende des Schritts und wurde verworfen." });
    await emit(env, { tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId, type: "local_implementation", data: { phase: "discarded", jobId: result.id, reason: "step_closed" } });
    return;
  }

  // The machine refused because it works on another job: nothing ran and nothing failed. The step runs again and waits
  // for a free machine like any other.
  if (!result.ok && !result.files.length && result.summary.includes(BUSY)) {
    const cause = "Der Rechner arbeitete schon an einem anderen Auftrag.";
    await finishRun(env, tenantId, pending.runId, "failed", { outcome: cause });
    await stepLost(env, { tenantId, threadId: pending.threadId, cause });
    return;
  }

  // No quota or no sign-in: nobody's work failed. The CLI is left out for a while and the step runs again, with another
  // CLI, on another machine or in the cloud, under the rule of a lost job (once by itself, then Ugur decides).
  if (!result.ok && result.reason) {
    const pause = await pauseCoder(env, tenantId, nodeId, coderOf(pending), result.reason, result.summary);
    const cause = `${coderLostCause(coderOf(pending), result.reason)}${result.reason === "limit" ? ` ${pauseText(pause)}` : ""}`;
    await finishRun(env, tenantId, pending.runId, "failed", { outcome: `${cause} ${result.summary}`.slice(0, 500) });
    await emit(env, { tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId, type: "local_implementation", data: { phase: "lost", jobId: result.id, nodeId, coder: coderOf(pending), reason: cause } });
    await stepLost(env, { tenantId, threadId: pending.threadId, cause });
    return;
  }

  const ctx = context(env, pending);
  if (result.ok && !result.files.length) {
    try {
      if (await deliverUnchanged(env, ctx, pending, result)) {
        await finish("done", `${result.summary}\n\nKeine weiteren Änderungen nötig: ${pending.branch} steht auf ${pending.sha?.slice(0, 7)}, Prüfung auf dem Node: ${result.verify.state}.`);
        return;
      }
    } catch (error) {
      await finish("failed", `Lokale Umsetzung ohne Änderungen: Pull Request gescheitert: ${error instanceof Error ? error.message : String(error)}`);
      return;
    }
  }
  const files = committable(result.files);
  if (!result.ok || typeof files === "string") {
    await finish(result.ok ? "done" : "failed", `Lokale Umsetzung ohne Commit: ${typeof files === "string" ? files : "der Lauf ist gescheitert"}.\n\n${result.summary}`);
    return;
  }
  try {
    const message = `${pending.title}`.slice(0, 120);
    const follow = followUpOf(pending, result, files.length);
    const committed = await underPolicy<{ commit: string }>(env, ctx, follow, "repo_commit_files", { branch: pending.branch, message, files });
    if (!committed) {
      // The step stays open for Ugur's decision (stepFinished sees the pending approval); nothing reached GitHub.
      await finish("done", `${result.summary}\n\nDer Commit auf ${pending.branch} braucht Ugurs Freigabe. Prüfung auf dem Node: ${result.verify.state}.`);
      return;
    }
    await recordToolCall(env, { tenantId, runId: pending.runId, agentId: workerOf(pending), projectId: pending.projectId, tool: "repo_commit_files", argsPreview: JSON.stringify({ branch: pending.branch, message, files: files.length }), ok: true, resultPreview: JSON.stringify({ commit: committed.commit }) });

    await committedOnBranch(env, follow, committed.commit);
    await ensurePullRequest(env, ctx, follow);
    await finish("done", `${result.summary}\n\n${commitLine(follow, committed.commit)}`);
  } catch (error) {
    await finish("failed", `Lokale Umsetzung: Commit oder Pull Request gescheitert: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The node checked exactly the tree that was committed: that run is the evidence for this commit. */
async function committedOnBranch(env: Env, follow: FollowUp, commit: string): Promise<void> {
  const { pending } = follow;
  const where = { tenantId: pending.tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId };
  await emit(env, { ...where, type: "code_verified", data: { way: "node", state: follow.verify, ref: pending.branch, commit } });
  await emit(env, { ...where, type: "local_implementation", data: { phase: "committed", jobId: follow.jobId, commit, files: follow.files, verify: follow.verify, durationMs: follow.durationMs } });
}

const commitLine = (follow: FollowUp, commit: string) =>
  `Commit ${commit.slice(0, 7)} auf ${follow.pending.branch}, Prüfung auf dem Node: ${follow.verify}${follow.checks ? ` (${follow.checks})` : ""}.`;

/**
 * Ugur approved a call of a node's delivery and it ran (index.ts, decideApproval). What the delivery still lacked
 * happens here, as it would have without the approval: after a commit its evidence and the pull request, then the step
 * ends and the workflow's guards decide. Nobody else works on it: before, the cloud developer was woken for this, took
 * the ticket over from the machine and spent a run on saying that the pull request is open (03.12.2026). A pull
 * request that needs Ugur in turn keeps the step waiting, now for that approval.
 */
export async function continueAfterApproval(env: Env, tenantId: string, follow: FollowUp, tool: string, outcome: unknown): Promise<void> {
  const { pending } = follow;
  if (pending.tenantId !== tenantId) return;
  const open = await env.DB.prepare("SELECT 1 FROM workflow_steps WHERE tenant_id = ? AND thread_id = ? AND status IN ('running', 'waiting_approval')").bind(tenantId, pending.threadId).first();
  if (!open) return;
  const finish = async (result: "done" | "failed", text: string) => {
    await emit(env, { tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId, type: "message", data: { text: text.slice(0, 8_000) } });
    await stepFinished(env, { tenantId, threadId: pending.threadId, outcome: result, output: text });
  };
  try {
    if (tool === "repo_commit_files") {
      const commit = (outcome as { commit?: unknown } | null)?.commit;
      if (typeof commit !== "string") throw new Error("der freigegebene Commit kam ohne Commit-ID zurück");
      await committedOnBranch(env, follow, commit);
      const pull = (await ensurePullRequest(env, context(env, pending), follow)) ? "" : " Der Pull Request wartet auf deine Freigabe.";
      await finish("done", `${follow.summary}\n\nNach deiner Freigabe: ${commitLine(follow, commit)}${pull}`);
      return;
    }
    const number = (outcome as { number?: unknown } | null)?.number;
    await finish("done", `${follow.summary}\n\nNach deiner Freigabe ist der Pull Request${typeof number === "number" ? ` #${number}` : ""} offen. Prüfung auf dem Node: ${follow.verify}.`);
  } catch (error) {
    await finish("failed", `Lokale Umsetzung nach deiner Freigabe: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function openJob(env: Env, tenantId: string, nodeId: string): Promise<{ id: string; pending: Pending } | null> {
  const id = await env.CONFIG.get(openJobKey(nodeId));
  if (!id) return null;
  const raw = await env.CONFIG.get(pendingKey(id));
  if (!raw) return null;
  const pending = JSON.parse(raw) as Pending;
  return pending.tenantId === tenantId && pending.nodeId === nodeId ? { id, pending } : null;
}

/**
 * The node says where it is in its job. Shown in the step's conversation, so the Office has something to show during
 * a long run, and counted as a sign of life by the silence limit.
 */
export async function localImplementationProgress(env: Env, tenantId: string, nodeId: string, progress: { id: string; phase: string }): Promise<boolean> {
  const open = await openJob(env, tenantId, nodeId);
  if (!open || open.id !== progress.id || !IMPLEMENT_PHASES.includes(progress.phase as ImplementPhase)) return false;
  const { pending } = open;
  await emit(env, { tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId, type: "local_implementation", data: { phase: "progress", step: progress.phase, jobId: open.id, nodeId } });
  return true;
}

/**
 * The coder's transcript (ADR 0049): every item becomes a `coder_step` event in the step's conversation, so the Office
 * shows the local run like a cloud run, step by step and with its tokens. The broadcasts of one message go out as one
 * batch. Tokens sit on the `usage` items only; `result` repeats the totals for display and carries none, so sums stay
 * right. Each `usage` item is also a row of the usage ledger (coder-usage.ts): a plan at zero cost, an API key at the
 * list price; the CLI's own price is kept as `notionalUsd`.
 */
export async function localImplementationTranscript(env: Env, tenantId: string, nodeId: string, message: { id: string; items: unknown }): Promise<boolean> {
  const open = await cachedOpenJob(env, tenantId, nodeId, message.id);
  if (!open || open.id !== message.id) return false;
  const items = coderItems(message.items);
  if (!items.length) return false;
  const { pending } = open;
  const live = batchedLive(env);
  const worker = { coder: coderOf(pending), model: pending.model, account: pending.account };
  for (const item of items) {
    if (item.kind === "limit") {
      await recordCoderLimit(env, tenantId, worker, item);
      continue;
    }
    await emit(live.env, {
      tenantId,
      agentId: workerOf(pending),
      threadId: pending.threadId,
      taskId: pending.taskId,
      projectId: pending.projectId,
      type: "coder_step",
      data: { ...item, jobId: open.id, nodeId, coder: coderOf(pending) },
      ...(item.kind === "usage" ? { tokensIn: item.tokensIn, tokensOut: item.tokensOut } : {}),
    });
    if (item.kind === "usage") await recordCoderUsage(env, pending, worker, item);
    if (item.kind === "tool_call") cliCalls.set(`${open.id}:${item.callId}`, { tool: item.tool, args: item.args, at: Date.now() });
    if (item.kind === "tool_result") {
      const call = await cliCallOf(env, tenantId, pending.threadId, open.id, item.callId);
      await recordToolCall(env, {
        tenantId, runId: pending.runId, agentId: workerOf(pending), projectId: pending.projectId, step: item.step,
        tool: `${CLI_TOOL}${call?.tool ?? "unbekannt"}`, argsPreview: call?.args, ok: item.ok, resultPreview: item.preview,
        durationMs: call?.at ? Date.now() - call.at : null,
      });
    }
  }
  if (cliCalls.size > 2_000) cliCalls.clear();
  await live.flush();
  return true;
}

/**
 * The tools a CLI used on a machine stand in the tool log like the platform's own (efficiency plan E9), marked by
 * this prefix: "cli:Read", "cli:Bash". Until now they were only lines of the transcript, and a run on a machine
 * looked in the numbers as if it had used no tool at all.
 */
export const CLI_TOOL = "cli:";
/** A call waits here for its result; they can arrive in different messages. */
const cliCalls = new Map<string, { tool: string; args: string; at?: number }>();

/** The call a result belongs to: from memory, or, when another instance took the call, from the transcript. */
async function cliCallOf(env: Env, tenantId: string, threadId: string, jobId: string, callId: string): Promise<{ tool: string; args: string; at?: number } | null> {
  const key = `${jobId}:${callId}`;
  const known = cliCalls.get(key);
  if (known) {
    cliCalls.delete(key);
    return known;
  }
  if (!callId) return null;
  const { results } = await env.DB.prepare("SELECT data FROM events WHERE tenant_id = ? AND thread_id = ? AND type = 'coder_step' ORDER BY id DESC LIMIT 200")
    .bind(tenantId, threadId).all<{ data: string | null }>();
  for (const row of results) {
    try {
      const data = JSON.parse(row.data ?? "{}") as { kind?: string; callId?: string; jobId?: string; tool?: string; args?: string };
      if (data.kind === "tool_call" && data.callId === callId && data.jobId === jobId) return { tool: String(data.tool ?? ""), args: String(data.args ?? "") };
    } catch {
      // A line that is no JSON is no call.
    }
  }
  return null;
}

/** Text the coder is writing right now: only live, never stored, and only when someone watches. */
export async function localImplementationDelta(env: Env, tenantId: string, nodeId: string, message: { id: string; text: string }): Promise<boolean> {
  if (!message.text) return false;
  const open = await cachedOpenJob(env, tenantId, nodeId, message.id);
  if (!open || open.id !== message.id) return false;
  const hub = hubObjectName(tenantId);
  if (!(await watched(env, hub))) return false;
  const payload = JSON.stringify({ type: "delta", agentId: workerOf(open.pending), threadId: open.pending.threadId, seatId: nodeSeat(nodeId), text: message.text.slice(0, 8_000) });
  await env.HUB.get(hub).broadcast(payload).catch((error: unknown) => console.error("coder delta broadcast failed", error));
  return true;
}

/**
 * Deltas arrive every few hundred milliseconds; the open job and the hub's viewers are read once per 15 seconds per
 * node and hub instead of on every message. A job that ended meanwhile only lets a few more live lines through.
 */
const CACHE_MS = 15_000;
const openJobs = new Map<string, { until: number; job: Awaited<ReturnType<typeof openJob>> }>();
const viewers = new Map<string, { until: number; yes: boolean }>();

async function cachedOpenJob(env: Env, tenantId: string, nodeId: string, jobId: string) {
  // By job: a new job of the node is read at once, and "this is not an implementation" (a question, nodes/ask.ts) is
  // remembered as well, so its live lines do not ask the store every time.
  const key = `${tenantId}:${nodeId}:${jobId}`;
  const hit = openJobs.get(key);
  if (hit && hit.until > Date.now()) return hit.job;
  const job = await openJob(env, tenantId, nodeId);
  if (openJobs.size > 200) openJobs.clear();
  openJobs.set(key, { until: Date.now() + CACHE_MS, job });
  return job;
}

async function watched(env: Env, hub: string): Promise<boolean> {
  const hit = viewers.get(hub);
  if (hit && hit.until > Date.now()) return hit.yes;
  const yes = await liveViewers(env.DB, hub).then((count) => count.sockets > 0, () => true);
  viewers.set(hub, { until: Date.now() + CACHE_MS, yes });
  return yes;
}

/**
 * The node no longer works on its job: it reconnected without it (its process restarted), or it stayed away. The step
 * ends now and runs again, on another machine or in the cloud. True when a job was given back.
 */
export async function localImplementationLost(env: Env, tenantId: string, nodeId: string, cause: string): Promise<boolean> {
  const open = await openJob(env, tenantId, nodeId);
  if (!open) return false;
  const { pending } = open;
  await Promise.all([env.CONFIG.delete(pendingKey(open.id)), env.CONFIG.delete(sourceGrantKey(open.id)), env.CONFIG.delete(openJobKey(nodeId))]);
  await finishRun(env, tenantId, pending.runId, "failed", { outcome: cause.slice(0, 500) });
  await emit(env, { tenantId, agentId: workerOf(pending), threadId: pending.threadId, taskId: pending.taskId, projectId: pending.projectId, type: "local_implementation", data: { phase: "lost", jobId: open.id, nodeId, reason: cause } });
  await stepLost(env, { tenantId, threadId: pending.threadId, cause });
  await machineFree(env, tenantId);
  return true;
}

/**
 * Compares what the node says it works on with what the platform gave it. Called with every heartbeat of a node that
 * reports its job (`job` is null when it is idle). A finished job is not lost: its result arrives before the heartbeat.
 */
export async function reconcileLocalImplementation(env: Env, tenantId: string, nodeId: string, reported: string | null): Promise<boolean> {
  const open = await openJob(env, tenantId, nodeId);
  if (!open || open.id === reported) return false;
  return localImplementationLost(env, tenantId, nodeId, "Der Rechner hat sich neu verbunden und arbeitet nicht mehr an diesem Auftrag.");
}
