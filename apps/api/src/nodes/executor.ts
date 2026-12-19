import { emit } from "../events.ts";
import { gh } from "../tools/github.ts";
import type { ToolContext } from "../tools/port.ts";
import { redact } from "../redact.ts";
import { MAX_OUTPUT_CHARS, WORKSTATION_COMMANDS, type WorkstationCommand } from "../workstation/commands.ts";
import type { WorkstationResult } from "../workstation/port.ts";
import { nodeSessionName, type NodeJob, type NodeProgram, type NodeStep, SEEN_WITHIN_SECONDS, validSteps } from "./port.ts";

/**
 * Checking code on the owner's own machine (local-developer-plan.md, step L1; ADR 0042 gate 4). The platform picks
 * an online node, derives the steps from the repository (package manager, scripts) and the allowlist, and hands the
 * node a job with a one-time token for the source archive. Results are kept for an hour per commit and command, so
 * QA reuses the developer's run instead of repeating it.
 */
const JOB_TTL_SECONDS = 15 * 60;
const CACHE_TTL_SECONDS = 60 * 60;
/** Install plus one command stays below the wall time a Durable Object call may wait. */
const MAX_JOB_SECONDS = 540;

/** How a node answers a job while it runs another one; older nodes say it as a failed "source" step. */
export const BUSY = "bearbeitet schon einen Auftrag";

/**
 * How a node marks the summary of a run it cut off (time limit, silence) whose changes it still handed over
 * (tooling/cli, cutOffSummary; efficiency plan E6b). The work is on the branch and it is not finished.
 */
export const CUT_OFF = "Der Stand bis dahin ist übergeben";

/** Where a run stopped because of the machine, not the code: no source (or a busy node), or no time left. */
export function environmentFailure(failedAt: string | null): boolean {
  return failedAt === "source" || failedAt === "timeout" || failedAt === "busy";
}

/** The node refused the job because it is running another one. */
export function nodeBusy(answer: { failedAt: string | null; steps: { output: string }[] }): boolean {
  return answer.failedAt === "busy" || (answer.failedAt === "source" && answer.steps.some((step) => step.output.includes(BUSY)));
}

export interface OnlineNode {
  id: string;
}

/** The node that serves this project now: online, seen recently, bound to the project or to all, with containers. */
export async function onlineNode(context: Pick<ToolContext, "env" | "tenantId" | "projectId">): Promise<OnlineNode | null> {
  if (!context.env.NODE_SESSIONS) return null;
  const { results } = await context.env.DB.prepare(
    `SELECT id, capabilities_json FROM execution_nodes
      WHERE tenant_id = ? AND status = 'online' AND (project_id IS NULL OR project_id = ?) AND last_seen_at > unixepoch() - ?
      ORDER BY last_seen_at DESC LIMIT 5`,
  )
    .bind(context.tenantId, context.projectId, SEEN_WITHIN_SECONDS)
    .all<{ id: string; capabilities_json: string }>();
  const usable = results.find((row) => {
    try {
      return (JSON.parse(row.capabilities_json) as { containers?: { available?: boolean } }).containers?.available === true;
    } catch {
      return false;
    }
  });
  return usable ? { id: usable.id } : null;
}

interface Entry {
  name: string;
  type: string;
}

/** Package manager by lockfile, as the repository's own CI would pick it. */
export function packageManager(names: string[]): { program: NodeProgram; install: string[] } {
  if (names.includes("pnpm-lock.yaml")) return { program: "pnpm", install: ["pnpm", "install", "--frozen-lockfile"] };
  if (names.includes("yarn.lock")) return { program: "yarn", install: ["yarn", "install", "--immutable"] };
  if (names.includes("package-lock.json")) return { program: "npm", install: ["npm", "ci"] };
  return { program: "npm", install: ["npm", "install", "--no-audit", "--no-fund"] };
}

/**
 * The steps for one command: install (with network), then the repository's script of that name (without). A
 * repository without package.json or without the script gets no steps but a clear hint; that is not a failure.
 */
export function stepsFor(names: string[], scripts: Record<string, unknown>, command: WorkstationCommand): { steps: NodeStep[] } | { missing: string } {
  const manager = packageManager(names);
  const install: NodeStep = { name: "install", argv: manager.install, timeoutSeconds: WORKSTATION_COMMANDS.install.timeoutSeconds, network: true };
  if (command === "install") return { steps: [install] };
  if (typeof scripts[command] !== "string") {
    return { missing: `package.json hat kein Skript „${command}“. Lege es an (z. B. "${command}": "…"), damit es lokal, in der Workstation und in der CI gleich läuft.` };
  }
  return { steps: [install, { name: command, argv: [manager.program, "run", command], timeoutSeconds: WORKSTATION_COMMANDS[command].timeoutSeconds, network: false }] };
}

async function planFor(context: ToolContext, repo: string, sha: string, command: WorkstationCommand) {
  const root = await gh<Entry[]>(context, `/repos/${repo}/contents?ref=${sha}`);
  const names = root.filter((entry) => entry.type === "file").map((entry) => entry.name);
  if (!names.includes("package.json")) {
    return { missing: "Das Repository hat kein package.json. Lege eines mit den Skripten „check“ (oder „test“, „lint“) an; dann prüfen Node, Workstation und CI denselben Befehl." };
  }
  const file = await gh<{ content: string; encoding: string }>(context, `/repos/${repo}/contents/package.json?ref=${sha}`);
  let scripts: Record<string, unknown> = {};
  try {
    const text = new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g, "")), (char) => char.charCodeAt(0)));
    scripts = ((JSON.parse(text) as { scripts?: Record<string, unknown> }).scripts ?? {}) as Record<string, unknown>;
  } catch {
    return { missing: "package.json ist kein gültiges JSON." };
  }
  return stepsFor(names, scripts, command);
}

export async function digest(value: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What the source route needs to know about a job; kept in KV for the job's lifetime only. */
export interface SourceGrant {
  tenantId: string;
  nodeId: string;
  repo: string;
  sha: string;
  tokenHash: string;
}

export const sourceGrantKey = (jobId: string) => `node-job:${jobId}`;

export type NodeVerifyResult =
  | (WorkstationResult & { way: "node"; nodeId: string; reused: boolean })
  | { way: "node"; nodeId: string; state: "no_check"; next: string };

/** Runs one allowlisted command for a commit on the node; null when the node is busy or went away (the caller falls back). */
export async function verifyOnNode(context: ToolContext, node: OnlineNode, input: { repo: string; sha: string; command: WorkstationCommand }): Promise<NodeVerifyResult | null> {
  const cacheKey = `node-verify:${context.tenantId}:${input.repo}:${input.sha}:${input.command}`;
  const cached = await context.env.CONFIG.get(cacheKey);
  const kept = cached ? (JSON.parse(cached) as WorkstationResult) : null;
  // Kept before environment failures stopped being kept: such a result is no verdict and is run again.
  if (kept && !environmentFailure(kept.failedAt)) return { ...kept, way: "node", nodeId: node.id, reused: true };

  const plan = await planFor(context, input.repo, input.sha, input.command);
  if ("missing" in plan) return { way: "node", nodeId: node.id, state: "no_check", next: plan.missing };
  if (!validSteps(plan.steps)) throw new Error("Interner Fehler: ungültige Schritte für den Node.");

  const id = crypto.randomUUID();
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const grant: SourceGrant = { tenantId: context.tenantId, nodeId: node.id, repo: input.repo, sha: input.sha, tokenHash: await digest(token) };
  await context.env.CONFIG.put(sourceGrantKey(id), JSON.stringify(grant), { expirationTtl: JOB_TTL_SECONDS });
  const job: NodeJob = {
    version: 1,
    id,
    repo: input.repo,
    sha: input.sha,
    steps: plan.steps,
    maxSeconds: MAX_JOB_SECONDS,
    maxOutputChars: MAX_OUTPUT_CHARS,
    source: { path: `/api/nodes/jobs/${id}/source`, token },
  };
  const started = Date.now();
  context.budget.take();
  const answer = await context.env.NODE_SESSIONS?.get(nodeSessionName(node.id)).run(job).catch((error: unknown) => {
    console.error("node job failed", id, error instanceof Error ? error.message : error);
    return null;
  });
  await context.env.CONFIG.delete(sourceGrantKey(id));
  // A busy node ran nothing: the caller takes the next way, as when the node went away.
  if (!answer || nodeBusy(answer)) return null;

  const result: WorkstationResult = { runId: id, commit: input.sha, ok: answer.ok, failedAt: answer.failedAt, steps: answer.steps.map((step) => ({ ...step, output: redact(step.output) })), durationMs: answer.durationMs || Date.now() - started };
  // Only a verdict on the code is kept; a run the machine could not finish is tried again next time.
  if (!environmentFailure(result.failedAt)) await context.env.CONFIG.put(cacheKey, JSON.stringify(result), { expirationTtl: CACHE_TTL_SECONDS });
  await emit(context.env, {
    tenantId: context.tenantId,
    agentId: context.agentId,
    threadId: context.threadId,
    projectId: context.projectId,
    type: "sandbox_run",
    data: {
      runId: id,
      way: "node",
      nodeId: node.id,
      repo: input.repo,
      ref: input.sha,
      command: input.command,
      commit: input.sha,
      ok: result.ok,
      failedAt: result.failedAt,
      durationMs: result.durationMs,
      steps: result.steps.map(({ name, exitCode, durationMs }) => ({ name, exitCode, durationMs })),
    },
  });
  return { ...result, way: "node", nodeId: node.id, reused: false };
}
