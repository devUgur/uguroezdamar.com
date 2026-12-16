import { callerName, type Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { syncTaskIssue } from "../github/issues.ts";
import { threadObjectName } from "../tenancy.ts";
import { areaConflict, budgetBlock, capacityBlock, parseAreas, stops } from "../work/limits.ts";
import { claimsOf, reworkOrder } from "../work/claims.ts";
import { CUT_OFF } from "../nodes/executor.ts";
import { writeSprintReport } from "../work/capacity.ts";
import { CHANGE_REQUEST } from "../work/plan.ts";
import { loadTask } from "../work/tasks.ts";
import { transitionStatements, transitionTask } from "../work/transition.ts";
import { handoffOf, MAX_REWORK, ROUNDS_SPENT, VERIFY_CONVENTION } from "./delivery.ts";
import { type DeliveryFacts, deliveryFacts, factsText } from "./facts.ts";
import { latestReview, scoreStep } from "./scorers.ts";
import { codeStep, findStep, flowDefinition, flowOf, nextStep, onTicket, producedBy, stepLabel, TICKET_FLOWS, TICKET_FLOWS_SQL, type WorkflowKind, verdictStep, writesArtifacts } from "./flows.ts";
import { DesignRefused, designWanted, publishDesign } from "./design.ts";
import { PROTECTED_PATHS } from "../approvals.ts";
import { reportFlow } from "../work/delegation-report.ts";
import { requestWake, wakeAutopilot } from "../work/wake.ts";
import { finishReport } from "./report.ts";
import { patchIn, REVIEW_STEP } from "./review.ts";
import { type AppliedPatch, applyPatch, patchProblems } from "../work/plan-patch.ts";
import { planOf } from "../work/plan.ts";
import { pullRequestBranch } from "./branch.ts";
import { closeSupersededPull, type Completion, completeWithoutOwner, type MergeConflict } from "./complete.ts";
import { isRegressionTask } from "../work/base.ts";
import { WAITS_FOR_DEV } from "../work/reason.ts";
import { CHANGE_REQUEST_LENGTH } from "./planning.ts";
import type { WorkflowPort } from "./port.ts";
import { type MachineProgress, machineProgress } from "./progress.ts";
import { startStep, type WorkflowRunRow } from "./steps.ts";
import { parkStep, SeatWait, takeWait, waitingSteps } from "./waits.ts";
import { OPEN, workflowRuns } from "./run-store.ts";
import { AUTO_PREFIX, AUTO_RETRIES, BUSY_PREFIX, GAP_PREFIX, MAX_BUSY_WAITS, noModelNote, resultGap, resumeTime, retryHelps, retryNote } from "./recovery.ts";
import { busyWaitMs } from "../models/port.ts";

/**
 * The workflow engine on SQL (ADR 0040 P3, ADR 0041). A step is an agent run; when the run ends, the runtime reports
 * it here and the engine moves on, waits for an approval or Ugur's answers, sends work back after a review, or hands
 * over to Ugur. The flows are files (definitions/flows, orchestration plan O1): the engine acts on what a step
 * produces and how its flow ends, not on names. Nothing host-specific: the same engine runs on Cloudflare and on a
 * Node host.
 */
export class WorkflowError extends Error {
  constructor(message: string, readonly status = 409) {
    super(message);
  }
}

export const workflowCaller = (tenantId: string): Caller => ({ actor: "workflow", tenantId, scopes: [] });

function openRun(env: Env, tenantId: string, taskId: string): Promise<WorkflowRunRow | null> {
  return workflowRuns(env.DB).open(tenantId, taskId);
}

async function changed(env: Env, run: WorkflowRunRow, status: string, step: string, note?: string) {
  await emit(env, { tenantId: run.tenant_id, taskId: run.task_id, projectId: run.project_id ?? undefined, type: "workflow_updated", data: { workflowRunId: run.id, kind: run.kind, status, step, note } });
  // A flow that stopped running is an event for the project's autopilot (masterplan R2): it looks once this change is through.
  if (status !== "running") requestWake(run.tenant_id, run.project_id);
  // Something now waits on Ugur: the inbox announces it at once (PL6); loaded here, push.ts reaches back into the engine.
  if (status === "waiting_owner" || status === "awaiting_acceptance") {
    await (await import("../notify/push.ts")).notifyOwner(env, run.tenant_id).catch((error: unknown) => console.error("[push] not announced", error instanceof Error ? error.message : error));
  }
  // Delegated work says in the conversation it came from what it does (orchestration plan O2); a failed note stops nothing.
  await reportFlow(env, run, status, step, note).catch((error: unknown) => console.error("delegation report failed", error instanceof Error ? error.message : error));
}

/** For flows that finish outside the engine (projects/goal.ts): the office hears about it like any other change. */
export const changedRun = changed;

async function waitForOwner(env: Env, run: WorkflowRunRow, note: string, blockTask = false): Promise<void> {
  await workflowRuns(env.DB).setStatus(run, "waiting_owner", note);
  if (blockTask && onTicket(run.kind)) {
    await transitionTask(env, {
      tenantId: run.tenant_id, taskId: run.task_id, from: ["in_progress", "review"], to: "blocked", source: "workflow", reason: "wartet auf Ugur",
      set: { sql: "output = ?", binds: [note.slice(0, 5_000)] },
    });
  }
  await changed(env, run, "waiting_owner", run.step, note);
}

const attemptsOf = (env: Env, run: WorkflowRunRow, step: string) => workflowRuns(env.DB).attempts(run, step);

/**
 * The step itself or, when it runs only on a condition that does not hold, the next one that runs: a design step only
 * for an initiative that wants a design (orchestration plan O4). Undefined after the last step.
 */
async function runnable(env: Env, run: WorkflowRunRow, step: string | undefined): Promise<string | undefined> {
  let candidate = step;
  while (candidate && findStep(run.kind, candidate)?.when === "design" && !(await designWanted(env, run.tenant_id, run.task_id))) candidate = nextStep(run.kind, candidate);
  return candidate;
}

/** Whether the open run of this task holds at a gate (the design waits for Ugur, O4). */
export async function atGate(env: Env, tenantId: string, taskId: string): Promise<boolean> {
  const run = await openRun(env, tenantId, taskId);
  return Boolean(run && waitsAtGate(run));
}

/** A run that holds after a gated step for Ugur's approval of its result; the flow has steps after it. */
export function waitsAtGate(run: Pick<WorkflowRunRow, "kind" | "step" | "status">): boolean {
  return run.status === "awaiting_acceptance" && findStep(run.kind, run.step)?.gate === "owner" && Boolean(nextStep(run.kind, run.step));
}
const roundsSinceQa = (env: Env, run: WorkflowRunRow) => workflowRuns(env.DB).roundsSince(run, codeStep(run.kind) ?? "", verdictStep(run.kind));

/**
 * Starts a step, or parks it when it has to wait for a machine (waits.ts): the run stays `running`, its note says what
 * it waits for, and resumeWaitingSteps starts it once a machine is free. Returns the step's conversation, null while
 * it waits.
 */
async function startOrWait(env: Env, caller: Caller, run: WorkflowRunRow, step: string, note = "", attempt = 1, options: { branch?: string } = {}): Promise<string | null> {
  try {
    return await startStep(env, caller, run, step, note, attempt, options);
  } catch (error) {
    if (!(error instanceof SeatWait)) throw error;
    await parkStep(env, run.tenant_id, run.id, { step, note, attempt, branch: options.branch, reason: error.message, cause: error.kind });
    await workflowRuns(env.DB).moveTo(run, step, error.message);
    await emit(env, { tenantId: run.tenant_id, taskId: run.task_id, projectId: run.project_id ?? undefined, type: "implementation_placed", data: { where: "waiting", workflowRunId: run.id, reason: error.message } });
    await changed(env, run, "running", step, error.message);
    return null;
  }
}

/**
 * Steps that waited for a machine get their chance: called when a machine finished a job or said it is ready, when
 * the owner changed where a project or ticket runs, and by the host's clock. A step is taken out of the queue before
 * it starts, so two callers never start it twice; one that still has to wait goes back in with the reason of now.
 * Returns how many steps started.
 */
export async function resumeWaitingSteps(env: Env, tenantId?: string): Promise<number> {
  let started = 0;
  for (const wait of await waitingSteps(env, tenantId)) {
    if (!(await takeWait(env, wait.tenant_id, wait.run_id))) continue;
    const run = await workflowRuns(env.DB).get(wait.tenant_id, wait.run_id);
    // Cancelled or handed to the owner meanwhile: nothing to start.
    if (!run || run.status !== "running") continue;
    try {
      const threadId = await startStep(env, workflowCaller(wait.tenant_id), run, wait.step, wait.note ?? "", wait.attempt, wait.branch ? { branch: wait.branch } : {});
      started += 1;
      await changed(env, run, "running", wait.step, threadId ? "ein Rechner ist frei" : undefined);
    } catch (error) {
      if (error instanceof SeatWait) {
        await parkStep(env, wait.tenant_id, wait.run_id, { step: wait.step, note: wait.note ?? "", attempt: wait.attempt, branch: wait.branch ?? undefined, reason: error.message, cause: error.kind });
        // Only a new reason is news: the same wait is not announced with every sign of life of a machine.
        if (error.message !== wait.reason) {
          await workflowRuns(env.DB).setNote(run, error.message);
          await changed(env, run, "running", wait.step, error.message);
        }
        continue;
      }
      await waitForOwner(env, run, `${stepLabel(run.kind, wait.step)} konnte nicht starten: ${error instanceof Error ? error.message : String(error)}`, true);
    }
  }
  return started;
}

async function begin(env: Env, caller: Caller, kind: WorkflowKind, task: { id: string; project_id: string | null }): Promise<{ workflowRunId: string; threadId: string | null }> {
  const id = crypto.randomUUID();
  const draft: WorkflowRunRow = { id, tenant_id: caller.tenantId, task_id: task.id, project_id: task.project_id, status: "running", kind, step: flowOf(kind)[0]!.id, rework: 0 };
  const first = (await runnable(env, draft, draft.step)) ?? draft.step;
  const run: WorkflowRunRow = { ...draft, step: first };
  await workflowRuns(env.DB).create(run, caller.actor);
  try {
    const threadId = await startOrWait(env, caller, run, first);
    if (threadId) await changed(env, run, "running", first);
    return { workflowRunId: id, threadId };
  } catch (error) {
    await waitForOwner(env, run, `Start fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`, true);
    throw new WorkflowError("Der Ablauf konnte nicht starten.", 502);
  }
}

/**
 * Starts the team on a ready task: developer → QA reviewer → Ugur's acceptance or a merge by autonomy. With
 * `kind = "quick"` the developer alone does a small job, and Ugur accepts it (orchestration plan O2).
 */
export async function startDelivery(env: Env, caller: Caller, taskId: string, kind: WorkflowKind = "delivery"): Promise<{ workflowRunId: string; threadId: string | null }> {
  if (!onTicket(kind) || flowDefinition(kind).report) throw new WorkflowError(`„${kind}“ liefert kein Ticket.`);
  const task = await loadTask(env, caller.tenantId, taskId);
  if (!task) throw new WorkflowError("Aufgabe nicht gefunden.", 404);
  if (task.status !== "ready") throw new WorkflowError("Nur Aufgaben auf „Ready“ kann das Team übernehmen.");
  if (await openRun(env, caller.tenantId, taskId)) throw new WorkflowError("Für diese Aufgabe läuft schon ein Ablauf.");

  // The owner's limits (work/limits.ts): a full team or a used-up budget starts nothing new; the ticket stays ready.
  const areas = parseAreas((await env.DB.prepare("SELECT areas FROM tasks WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, taskId).first<{ areas: string | null }>())?.areas);
  const full = (await capacityBlock(env, caller.tenantId, task.project_id, areas)) ?? stops(await budgetBlock(env, caller.tenantId, task.project_id, taskId))?.message;
  if (full) throw new WorkflowError(full, 429);
  // Room in the project, but maybe not for this ticket: it waits while it would change what another one changes.
  const overlap = await areaConflict(env, caller.tenantId, task.project_id, areas);
  if (overlap) throw new WorkflowError(overlap, 409);
  const claim = await transitionTask(env, { tenantId: caller.tenantId, taskId, from: ["ready"], to: "in_progress", source: "workflow", actor: caller.actor, reason: `${kind} gestartet` });
  if (!claim) throw new WorkflowError("Aufgabe wurde gerade geändert. Bitte neu laden.");
  // A flow that ends in a verdict needs something to judge against (efficiency plan E8b). A ticket Ugur wrote by hand or
  // the Assistent made from his words has neither criteria nor claims: QA could then only say "a person must look",
  // after the whole implementation was paid for. The order itself is what he wants done, so it becomes the criteria,
  // and says where it came from. Refusing instead would stop exactly the tickets he orders himself.
  if (verdictStep(kind) && !task.acceptance_criteria?.trim() && !(await claimsOf(env.DB, caller.tenantId, taskId)).length) {
    task.acceptance_criteria = criteriaFromOrder(task);
    await env.DB.prepare("UPDATE tasks SET acceptance_criteria = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(task.acceptance_criteria, caller.tenantId, taskId).run();
  }
  return begin(env, caller, kind, task);
}

/**
 * Starts a flow that ends with a report on a ticket from the backlog (efficiency plan E18). It reads only, so it takes
 * no place of the team and shares no area with a running ticket; the money limits hold for each of its model calls.
 */
export async function startReport(env: Env, caller: Caller, taskId: string, kind: WorkflowKind): Promise<{ workflowRunId: string; threadId: string | null }> {
  if (!flowDefinition(kind).report) throw new WorkflowError(`„${kind}“ endet nicht mit einem Bericht.`);
  const task = await loadTask(env, caller.tenantId, taskId);
  if (!task) throw new WorkflowError("Aufgabe nicht gefunden.", 404);
  // Both moves in one batch: on "ready" alone the autopilot would take the ticket for one to deliver.
  const move = { tenantId: caller.tenantId, taskId, source: "workflow", actor: caller.actor, reason: `${kind} gestartet` } as const;
  const moved = await env.DB.batch([...transitionStatements(env, { ...move, from: ["backlog"], to: "ready" }), ...transitionStatements(env, { ...move, from: ["ready"], to: "in_progress" })]);
  if (!moved[3]?.meta.changes) throw new WorkflowError("Aufgabe wurde gerade geändert. Bitte neu laden.");
  return begin(env, caller, kind, task);
}

/** How criteria begin that the platform took from the order because the ticket had none (E8b). */
export const FROM_ORDER = "Aus dem Auftrag übernommen (das Ticket hatte keine eigenen Kriterien):";

/** The order of a ticket as its acceptance criteria: what it asks for is done, and nothing else is changed. */
export function criteriaFromOrder(task: { title: string; description: string | null }): string {
  const order = [task.title.trim(), task.description?.trim()].filter(Boolean).join(": ").replace(/\s+/g, " ").slice(0, 800);
  return `${FROM_ORDER}\n- Umgesetzt ist, was der Auftrag verlangt: ${order}\n- Außerhalb des Auftrags ist nichts geändert.`;
}

/** How a quick job that grew too big waits for Ugur; the office offers to hand it to the team. */
export const TOO_BIG = "Größer als ein Schnellauftrag";

/** Why the pull request of a small job is too big for it, or null: too many files, or a protected one. */
export function tooBig(files: readonly string[], maxFiles: number): string | null {
  const guarded = files.filter((path) => PROTECTED_PATHS.some((entry) => entry.pattern.test(path.replace(/^\/+/, ""))));
  if (guarded.length) return `${TOO_BIG}: geschützte Dateien (${guarded.slice(0, 3).join(", ")}). Als Team-Ticket mit Review weiter?`;
  if (files.length > maxFiles) return `${TOO_BIG}: ${files.length} geänderte Dateien, erlaubt sind ${maxFiles}. Als Team-Ticket mit Review weiter?`;
  return null;
}

/**
 * Ugur hands a quick job that grew too big to the team: the same run goes on as a delivery, its pull request goes to
 * the reviewer next. Nothing is implemented twice.
 */
export async function escalateToTeam(env: Env, caller: Caller, taskId: string): Promise<void> {
  const run = await openRun(env, caller.tenantId, taskId);
  if (!run || !flowDefinition(run.kind).maxFiles || run.status !== "waiting_owner") throw new WorkflowError("Kein Schnellauftrag wartet hier auf dich.");
  const code = codeStep("delivery");
  if (!code || codeStep(run.kind) !== code) throw new WorkflowError("Der Schnellauftrag passt nicht zur Team-Lieferung.");
  const claimed = await env.DB.prepare("UPDATE workflow_runs SET kind = 'delivery', status = 'running', note = NULL, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = 'waiting_owner'")
    .bind(caller.tenantId, run.id).run();
  if (!claimed.meta.changes) throw new WorkflowError("Der Ablauf wurde gerade geändert. Bitte neu laden.");
  const team: WorkflowRunRow = { ...run, kind: "delivery", status: "running" };
  await changed(env, team, "running", run.step, "als Team-Ticket mit Review weiter");
  await advance(env, team, code, "Ugur hat den Schnellauftrag an das Team gegeben: Der Pull Request geht in die Prüfung.");
}

/** Starts the planning of an initiative (ADR 0041): from Ugur's wish to concept, backlog and a proposed sprint. */
export async function startPlanning(env: Env, caller: Caller, initiativeId: string): Promise<{ workflowRunId: string; threadId: string | null }> {
  const task = await loadTask(env, caller.tenantId, initiativeId);
  if (!task || (task as { kind?: string }).kind !== "initiative") throw new WorkflowError("Vorhaben nicht gefunden.", 404);
  if (await openRun(env, caller.tenantId, initiativeId)) throw new WorkflowError("Für dieses Vorhaben läuft schon eine Planung.");
  return begin(env, caller, "planning", task);
}

/**
 * Starts the work on a project's goal (ADR 0059, Z3): assessment and a draft of PRODUCT.md, kept below an initiative
 * like a plan, so questions, change requests and the machine's turn work as they do for planning.
 */
export async function startOnboarding(env: Env, caller: Caller, initiativeId: string): Promise<{ workflowRunId: string; threadId: string | null }> {
  const task = await loadTask(env, caller.tenantId, initiativeId);
  if (!task || (task as { kind?: string }).kind !== "initiative") throw new WorkflowError("Vorhaben nicht gefunden.", 404);
  if (await openRun(env, caller.tenantId, initiativeId)) throw new WorkflowError("Für dieses Ziel läuft schon ein Entwurf.");
  return begin(env, caller, "onboarding", task);
}

/** An approval Ugur can still decide; one past its time can only be proposed anew. */
const OPEN_APPROVAL = "status = 'pending' AND (expires_at IS NULL OR expires_at > unixepoch())";

/**
 * An approval of a step's conversation left "pending" (decided, withdrawn, expired): the step works again as soon as
 * nothing else in its conversation waits for Ugur. "waiting_approval" is only true while an approval is open; before
 * this the step kept it while the agent already went on after the decision, and the Office showed a wait at the seat
 * of that run that nobody could end (03.12.2026). A step nobody resumes is caught by the silence limit like any other.
 */
export async function approvalSettled(env: Env, tenantId: string, threadId: string): Promise<void> {
  const step = await env.DB.prepare(
    `UPDATE workflow_steps SET status = 'running' WHERE tenant_id = ? AND thread_id = ? AND status = 'waiting_approval'
       AND NOT EXISTS (SELECT 1 FROM approvals WHERE tenant_id = ? AND thread_id = ? AND ${OPEN_APPROVAL})
     RETURNING run_id, step`,
  )
    .bind(tenantId, threadId, tenantId, threadId)
    .first<{ run_id: string; step: string }>();
  if (!step) return;
  const run = await workflowRuns(env.DB).get(tenantId, step.run_id);
  if (run?.status === "running") await changed(env, run, "running", step.step, "geht nach deiner Entscheidung weiter");
}

/**
 * Approvals nobody decided in time end here, on the host's clock: without it their steps waited for a decision that
 * could no longer be made. Each step then runs again or, silent, is retried by the silence limit.
 */
export async function expireApprovals(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ UPDATE approvals SET status = 'expired' WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at <= unixepoch()
     RETURNING tenant_id, thread_id`,
  ).all<{ tenant_id: string; thread_id: string | null }>();
  const threads = new Map(results.filter((row) => row.thread_id).map((row) => [`${row.tenant_id}:${row.thread_id}`, row]));
  for (const row of threads.values()) await approvalSettled(env, row.tenant_id, row.thread_id ?? "");
  return results.length;
}

/**
 * Called by the runtime when the run of a conversation ends. Only conversations that are workflow steps matter.
 * An open approval keeps the step waiting: the agent resumes after Ugur's decision and ends again later.
 */
export async function stepFinished(env: Env, input: { tenantId: string; threadId: string; outcome: "done" | "failed" | "cancelled"; output: string }): Promise<boolean> {
  const handled = await finishStep(env, input);
  // The event is over: where it ended a flow, the project's autopilot takes the next step now, not with the next tick.
  await wakeAutopilot(env);
  return handled;
}

async function finishStep(env: Env, input: { tenantId: string; threadId: string; outcome: "done" | "failed" | "cancelled"; output: string }): Promise<boolean> {
  const step = await env.DB.prepare(
    "SELECT id, run_id, step, agent_id, attempt FROM workflow_steps WHERE tenant_id = ? AND thread_id = ? AND status IN ('running', 'waiting_approval')",
  )
    .bind(input.tenantId, input.threadId)
    .first<{ id: string; run_id: string; step: string; agent_id: string; attempt: number }>();
  if (!step) {
    // A conversation that was a step stays the engine's: a late or stopped run of it must not move the task itself.
    return Boolean(await env.DB.prepare("SELECT 1 FROM workflow_steps WHERE tenant_id = ? AND thread_id = ?").bind(input.tenantId, input.threadId).first());
  }
  const run = await workflowRuns(env.DB).get(input.tenantId, step.run_id);
  if (!run || run.status === "cancelled" || run.status === "done") return true;

  const pending = await env.DB.prepare(`SELECT 1 FROM approvals WHERE tenant_id = ? AND thread_id = ? AND ${OPEN_APPROVAL}`).bind(input.tenantId, input.threadId).first();
  if (input.outcome === "done" && pending) {
    await env.DB.prepare("UPDATE workflow_steps SET status = 'waiting_approval' WHERE tenant_id = ? AND id = ?").bind(input.tenantId, step.id).run();
    await changed(env, run, "running", step.step, "wartet auf deine Freigabe");
    return true;
  }

  const produced = producedBy(run.kind, step.step);
  const artifacts = writesArtifacts(run.kind);
  // Questions to Ugur come first: with his answers the step runs again anyway.
  // On a ticket only the code may ask (efficiency plan E9): the developer needs a decision the ticket does not give.
  const asks = input.outcome === "done" && (artifacts || produced === "code") ? await openQuestions(env, run) : 0;
  const asking = asks > 0 && !artifacts;
  // A step is done only when it delivered what it produces (recovery.ts); a gap is a failed pass, not a result.
  const gap = input.outcome === "done" && !asks ? await resultGap(env, run, produced, input.output) : null;
  const delivered = input.outcome === "done" && !gap && !asking;
  // Read once: the handoff names them and the scorers rate them.
  const facts = delivered && produced === "code" && run.project_id
    ? await deliveryFacts(env.DB, run.tenant_id, run.project_id, run.task_id).catch(() => null)
    : null;
  const summary = delivered ? stepSummary(input.output, facts) : `${gap ? `${GAP_PREFIX} ${gap}\n\n` : ""}${input.output}`.slice(0, 2_000);
  const closed = await env.DB.prepare(
    "UPDATE workflow_steps SET status = ?, summary = ?, finished_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status IN ('running', 'waiting_approval')",
  )
    .bind(delivered ? "done" : "failed", summary, input.tenantId, step.id)
    .run();
  if (!closed.meta.changes) return true;

  if (!delivered) {
    // The ticket waits for Ugur, not for another try: with his answers the step runs again (answerOwnerQuestions).
    if (asking) await waitForOwner(env, run, `${asks} Rückfrage(n) an dich. Mit deinen Antworten läuft „${stepLabel(run.kind, step.step)}“ erneut.`, true);
    else if (input.outcome === "cancelled") await waitForOwner(env, run, `${stepLabel(run.kind, step.step)} wurde abgebrochen: ${input.output.slice(0, 500)}`, true);
    else await recover(env, run, { id: step.id, step: step.step }, input.output, gap);
    return true;
  }
  await scoreStep(env.DB, { tenantId: run.tenant_id, stepId: step.id, runId: run.id, agentId: step.agent_id }, {
    kind: run.kind,
    step: step.step,
    attempt: step.attempt ?? 1,
    output: input.output,
    facts,
    review: produced === "verdict" ? await latestReview(env.DB, run.task_id) : null,
  });
  if (artifacts) {
    // The full answer is the step's artifact; the next roles read it, Ugur sees it in the office.
    await env.DB.prepare(
      `INSERT INTO planning_artifacts (tenant_id, initiative_id, kind, version, content, agent_id, thread_id)
       VALUES (?, ?, ?, COALESCE((SELECT MAX(version) FROM planning_artifacts WHERE tenant_id = ? AND initiative_id = ? AND kind = ?), 0) + 1, ?, ?, ?)`,
    )
      .bind(input.tenantId, run.task_id, step.step, input.tenantId, run.task_id, step.step, input.output.slice(0, 60_000), step.agent_id, input.threadId)
      .run();
    if (asks) {
      await waitForOwner(env, run, `${asks} Rückfrage(n) an dich. Mit deinen Antworten läuft „${stepLabel(run.kind, step.step)}“ erneut.`);
      return true;
    }
    // A gated step holds the flow until Ugur approves its result or asks for changes (O4: the design before the plan).
    if (findStep(run.kind, step.step)?.gate === "owner" && (await runnable(env, run, nextStep(run.kind, step.step)))) {
      await workflowRuns(env.DB).setStatus(run, "awaiting_acceptance", `${stepLabel(run.kind, step.step)} wartet auf deine Freigabe`);
      await changed(env, run, "awaiting_acceptance", step.step);
      return true;
    }
  }
  await advance(env, run, step.step, input.output);
  return true;
}

async function openQuestions(env: Env, run: WorkflowRunRow): Promise<number> {
  const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM owner_questions WHERE tenant_id = ? AND initiative_id = ? AND answer IS NULL").bind(run.tenant_id, run.task_id).first<{ n: number }>();
  return Number(open?.n ?? 0);
}

/**
 * A pass failed or did not deliver: it runs again by itself, told why, at most AUTO_RETRIES times in a row (recovery.ts).
 * QA has its own way back through its verdict, and a step no capable model can take waits for Ugur at once.
 */
async function recover(env: Env, run: WorkflowRunRow, row: { id: string; step: string }, output: string, gap: string | null): Promise<void> {
  const label = stepLabel(run.kind, row.step);
  const busy = gap ? null : busyWaitMs(output);
  if (busy !== null) {
    await waitForModels(env, run, row, label, output, busy);
    return;
  }
  const why = gap ? `${label} ist unvollständig: ${gap}` : `${label} ist nicht durchgelaufen: ${output.slice(0, 500)}`;
  if (!gap && !retryHelps(output)) {
    await waitForOwner(env, run, noModelNote(label, output), true);
    return;
  }
  if (producedBy(run.kind, row.step) === "verdict") {
    await waitForOwner(env, run, why, true);
    return;
  }
  // The passes of this step before this one, newest first: those the engine already repeated, in a row, count.
  const { results } = await env.DB.prepare("SELECT id, summary FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ? ORDER BY started_at DESC, rowid DESC LIMIT 10")
    .bind(run.tenant_id, run.id, row.step).all<{ id: string; summary: string | null }>();
  const before = results.filter((entry) => entry.id !== row.id);
  const repeated = before.findIndex((entry) => !entry.summary?.startsWith(AUTO_PREFIX));
  const retries = repeated === -1 ? before.length : repeated;
  if (retries >= AUTO_RETRIES) {
    await waitForOwner(env, run, `${why} Die Plattform hat den Schritt schon ${retries}-mal selbst wiederholt.`, true);
    return;
  }
  await env.DB.prepare("UPDATE workflow_steps SET summary = ? || COALESCE(summary, '') WHERE tenant_id = ? AND id = ?").bind(`${AUTO_PREFIX} `, run.tenant_id, row.id).run();
  const hint = retryNote(gap, output);
  try {
    const again = await startOrWait(env, workflowCaller(run.tenant_id), run, row.step, row.step === codeStep(run.kind) ? await withBranch(env, run, hint) : hint, (await attemptsOf(env, run, row.step)) + 1);
    if (again) await changed(env, run, "running", row.step, `neuer Durchgang (${retries + 1}. automatische Wiederholung)`);
  } catch (error) {
    await waitForOwner(env, run, `${why} Der neue Durchgang konnte nicht starten: ${error instanceof Error ? error.message : String(error)}`, true);
  }
}

/**
 * Every model that may take the step was busy (models/port.ts, MODELS_BUSY): the step does not run again at once, it
 * is parked until the first of them is free and the host's clock starts it then (resumeWaitingSteps). Only after
 * MAX_BUSY_WAITS such waits in a row does Ugur decide; a pass that waited counts as no failed round.
 */
async function waitForModels(env: Env, run: WorkflowRunRow, row: { id: string; step: string }, label: string, output: string, waitMs: number): Promise<void> {
  await env.DB.prepare("UPDATE workflow_steps SET summary = ? || COALESCE(summary, '') WHERE tenant_id = ? AND id = ?").bind(`${BUSY_PREFIX} `, run.tenant_id, row.id).run();
  const { results } = await env.DB.prepare("SELECT summary FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ? ORDER BY started_at DESC, rowid DESC LIMIT ?")
    .bind(run.tenant_id, run.id, row.step, MAX_BUSY_WAITS + 1).all<{ summary: string | null }>();
  const inRow = results.findIndex((entry) => !entry.summary?.startsWith(BUSY_PREFIX));
  const waits = inRow === -1 ? results.length : inRow;
  if (waits > MAX_BUSY_WAITS) {
    await waitForOwner(env, run, `${label} wartet: Die passenden Modelle waren ${waits}-mal hintereinander ausgelastet. Hinterlege einen Schlüssel für ein weiteres Modell oder lass den Schritt auf deinem Rechner laufen, dann „Erneut versuchen“. Zuletzt: ${output.slice(0, 300)}`, true);
    return;
  }
  const at = Date.now() + waitMs;
  const reason = `Alle passenden Modelle sind gerade ausgelastet; „${label}“ geht um ${resumeTime(at)} Uhr weiter.`;
  const hint = `${label} wurde unterbrochen, weil kein Modell antworten konnte. Mach dort weiter, wo der letzte Durchgang aufgehört hat.`;
  const note = row.step === codeStep(run.kind) ? await withBranch(env, run, hint) : hint;
  await parkStep(env, run.tenant_id, run.id, { step: row.step, note, attempt: (await attemptsOf(env, run, row.step)) + 1, reason, cause: "quota", notBefore: at });
  await workflowRuns(env.DB).moveTo(run, row.step, reason);
  await emit(env, { tenantId: run.tenant_id, taskId: run.task_id, projectId: run.project_id ?? undefined, type: "implementation_placed", data: { where: "waiting", workflowRunId: run.id, reason } });
  await changed(env, run, "running", row.step, reason);
}

/**
 * Rounds of implementation without a checkable result before the ticket leaves the developer (PL2): three, then the
 * planner cuts it anew (with the autopilot) or Ugur decides. A QA rework also counts as a round.
 */
export const MAX_IMPLEMENT_ATTEMPTS = 3;

/** The latest code_verify of this run's code steps: way and state, or null when none ran. */
async function lastVerification(env: Env, run: WorkflowRunRow): Promise<{ way: string; state: string } | null> {
  // `+id`: found by thread and type, then sorted; a plain ORDER BY id walks all events of the tenant.
  const row = await env.DB.prepare(
    `SELECT data FROM events WHERE tenant_id = ? AND type = 'code_verified'
       AND thread_id IN (SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ?)
     ORDER BY +id DESC LIMIT 1`,
  )
    .bind(run.tenant_id, run.tenant_id, run.id, codeStep(run.kind) ?? "")
    .first<{ data: string | null }>();
  try {
    const data = JSON.parse(row?.data ?? "null") as { way?: string; state?: string } | null;
    return data?.state ? { way: data.way ?? "?", state: data.state } : null;
  } catch {
    return null;
  }
}

/** A further round of implementation continues the open pull request instead of starting a second one. */
async function withBranch(env: Env, run: WorkflowRunRow, note: string): Promise<string> {
  const branch = await pullRequestBranch(env, run);
  if (!branch) return note;
  return `${note}\n\nDie Arbeit an diesem Ticket liegt auf ${branch}. Arbeite auf diesem Branch weiter und öffne keinen zweiten Pull Request; hat der Branch schon einen offenen PR, erscheinen neue Commits dort.`.trim();
}

/** What is missing for a real, green run; null when there is one. */
export function verificationGap(verification: { way: string; state: string } | null): string | null {
  if (!verification) return "code_verify wurde nicht aufgerufen. Prüfe den letzten Commit des PR-Branches mit code_verify.";
  if (verification.state === "passed") return null;
  if (verification.state === "no_check" || verification.state === "no_ci") {
    return `code_verify hat nichts ausführen können (kein Prüfskript). Lege es in diesem Ticket an: package.json mit dem Skript „check“, das die Abnahmekriterien prüft (für Markdown z. B. markdownlint-cli2 als devDependency). Dann erneut code_verify. ${VERIFY_CONVENTION}`;
  }
  if (verification.state === "pending") return "Die Prüfung läuft noch. Rufe code_verify erneut auf, bis ein Ergebnis da ist.";
  if (verification.state === "unavailable") return "Die Prüfumgebung hat den letzten Lauf nicht zu Ende gebracht; das liegt nicht am Code. Rufe code_verify erneut auf, ohne den Code deswegen zu ändern.";
  return "code_verify ist rot. Behebe die Fehler aus dem Log-Ende, committe auf denselben Branch und prüfe erneut.";
}

/**
 * Whether an implementation step of this run opened a pull request: an approved (that is, executed) request, or a
 * successful call that needed no approval. A rework round may push to the pull request of an earlier round.
 */
async function pullRequestOpened(env: Env, run: WorkflowRunRow): Promise<boolean> {
  const threads = "SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ?";
  const code = codeStep(run.kind) ?? "";
  const found = await env.DB.prepare(
    `SELECT 1 AS found FROM approvals WHERE tenant_id = ? AND action = 'repo_open_pull_request' AND status = 'approved' AND thread_id IN (${threads})
     UNION ALL
     SELECT 1 AS found FROM tool_calls c JOIN runs r ON r.id = c.run_id
      WHERE c.tenant_id = ? AND c.tool = 'repo_open_pull_request' AND c.ok = 1 AND c.approval_id IS NULL AND r.thread_id IN (${threads})
     LIMIT 1`,
  )
    .bind(run.tenant_id, run.tenant_id, run.id, code, run.tenant_id, run.tenant_id, run.id, code)
    .first();
  return Boolean(found);
}

async function advance(env: Env, run: WorkflowRunRow, finished: string, output: string, hint = ""): Promise<void> {
  const caller = workflowCaller(run.tenant_id);
  let next = await runnable(env, run, nextStep(run.kind, finished));
  let note = hint;
  const produced = producedBy(run.kind, finished);
  const code = codeStep(run.kind);
  // A verdict needs something to check: code is done only with a pull request and a real, green run.
  if (produced === "code") {
    const opened = await pullRequestOpened(env, run);
    const verification = opened ? await lastVerification(env, run) : null;
    let gap = opened ? verificationGap(verification) : "Es gibt noch keinen Pull Request. Öffne ihn mit repo_open_pull_request.";
    // No check script: the platform writes it from a template instead of the model (PL3; loaded here, it uses tools).
    if (gap && verification?.state === "no_check") gap = (await (await import("./verify-bootstrap.ts")).setUpCheck(env, run)) ?? gap;
    // A run the machine cut off handed over what it had (E6b): green or not, QA would judge half a ticket.
    if (!gap && output.includes(CUT_OFF)) gap = "Der letzte Lauf wurde vor dem Ende beendet, sein Stand liegt auf dem Branch. Setze darauf auf und bringe das Ticket zu Ende.";
    if (gap) {
      const attempts = await roundsSinceQa(env, run);
      if (attempts >= MAX_IMPLEMENT_ATTEMPTS) {
        await waitForOwner(env, run, `${ROUNDS_SPENT} Die Umsetzung ist nach ${attempts} Runden nicht prüfbar fertig: ${gap} ${handoffOf(output, 400)}`, true);
        return;
      }
      // The next round runs a tier higher (PL2): the cheaper model had its try (nodes/port.ts, coderTier).
      await env.DB.prepare("UPDATE tasks SET escalated = 1, escalated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND COALESCE(escalated, 0) = 0")
        .bind(run.tenant_id, run.task_id).run();
      next = finished;
      note = `Die Umsetzung ist noch nicht fertig: ${gap}`;
    }
    // A small job stays small (orchestration plan O2): a bigger pull request waits for Ugur instead of skipping review.
    const limit = flowDefinition(run.kind).maxFiles;
    if (!gap && limit && run.project_id) {
      const facts = await deliveryFacts(env.DB, run.tenant_id, run.project_id, run.task_id).catch(() => null);
      const reason = facts ? tooBig(facts.files, limit) : null;
      if (reason) {
        await waitForOwner(env, run, reason);
        return;
      }
    }
  }
  if (produced === "verdict" && code) {
    const review = await env.DB.prepare("/* tenant:parent */ SELECT verdict, summary, findings FROM task_reviews WHERE task_id = ? ORDER BY created_at DESC, id DESC LIMIT 1")
      .bind(run.task_id)
      .first<{ verdict: string | null; summary: string | null; findings: string | null }>();
    if (review?.verdict === "changes_requested") {
      if (run.rework >= MAX_REWORK) {
        await waitForOwner(env, run, `QA hat die Arbeit ${run.rework + 1}-mal zurückgegeben: ${review.summary ?? ""}`);
        return;
      }
      await workflowRuns(env.DB).addRework(run);
      next = code;
      // The failed claims of the ticket's contract are the order of the round, by key (hardening plan H5c).
      note = reworkOrder(await claimsOf(env.DB, run.tenant_id, run.task_id), review).slice(0, 4_000);
    } else if (review?.verdict !== "pass") {
      await waitForOwner(env, run, `QA braucht deine Einschätzung: ${review?.summary ?? "kein Ergebnis"}`);
      return;
    }
  }
  // After the last step of its flow a run waits for Ugur: he accepts the work or approves the plan. At autonomy
  // "max" a passed QA with a green run of the head commit finishes the ticket without him (complete.ts).
  if (!next) {
    const flow = flowDefinition(run.kind);
    if (flow.finish === "report") {
      const note = await finishReport(env, run, output);
      await workflowRuns(env.DB).setStatus(run, "done", note);
      await changed(env, run, "done", finished, note);
      return;
    }
    if (flow.finish === "autonomy" && (await finishWithoutOwner(env, run)) !== "waiting") return;
    // A review with nothing to change lets the plan go on by itself (ADR 0059, Z4); any change waits for Ugur.
    if (flow.finish === "empty-patch" && (await settleEmptyReview(env, run))) return;
    await workflowRuns(env.DB).setStatus(run, "awaiting_acceptance");
    await changed(env, run, "awaiting_acceptance", finished);
    if (flow.on === "ticket") await continueSprintOf(env, run.tenant_id, run.task_id);
    return;
  }
  try {
    if (next === code) note = await withBranch(env, run, note);
    if (await startOrWait(env, caller, run, next, note, (await attemptsOf(env, run, next)) + 1)) await changed(env, run, "running", next);
  } catch (error) {
    await waitForOwner(env, run, `${stepLabel(run.kind, next)} konnte nicht starten: ${error instanceof Error ? error.message : String(error)}`, true);
  }
}

/** A running step that reported nothing for this long counts as stuck (a node job may run 25 minutes in silence). */
export const STEP_SILENCE_SECONDS = 40 * 60;
/** Marks a step that ended without a result (silence or a lost machine); counted to allow one retry only. */
const TIMEOUT_PREFIX = "Ohne Ergebnis:";

/**
 * Closes steps that stopped reporting: the agent's run died, or a node lost its connection in the middle of a job.
 * The first time a step gets a second try, so a ticket goes on without Ugur; QA and a repeated timeout wait for him.
 * Called by the host's clock (cron on Cloudflare, the sweep on a Node host). Returns how many steps it closed.
 */
export async function reapStaleSteps(env: Env, silenceSeconds = STEP_SILENCE_SECONDS): Promise<number> {
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ SELECT s.id, s.tenant_id, s.run_id, s.step, s.thread_id FROM workflow_steps s
       JOIN workflow_runs r ON r.id = s.run_id AND r.tenant_id = s.tenant_id
      WHERE s.status = 'running' AND r.status = 'running' AND s.started_at < unixepoch() - ?
        AND COALESCE((SELECT e.ts FROM events e WHERE e.tenant_id = s.tenant_id AND e.thread_id = s.thread_id ORDER BY e.id DESC LIMIT 1), 0) <= (unixepoch() - ?) * 1000
      ORDER BY s.started_at LIMIT 20`,
  ).bind(silenceSeconds, silenceSeconds).all<{ id: string; tenant_id: string; run_id: string; step: string; thread_id: string }>();
  let reaped = 0;
  const minutes = Math.round(silenceSeconds / 60);
  for (const row of results) {
    if (await closeAndRetry(env, row, `${minutes} Minuten ohne Meldung.`, "workflow_step_timeout", { minutes })) reaped += 1;
  }
  return reaped;
}

interface OpenStep {
  id: string;
  tenant_id: string;
  run_id: string;
  step: string;
  thread_id: string;
}

/**
 * A running step ended without a result: it went silent, or its machine is gone. The step is closed, its agent
 * stopped, and the first time the same step runs again, so the ticket goes on without Ugur; QA and a second loss wait
 * for him. False when the step was already closed by something else.
 */
async function closeAndRetry(env: Env, row: OpenStep, cause: string, event: "workflow_step_timeout" | "workflow_step_lost", data: Record<string, unknown> = {}): Promise<boolean> {
  const closed = await env.DB.prepare("UPDATE workflow_steps SET status = 'failed', summary = ?, finished_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = 'running'")
    .bind(`${TIMEOUT_PREFIX} ${cause}`, row.tenant_id, row.id).run();
  if (!closed.meta.changes) return false;
  await env.AGENTS.get(threadObjectName(row.tenant_id, row.thread_id)).stop().catch(() => undefined);
  const run = await workflowRuns(env.DB).get(row.tenant_id, row.run_id);
  if (!run || run.status !== "running") return true;
  const label = stepLabel(run.kind, row.step);
  const note = `${label} wurde ohne Ergebnis beendet: ${cause}`;
  await emit(env, { tenantId: row.tenant_id, threadId: row.thread_id, taskId: run.task_id, projectId: run.project_id ?? undefined, type: event, data: { workflowRunId: run.id, step: row.step, ...data } });
  if (producedBy(run.kind, row.step) === "verdict") {
    await env.DB.prepare("/* tenant:parent */ UPDATE task_reviews SET status = 'failed', error = ?, completed_at = unixepoch() WHERE thread_id = ? AND status = 'running'").bind(note, row.thread_id).run();
    await waitForOwner(env, run, note, true);
    return true;
  }
  const { results: failed } = await env.DB.prepare("SELECT summary FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = ? AND status = 'failed'")
    .bind(row.tenant_id, run.id, row.step).all<{ summary: string | null }>();
  if (failed.filter((step) => step.summary?.startsWith(TIMEOUT_PREFIX)).length > 1) {
    await waitForOwner(env, run, `${note} Das war das zweite Mal.`, true);
    return true;
  }
  try {
    const hint = `${note} Dies ist ein neuer Durchgang.`;
    const again = await startOrWait(env, workflowCaller(row.tenant_id), run, row.step, row.step === codeStep(run.kind) ? await withBranch(env, run, hint) : hint, (await attemptsOf(env, run, row.step)) + 1);
    if (again) await changed(env, run, "running", row.step, "neuer Durchgang");
  } catch (error) {
    await waitForOwner(env, run, `${note} Der neue Durchgang konnte nicht starten: ${error instanceof Error ? error.message : String(error)}`, true);
  }
  return true;
}

/**
 * The machine that worked on a step is gone or no longer knows the job (nodes/implement.ts). Unlike the time limit
 * this is known at once, so the ticket goes on within seconds instead of after the silence limit.
 */
export async function stepLost(env: Env, input: { tenantId: string; threadId: string; cause: string }): Promise<boolean> {
  const row = await env.DB.prepare("SELECT id, tenant_id, run_id, step, thread_id FROM workflow_steps WHERE tenant_id = ? AND thread_id = ? AND status = 'running'")
    .bind(input.tenantId, input.threadId).first<OpenStep>();
  return row ? closeAndRetry(env, row, input.cause, "workflow_step_lost") : false;
}

/** Ugur lets the waiting step run again: after a failure, his answers to questions, or a review without verdict. */
export async function retryWorkflow(env: Env, caller: Caller, taskId: string, note = ""): Promise<void> {
  const run = await openRun(env, caller.tenantId, taskId);
  if (!run || run.status !== "waiting_owner") throw new WorkflowError("Kein Ablauf wartet hier auf dich.");
  // After a verdict the next round is the code's; every other step runs again itself.
  const afterVerdict = producedBy(run.kind, run.step) === "verdict";
  const code = codeStep(run.kind);
  const step = afterVerdict && code ? code : run.step;
  if (onTicket(run.kind)) {
    await transitionTask(env, { tenantId: caller.tenantId, taskId, from: ["blocked", "review", "qa"], to: "in_progress", source: "workflow", actor: caller.actor, reason: "weitere Runde" });
  }
  const waited = await workflowRuns(env.DB).note(run);
  const reason = note || (waited ? `Ugur startet eine weitere Runde. Grund, warum der Ablauf wartete: ${waited}` : afterVerdict ? "Ugur hat nach der QA eine weitere Runde gestartet." : "");
  const started = await startOrWait(env, caller, run, step, step === code ? await withBranch(env, run, reason) : reason, (await attemptsOf(env, run, step)) + 1);
  if (started) await changed(env, run, "running", step);
}

/**
 * Stops the workflow; the running step's agent stops too, its open proposals are withdrawn. A ticket goes back to the
 * backlog with it: left in QA or in progress it looked busy for good, and the situation and the autopilot started
 * nothing else in its project (found on dev, 06.12.2026). From the backlog nothing starts it again by itself.
 */
export async function cancelWorkflow(env: Env, caller: Caller, taskId: string, options: { keepTicket?: boolean } = {}): Promise<void> {
  const run = await openRun(env, caller.tenantId, taskId);
  if (!run) throw new WorkflowError("Hier läuft kein Ablauf.", 404);
  const { results } = await env.DB.prepare("SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND status IN ('running', 'waiting_approval')")
    .bind(caller.tenantId, run.id)
    .all<{ thread_id: string }>();
  await env.DB.batch([
    // keepTicket: the caller moves the ticket itself, with its own reason (the autopilot's lay_aside).
    ...(onTicket(run.kind) && !options.keepTicket
      ? transitionStatements(env, {
          tenantId: caller.tenantId, taskId, from: ["in_progress", "review", "qa", "blocked"], to: "backlog", source: "workflow", actor: caller.actor, reason: "Ablauf abgebrochen",
        })
      : []),
    workflowRuns(env.DB).setStatusStatement(run, "cancelled", `Abgebrochen von ${caller.actor}`),
    env.DB.prepare("UPDATE workflow_steps SET status = 'cancelled', finished_at = unixepoch() WHERE tenant_id = ? AND run_id = ? AND status IN ('running', 'waiting_approval')").bind(caller.tenantId, run.id),
    env.DB.prepare("DELETE FROM workflow_waits WHERE tenant_id = ? AND run_id = ?").bind(caller.tenantId, run.id),
    env.DB.prepare(
      "UPDATE approvals SET status = 'rejected', decided_at = unixepoch() WHERE tenant_id = ? AND status = 'pending' AND thread_id IN (SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ?)",
    ).bind(caller.tenantId, caller.tenantId, run.id),
  ]);
  for (const row of results) await env.AGENTS.get(threadObjectName(caller.tenantId, row.thread_id)).stop().catch(() => undefined);
  await changed(env, run, "cancelled", run.step);
}

/** How the note of a ticket begins that passed QA and was not merged by the platform; the reason follows (structure plan, S1). */
export const WAITS_FOR_MERGE = "Wartet auf deinen Merge";

/**
 * Tries to merge and close a ticket whose QA passed (complete.ts). True when it is done; otherwise the reason stays as
 * the run's note, so Ugur sees why it waits for him.
 */
async function finishWithoutOwner(env: Env, run: WorkflowRunRow, owner: { actor: string; name: string } | null = null): Promise<"merged" | "reworking" | "waiting"> {
  // A ticket of the regression collection is measured, not delivered: it is never merged, at any autonomy.
  if (await isRegressionTask(env, run.tenant_id, run.task_id)) {
    await workflowRuns(env.DB).setNote(run, "Aufgabe der Regressionssammlung: geprüft, wird nie gemergt.", false);
    return "waiting";
  }
  let completion: Completion;
  try {
    completion = await completeWithoutOwner(env, run, await pullRequestBranch(env, run), owner);
  } catch (error) {
    completion = { merged: false, reason: error instanceof Error ? error.message : String(error) };
  }
  if (!completion.merged) {
    if (completion.conflict && run.rework < MAX_REWORK && (await reworkAfterConflict(env, run, completion.conflict))) return "reworking";
    const prefix = completion.hold === "dev" ? WAITS_FOR_DEV : owner ? "Nicht gemergt" : WAITS_FOR_MERGE;
    await workflowRuns(env.DB).setNote(run, `${prefix}: ${completion.reason}`, false);
    return "waiting";
  }
  await workflowRuns(env.DB).setStatus(run, "done", owner ? `Von ${owner.name} abgenommen und als #${completion.number} gemergt.` : `Von der QA abgenommen und als #${completion.number} gemergt.`);
  await changed(env, run, "done", run.step, `PR #${completion.number} gemergt`);
  await continueSprintOf(env, run.tenant_id, run.task_id);
  return "merged";
}

/** The name of the branch a ticket starts over on: the old name with the round appended. */
export function freshBranch(branch: string, round: number): string {
  return `${branch.replace(/-r\d+$/, "").slice(0, 70)}-r${round}`;
}

/**
 * A pull request that passed QA but conflicts with its target (the target moved on since the branch was made). The
 * ticket goes back to implementation on a fresh branch from the current target, and the old pull request is closed.
 * This counts as a rework round, so it ends with Ugur after MAX_REWORK. True when the new round started.
 */
async function reworkAfterConflict(env: Env, run: WorkflowRunRow, conflict: MergeConflict): Promise<boolean> {
  const code = codeStep(run.kind);
  if (!code) return false;
  const branch = freshBranch(conflict.branch, run.rework + 2);
  const note = [
    `Der Pull Request #${conflict.number} hat die QA bestanden, ließ sich aber nicht mergen: Sein Branch ${conflict.branch} steht im Konflikt mit ${conflict.base}, das sich seither geändert hat. Er wurde geschlossen.`,
    `Setze das Ticket auf dem neuen Branch ${branch} um. Er geht vom aktuellen Stand von ${conflict.base} aus: Lies zuerst, was dort schon erledigt ist, und ändere nur, was diesem Ticket noch fehlt. Übernimm nichts ungeprüft vom alten Branch.`,
    `Prüfe mit code_verify und öffne einen neuen Pull Request von ${branch}.`,
  ].join("\n");
  try {
    await env.DB.batch([
      workflowRuns(env.DB).addReworkStatement(run),
      ...transitionStatements(env, { tenantId: run.tenant_id, taskId: run.task_id, from: ["qa", "review"], to: "in_progress", source: "workflow", reason: "Merge-Konflikt", evidence: `pr:${conflict.number}` }),
    ]);
    await startOrWait(env, workflowCaller(run.tenant_id), run, code, note, (await attemptsOf(env, run, code)) + 1, { branch });
  } catch (error) {
    console.error("rework after a merge conflict did not start", error instanceof Error ? error.message : error);
    return false;
  }
  await closeSupersededPull(env, run.tenant_id, conflict, `Geschlossen von der Plattform: Konflikt mit ${conflict.base}. Das Ticket wird auf ${branch} vom aktuellen Stand neu umgesetzt.`);
  await emit(env, { tenantId: run.tenant_id, taskId: run.task_id, projectId: run.project_id ?? undefined, type: "workflow_updated", data: { workflowRunId: run.id, kind: run.kind, status: "running", step: code, note: `Merge-Konflikt in #${conflict.number}: neuer Durchgang auf ${branch}` } });
  return true;
}

/** A ticket already waiting for acceptance gets the same chance, e.g. after the autonomy was raised. */
export async function completeDelivery(env: Env, caller: Caller, taskId: string): Promise<{ merged: boolean; note: string | null }> {
  const run = await openRun(env, caller.tenantId, taskId);
  if (!run || !onTicket(run.kind) || run.status !== "awaiting_acceptance") throw new WorkflowError("Dieses Ticket wartet nicht auf eine Abnahme.");
  // Ugur accepts: his click replaces the autonomy that would let the team merge alone (complete.ts).
  const merged = (await finishWithoutOwner(env, run, { actor: caller.actor, name: callerName(caller) })) === "merged";
  return { merged, note: await workflowRuns(env.DB).note(run) };
}

/** How many waiting tickets one change of the mode merges: each is a handful of GitHub calls within one request. */
const MERGES_PER_CHANGE = 3;

/**
 * The project was switched to "Selbstständig" (policy/mode.ts): tickets that passed QA and wait for the merge are merged
 * now, oldest first, under every check of complete.ts. A ticket that may not be merged keeps waiting, with the reason
 * as its note. `waiting` counts what is left for Ugur, the tickets beyond the limit included.
 */
export async function completeWaiting(env: Env, tenantId: string, projectId: string): Promise<{ merged: number; waiting: number }> {
  const { results } = await env.DB.prepare(
    `SELECT task_id FROM workflow_runs WHERE tenant_id = ? AND project_id = ? AND kind IN ${TICKET_FLOWS_SQL} AND status = 'awaiting_acceptance' ORDER BY updated_at, id LIMIT 20`,
  ).bind(tenantId, projectId).all<{ task_id: string }>();
  let merged = 0;
  for (const row of results.slice(0, MERGES_PER_CHANGE)) {
    const run = await openRun(env, tenantId, row.task_id);
    if (run?.status === "awaiting_acceptance" && flowDefinition(run.kind).finish === "autonomy" && (await finishWithoutOwner(env, run)) === "merged") merged += 1;
  }
  return { merged, waiting: results.length - merged };
}

/**
 * Dev runs again (work/dev-health.ts): the tickets that passed QA and were held for it get their merge now, oldest
 * first and under every check of complete.ts. What the platform may not merge itself goes back to waiting for Ugur,
 * with that reason; the tickets beyond the limit are told that dev runs again, so they are offered for the merge.
 */
export async function continueAfterDev(env: Env, tenantId: string, projectId: string): Promise<{ merged: number; waiting: number }> {
  const { results } = await env.DB.prepare(
    `SELECT task_id FROM workflow_runs WHERE tenant_id = ? AND project_id = ? AND kind IN ${TICKET_FLOWS_SQL} AND status = 'awaiting_acceptance' AND note LIKE ? ORDER BY updated_at, id LIMIT 20`,
  ).bind(tenantId, projectId, `${WAITS_FOR_DEV}%`).all<{ task_id: string }>();
  let merged = 0;
  for (const [index, row] of results.entries()) {
    const run = await openRun(env, tenantId, row.task_id);
    if (run?.status !== "awaiting_acceptance") continue;
    if (index < MERGES_PER_CHANGE && flowDefinition(run.kind).finish === "autonomy") {
      if ((await finishWithoutOwner(env, run)) === "merged") merged += 1;
    } else {
      await workflowRuns(env.DB).setNote(run, `${WAITS_FOR_MERGE}: Dev läuft wieder.`, false);
    }
  }
  if (results.length) requestWake(tenantId, projectId);
  return { merged, waiting: results.length - merged };
}

/** Ugur accepted the task on the board: the workflow is done, and its sprint moves on. */
export async function deliveryAccepted(env: Env, tenantId: string, taskId: string): Promise<void> {
  const run = await openRun(env, tenantId, taskId);
  if (run) {
    await workflowRuns(env.DB).setStatus(run, "done", null);
    await changed(env, run, "done", run.step);
  }
  await continueSprintOf(env, tenantId, taskId);
}

/**
 * Ugur approves the planning: the first proposed sprint becomes active, its tickets ready, and the team starts on the
 * tickets whose dependencies are met. The approval covers the whole plan: its later sprints start by themselves, each
 * when the one before is finished (finishSprint). While another sprint of the project still runs, this one waits its turn.
 */
export async function approvePlanning(env: Env, caller: Caller, initiativeId: string): Promise<{ sprintId: string | null; started: string | null; issues: { synced: number; failed: number } }> {
  const run = await openRun(env, caller.tenantId, initiativeId);
  if (!run || run.kind !== "planning" || run.status !== "awaiting_acceptance") throw new WorkflowError("Die Planung ist noch nicht zur Freigabe bereit.");
  if (waitsAtGate(run)) throw new WorkflowError(`Erst den ${stepLabel(run.kind, run.step)} freigeben; danach wird geplant.`);
  const sprint = await env.DB.prepare(
    `SELECT s.id FROM sprints s WHERE s.tenant_id = ? AND s.status = 'planned' AND EXISTS (
       SELECT 1 FROM tasks t WHERE t.tenant_id = s.tenant_id AND t.sprint_id = s.id AND (t.parent_id = ? OR t.parent_id IN (SELECT id FROM tasks WHERE tenant_id = s.tenant_id AND parent_id = ?)))
     ORDER BY s.created_at LIMIT 1`,
  )
    .bind(caller.tenantId, initiativeId, initiativeId)
    .first<{ id: string }>();
  await workflowRuns(env.DB).setStatus(run, "done", `Freigegeben von ${caller.actor}`);
  await changed(env, run, "done", run.step, "Planung freigegeben");
  const issues = await publishBacklog(env, caller, initiativeId);
  const started = sprint ? await startSprint(env, caller.tenantId, sprint.id) : null;
  return { sprintId: sprint?.id ?? null, started, issues };
}

const GATE_REVISION = "Ugur hat deinen Entwurf gelesen und verlangt Änderungen (siehe Änderungswünsche, die mit „Zum Entwurf“ beginnen; bei Widerspruch gilt der letzte). Dein voriger Entwurf steht oben als Artefakt. Zeichne ihn vollständig neu: Übernimm, was er nicht beanstandet hat, und ändere, was er verlangt. Beginne mit dem, was sich geändert hat.";

/**
 * Ugur approves the result of a gated step (orchestration plan O4: the design). The platform commits it as
 * docs/design/ in a pull request, and the flow goes on to the plan, which is told where the design lies. When GitHub
 * refuses, the run waits at the gate again and Ugur may approve once more.
 */
export async function approveGate(env: Env, caller: Caller, initiativeId: string): Promise<{ path: string; pullRequest: string | null }> {
  const run = await openRun(env, caller.tenantId, initiativeId);
  if (!run || !waitsAtGate(run)) throw new WorkflowError("Kein Entwurf wartet auf deine Freigabe.");
  if (!(await workflowRuns(env.DB).claim(run, "awaiting_acceptance", "running"))) throw new WorkflowError("Der Entwurf wurde gerade geändert. Bitte neu laden.");
  let published: { path: string; pullRequest: string | null };
  try {
    published = await publishDesign(env, caller, run, run.step);
  } catch (error) {
    await workflowRuns(env.DB).setStatus(run, "awaiting_acceptance", `${stepLabel(run.kind, run.step)} wartet auf deine Freigabe`);
    if (error instanceof DesignRefused) throw new WorkflowError(error.message, 409);
    throw new WorkflowError(`GitHub hat den Entwurf nicht angenommen: ${error instanceof Error ? error.message : String(error)}. Er bleibt; versuche die Freigabe erneut.`, 502);
  }
  await changed(env, run, "running", run.step, `${stepLabel(run.kind, run.step)} freigegeben`);
  const where = published.pullRequest ? `${published.path} (Pull Request ${published.pullRequest}, noch nicht gemergt)` : `${published.path} (das Projekt hat kein Repository: nur hier als Artefakt)`;
  await advance(env, run, run.step, "", `Ugur hat den Entwurf freigegeben. Er liegt in ${where}. Plane gegen ihn und nenne die Datei in den Tickets, die Oberfläche bauen.`);
  return published;
}

/**
 * Ugur read the plan and wants it changed (ADR 0054, Nachtrag 1): his words are kept beside the artifacts, and the
 * planning step runs again with them. That pass starts from an empty draft (steps.ts), so nothing exists twice. He
 * may do this as often as he likes; the plan is approved only by approvePlanning.
 */
export async function revisePlanning(env: Env, caller: Caller, initiativeId: string, changes: string): Promise<{ threadId: string; round: number }> {
  const run = await openRun(env, caller.tenantId, initiativeId);
  if (!run || !writesArtifacts(run.kind) || run.status !== "awaiting_acceptance") throw new WorkflowError("Die Planung wartet gerade nicht auf deine Freigabe.");
  const text = changes.trim();
  if (text.length < CHANGE_REQUEST_LENGTH.min || text.length > CHANGE_REQUEST_LENGTH.max) {
    throw new WorkflowError(`Beschreibe, was sich am ${flowDefinition(run.kind).draft ?? "Plan"} ändern soll (${CHANGE_REQUEST_LENGTH.min} bis ${CHANGE_REQUEST_LENGTH.max.toLocaleString("de-DE")} Zeichen).`, 400);
  }
  const gated = waitsAtGate(run);
  // Claimed first: of two requests at once only one starts a new pass.
  if (!(await workflowRuns(env.DB).claim(run, "awaiting_acceptance", "running"))) throw new WorkflowError("Die Planung wurde gerade geändert. Bitte neu laden.");
  await env.DB.prepare(
    `INSERT INTO planning_artifacts (tenant_id, initiative_id, kind, version, content, agent_id, thread_id)
     VALUES (?, ?, ?, COALESCE((SELECT MAX(version) FROM planning_artifacts WHERE tenant_id = ? AND initiative_id = ? AND kind = ?), 0) + 1, ?, NULL, NULL)`,
  ).bind(caller.tenantId, initiativeId, CHANGE_REQUEST, caller.tenantId, initiativeId, CHANGE_REQUEST, gated ? `Zum ${stepLabel(run.kind, run.step)}: ${text}` : text).run();
  const round = await env.DB.prepare("SELECT MAX(version) AS n FROM planning_artifacts WHERE tenant_id = ? AND initiative_id = ? AND kind = ?").bind(caller.tenantId, initiativeId, CHANGE_REQUEST).first<{ n: number }>();
  // At a gate the gated step draws anew (its instruction says how); otherwise the step that redrafts the plan.
  const step = gated ? run.step : (flowOf(run.kind).find((entry) => entry.redrafts)?.id ?? run.step);
  try {
    const threadId = await startStep(env, caller, run, step, gated ? GATE_REVISION : (flowDefinition(run.kind).revision ?? ""), (await attemptsOf(env, run, step)) + 1);
    await changed(env, run, "running", step, "Änderungen verlangt");
    return { threadId, round: Number(round?.n ?? 1) };
  } catch (error) {
    // His request is kept; "Erneut versuchen" starts the pass again with it.
    await waitForOwner(env, run, `${stepLabel(run.kind, step)} konnte mit deinen Änderungen nicht starten: ${error instanceof Error ? error.message : String(error)}`);
    throw new WorkflowError("Die Überarbeitung konnte nicht starten. Dein Änderungswunsch ist gespeichert.", 502);
  }
}

/**
 * A sprint begins: it becomes active, its backlog tickets ready, and the team takes what it can. One sprint per project
 * at a time: while another one runs there, this one stays planned and follows it (finishSprint). Returns the first
 * ticket that started, null when none did.
 */
export async function startSprint(env: Env, tenantId: string, sprintId: string): Promise<string | null> {
  const sprint = await env.DB.prepare("SELECT project_id, status FROM sprints WHERE tenant_id = ? AND id = ?").bind(tenantId, sprintId).first<{ project_id: string; status: string }>();
  if (!sprint || sprint.status === "done") return null;
  if (sprint.status === "planned") {
    const other = await env.DB.prepare("SELECT 1 FROM sprints WHERE tenant_id = ? AND project_id = ? AND status = 'active' AND id != ?").bind(tenantId, sprint.project_id, sprintId).first();
    if (other) return null;
    await env.DB.prepare("UPDATE sprints SET status = 'active', starts_at = COALESCE(starts_at, unixepoch()), updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = 'planned'").bind(tenantId, sprintId).run();
    await emit(env, { tenantId, projectId: sprint.project_id, type: "sprint_updated", data: { sprintId, status: "active", by: "workflow" } });
  }
  await transitionTask(env, {
    tenantId, where: { sql: "sprint_id = ? AND kind IN ('story', 'task')", binds: [sprintId] }, from: ["backlog"], to: "ready", source: "workflow", reason: "Sprint gestartet",
  });
  return continueSprint(env, tenantId, sprintId);
}

/**
 * Every ticket of an active sprint is done: the sprint is finished, and the next sprint of an approved plan in the same
 * project begins. A sprint the owner drew up by hand is not started for him. False while work is left.
 */
async function finishSprint(env: Env, tenantId: string, sprintId: string): Promise<boolean> {
  const left = await env.DB.prepare(
    "SELECT SUM(CASE WHEN status = 'done' THEN 0 ELSE 1 END) AS open, COUNT(*) AS total FROM tasks WHERE tenant_id = ? AND sprint_id = ? AND kind IN ('story', 'task')",
  ).bind(tenantId, sprintId).first<{ open: number | null; total: number }>();
  if (!left?.total || left.open) return false;
  const closed = await env.DB.prepare("UPDATE sprints SET status = 'done', updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, sprintId).run();
  if (!closed.meta.changes) return false;
  const sprint = await env.DB.prepare("SELECT project_id FROM sprints WHERE tenant_id = ? AND id = ?").bind(tenantId, sprintId).first<{ project_id: string }>();
  if (!sprint) return true;
  // The sprint's report from the platform's own records (ADR 0058, B4); the next plan reads it for its capacity.
  const report = await writeSprintReport(env, tenantId, sprintId).catch((error: unknown) => (console.error("sprint report not written", error instanceof Error ? error.message : error), null));
  await emit(env, { tenantId, projectId: sprint.project_id, type: "sprint_updated", data: { sprintId, status: "done", by: "workflow", report } });
  // A sprint of an approved plan ends in a review (ADR 0059, Z4); the next sprint starts after it.
  const initiative = await initiativeOfSprint(env, tenantId, sprintId);
  if (initiative && (await startReview(env, tenantId, initiative))) return true;
  await continuePlan(env, tenantId, sprint.project_id);
  return true;
}

/** The approved initiative a sprint belongs to; null for a sprint the owner drew up by hand. */
async function initiativeOfSprint(env: Env, tenantId: string, sprintId: string): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT r.task_id FROM tasks t
       JOIN tasks p ON p.tenant_id = t.tenant_id AND p.id = t.parent_id
       JOIN workflow_runs r ON r.tenant_id = t.tenant_id AND r.kind = 'planning' AND r.status = 'done' AND r.task_id IN (p.id, p.parent_id)
      WHERE t.tenant_id = ? AND t.sprint_id = ? LIMIT 1`,
  ).bind(tenantId, sprintId).first<{ task_id: string }>();
  return row?.task_id ?? null;
}

/**
 * Starts the review of an initiative after its sprint. True when a review is there, also one that could not start and
 * waits for Ugur with the reason; false when another run of the initiative is open, and then the plan goes on as before.
 */
export async function startReview(env: Env, tenantId: string, initiativeId: string): Promise<boolean> {
  const task = await loadTask(env, tenantId, initiativeId);
  if (!task || (await openRun(env, tenantId, initiativeId))) return false;
  try {
    await begin(env, workflowCaller(tenantId), "review", task);
  } catch (error) {
    console.error("review not started", error instanceof Error ? error.message : error);
  }
  return Boolean(await openRun(env, tenantId, initiativeId));
}

/**
 * A ticket was laid aside by the autopilot (work/autopilot-moves.ts, settle): the planner reviews its initiative now
 * and answers with a patch, instead of only after the sprint (U10, the backlog was a dead end). A sprint that lost its
 * last ticket this way is closed first: it would stay active for ever and hold every sprint behind it. True when a
 * review started; false when the ticket belongs to no approved plan or a flow of its initiative is open, and then the
 * review after the sprint reads the same note.
 */
export async function replanAside(env: Env, tenantId: string, input: { taskId: string; sprintId: string | null }): Promise<boolean> {
  let emptied: string | null = null;
  if (input.sprintId) {
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE tenant_id = ? AND sprint_id = ? AND kind IN ('story', 'task')").bind(tenantId, input.sprintId).first<{ n: number }>();
    if (!Number(left?.n ?? 0)) {
      const closed = await env.DB.prepare("UPDATE sprints SET status = 'done', updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, input.sprintId).run();
      const sprint = closed.meta.changes ? await env.DB.prepare("SELECT project_id FROM sprints WHERE tenant_id = ? AND id = ?").bind(tenantId, input.sprintId).first<{ project_id: string }>() : null;
      if (sprint) {
        emptied = sprint.project_id;
        await emit(env, { tenantId, projectId: sprint.project_id, type: "sprint_updated", data: { sprintId: input.sprintId, status: "done", by: "autopilot" } });
      }
    }
  }
  const initiative = await env.DB.prepare(
    `SELECT r.task_id FROM tasks t
       JOIN tasks p ON p.tenant_id = t.tenant_id AND p.id = t.parent_id
       JOIN workflow_runs r ON r.tenant_id = t.tenant_id AND r.kind = 'planning' AND r.status = 'done' AND r.task_id IN (p.id, p.parent_id)
      WHERE t.tenant_id = ? AND t.id = ? LIMIT 1`,
  ).bind(tenantId, input.taskId).first<{ task_id: string }>();
  if (initiative && (await startReview(env, tenantId, initiative.task_id))) return true;
  if (emptied) await continuePlan(env, tenantId, emptied);
  return false;
}

/** The next sprint of an approved plan in the project begins; a sprint the owner drew up by hand is not started for him. */
export async function continuePlan(env: Env, tenantId: string, projectId: string): Promise<string | null> {
  const next = await env.DB.prepare(
    `SELECT s.id FROM sprints s
      WHERE s.tenant_id = ? AND s.project_id = ? AND s.status = 'planned'
        AND EXISTS (SELECT 1 FROM tasks t
                      JOIN tasks p ON p.tenant_id = t.tenant_id AND p.id = t.parent_id
                      JOIN workflow_runs r ON r.tenant_id = t.tenant_id AND r.kind = 'planning' AND r.status = 'done' AND r.task_id IN (p.id, p.parent_id)
                     WHERE t.tenant_id = s.tenant_id AND t.sprint_id = s.id)
      ORDER BY s.created_at, s.id LIMIT 1`,
  ).bind(tenantId, projectId).first<{ id: string }>();
  return next ? startSprint(env, tenantId, next.id) : null;
}

/** The patch of the review's newest answer, or why there is none to apply. */
async function reviewPatch(env: Env, tenantId: string, initiativeId: string) {
  const artifact = await env.DB.prepare("SELECT content FROM planning_artifacts WHERE tenant_id = ? AND initiative_id = ? AND kind = ? ORDER BY version DESC LIMIT 1")
    .bind(tenantId, initiativeId, REVIEW_STEP).first<{ content: string }>();
  return patchIn(artifact?.content ?? "");
}

/** Ends a review whose sound patch changes nothing: the next sprint starts without Ugur. False when there is a change. */
async function settleEmptyReview(env: Env, run: WorkflowRunRow): Promise<boolean> {
  const { patch } = await reviewPatch(env, run.tenant_id, run.task_id);
  if (!patch || patch.ops.length) return false;
  await endReview(env, run, "Rückblick ohne Änderung");
  return true;
}

async function endReview(env: Env, run: WorkflowRunRow, note: string): Promise<string | null> {
  await workflowRuns(env.DB).setStatus(run, "done", note);
  await changed(env, run, "done", run.step, note);
  if (!run.project_id) return null;
  // The review read the current PRODUCT.md: a change of it is taken into account from here (Z4).
  await env.DB.prepare("UPDATE projects SET goal_changed_at = NULL WHERE tenant_id = ? AND id = ?").bind(run.tenant_id, run.project_id).run();
  return continuePlan(env, run.tenant_id, run.project_id);
}

/**
 * Ugur approves the review's patch: it is checked again against the plan as it is now and applied, new tickets get
 * their issues, and the next sprint starts. A patch that no longer fits is refused; he sends it back or goes on without.
 */
export async function approveReview(env: Env, caller: Caller, initiativeId: string): Promise<{ applied: AppliedPatch; started: string | null }> {
  const run = await openRun(env, caller.tenantId, initiativeId);
  if (!run || run.kind !== "review" || run.status !== "awaiting_acceptance") throw new WorkflowError("Kein Rückblick wartet auf deine Freigabe.");
  const { patch, problems } = await reviewPatch(env, caller.tenantId, initiativeId);
  const misfit = patch ? patchProblems(patch, await planOf(env, caller.tenantId, initiativeId)) : problems;
  if (!patch || misfit.length) throw new WorkflowError(`Der Patch lässt sich nicht anwenden: ${misfit.slice(0, 4).join(" ")} Verlange Änderungen oder mach ohne Änderung weiter.`);
  if (!(await workflowRuns(env.DB).claim(run, "awaiting_acceptance", "running"))) throw new WorkflowError("Der Rückblick wurde gerade geändert. Bitte neu laden.");
  let applied: AppliedPatch;
  try {
    applied = await applyPatch(env, caller, { projectId: run.project_id ?? "", initiativeId, patch });
  } catch (error) {
    await workflowRuns(env.DB).setStatus(run, "awaiting_acceptance", null);
    throw new WorkflowError(error instanceof Error ? error.message : String(error), 409);
  }
  if (applied.added) await publishBacklog(env, caller, initiativeId);
  const started = await endReview(env, run, `Patch freigegeben von ${caller.actor}`);
  return { applied, started };
}

/** Ugur goes on without the patch, or past a review that could not finish: the next sprint starts as planned. */
export async function skipReview(env: Env, caller: Caller, initiativeId: string): Promise<{ started: string | null }> {
  const run = await openRun(env, caller.tenantId, initiativeId);
  if (!run || run.kind !== "review" || run.status === "running") throw new WorkflowError("Kein Rückblick wartet auf dich.");
  return { started: await endReview(env, run, `Ohne Änderung weiter (${caller.actor})`) };
}

/** At most this many issues per approval: every issue costs GitHub requests within one Worker request. */
const ISSUES_PER_APPROVAL = 20;

/**
 * The approved backlog appears in the repository as GitHub issues (durchstich-plan.md, D2): epics first, then their
 * stories and tasks, each with its acceptance criteria. Ugur's approval of the plan is the approval to publish it. A
 * failure is reported and never stops the sprint; the board can sync a ticket again later.
 */
export async function publishBacklog(env: Env, caller: Caller, initiativeId: string): Promise<{ synced: number; failed: number }> {
  const { results } = await env.DB.prepare(
    `SELECT t.id FROM tasks t
      WHERE t.tenant_id = ? AND t.github_issue_number IS NULL AND t.kind IN ('epic', 'story', 'task')
        AND (t.parent_id = ? OR t.parent_id IN (SELECT id FROM tasks WHERE tenant_id = ? AND parent_id = ?))
      ORDER BY CASE t.kind WHEN 'epic' THEN 0 ELSE 1 END, t.created_at, t.rowid LIMIT ?`,
  )
    .bind(caller.tenantId, initiativeId, caller.tenantId, initiativeId, ISSUES_PER_APPROVAL)
    .all<{ id: string }>();
  const publisher: Caller = { ...caller, scopes: [...new Set([...caller.scopes, "github:write"])] };
  let synced = 0;
  let failed = 0;
  for (const row of results) {
    try {
      await syncTaskIssue(env, publisher, row.id);
      synced += 1;
    } catch (error) {
      failed += 1;
      await emit(env, {
        tenantId: caller.tenantId,
        taskId: row.id,
        type: "github_issue_sync_failed",
        data: { message: error instanceof Error ? error.message.slice(0, 300) : String(error) },
      }).catch(() => undefined);
    }
  }
  return { synced, failed };
}

async function continueSprintOf(env: Env, tenantId: string, taskId: string): Promise<void> {
  const task = await env.DB.prepare("SELECT sprint_id FROM tasks WHERE tenant_id = ? AND id = ?").bind(tenantId, taskId).first<{ sprint_id: string | null }>();
  if (task?.sprint_id) await continueSprint(env, tenantId, task.sprint_id);
  // A ticket left the team: a sprint of another project that waited for a free place may go on.
  await continueSprints(env, tenantId);
  // And so may a round of the regression collection (loaded here, because that module starts deliveries itself).
  await (await import("../evaluation/regression.ts")).continueRounds(env, tenantId);
}

/**
 * Active sprints that have a ready ticket: each gets the chance to start what fits. A sprint stands still when the team
 * was full or a budget was used up; this lets it go on once there is room again.
 * Called when a ticket ends and by the host's clock. Without `tenantId` for every tenant. Returns how many sprints
 * started a ticket.
 */
export async function continueSprints(env: Env, tenantId?: string): Promise<number> {
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ SELECT s.id, s.tenant_id FROM sprints s
      WHERE s.status = 'active' AND (? = '' OR s.tenant_id = ?)
        AND EXISTS (SELECT 1 FROM tasks t WHERE t.tenant_id = s.tenant_id AND t.sprint_id = s.id AND t.status = 'ready' AND t.kind IN ('story', 'task'))
      -- Fair share across projects (ADR 0058, B5): the project with the fewest tickets at work goes first, so with three
      -- projects none waits behind another's whole sprint; then the older sprint.
      -- Among equals the owner's order of the projects decides (PL7, SD7): a ranked project before an unranked one.
      ORDER BY (SELECT COUNT(*) FROM workflow_runs w WHERE w.tenant_id = s.tenant_id AND w.project_id = s.project_id AND w.kind IN ${TICKET_FLOWS_SQL} AND w.status = 'running'),
               COALESCE((SELECT p.rank FROM projects p WHERE p.tenant_id = s.tenant_id AND p.id = s.project_id), 999),
               s.starts_at, s.created_at LIMIT 10`,
  ).bind(tenantId ?? "", tenantId ?? "").all<{ id: string; tenant_id: string }>();
  let started = 0;
  for (const sprint of results) if (await continueSprint(env, sprint.tenant_id, sprint.id)) started += 1;
  return started;
}

/** How many tickets one pass of a sprint tries to start; the limits of the owner decide how many really do. */
const SPRINT_STARTS = 6;

/**
 * The sprint cycle. Every ready ticket whose dependencies are done may start, as far as the
 * limits of the owner let it: how many tickets run at once in the project and in total (work/limits.ts). With one per
 * project, the default, a sprint runs one ticket after the other; with two, two seats work on the same sprint side by
 * side. A ticket that waits for Ugur holds only the tickets that depend on it, not the whole sprint (platform masterplan,
 * R1, 06.12.2026): before, one such ticket stopped every other one, and a project stood still for a day. What it waits
 * for is settled by Ugur or, with the autopilot on, after a grace period (work/autopilot-moves.ts, `settle`).
 * Returns the first ticket that started; when nothing is left to do, the sprint is finished and the next one begins.
 *
 * A dependency is met once its ticket is done, which means merged (owner, 01.12.2026, E13): a ticket that builds on
 * another starts from the target branch and needs that code there. Below "max" it therefore waits until Ugur has
 * accepted what it builds on; tickets without that dependency go on meanwhile.
 */
export async function continueSprint(env: Env, tenantId: string, sprintId: string): Promise<string | null> {
  const sprint = await env.DB.prepare("SELECT status FROM sprints WHERE tenant_id = ? AND id = ?").bind(tenantId, sprintId).first<{ status: string }>();
  if (sprint?.status !== "active") return null;
  const { results } = await env.DB.prepare(
    `SELECT t.id FROM tasks t
      WHERE t.tenant_id = ? AND t.sprint_id = ? AND t.status = 'ready' AND t.kind IN ('story', 'task')
        AND NOT EXISTS (SELECT 1 FROM task_dependencies d JOIN tasks b ON b.id = d.depends_on AND b.tenant_id = d.tenant_id
                         WHERE d.tenant_id = t.tenant_id AND d.task_id = t.id AND b.status != 'done')
      -- The ticket's rank (PL7): priority, then the earlier milestone, then what unblocks most, then the smaller one.
      ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
               COALESCE(t.milestone, 99),
               (SELECT COUNT(*) FROM task_dependencies x WHERE x.tenant_id = t.tenant_id AND x.depends_on = t.id) DESC,
               COALESCE(t.story_points, 3), t.created_at, t.rowid LIMIT ?`,
  ).bind(tenantId, sprintId, SPRINT_STARTS).all<{ id: string }>();
  let first: string | null = null;
  for (const next of results) {
    try {
      await startDelivery(env, workflowCaller(tenantId), next.id);
      first ??= next.id;
    } catch (error) {
      // A full team or a used-up budget is the normal reason to wait, and it holds for the tickets after this one too.
      if (error instanceof WorkflowError && error.status === 429) break;
      // This ticket overlaps one that runs; the next one of the sprint may not (ADR 0058, B5).
      if (error instanceof WorkflowError && error.status === 409 && /Bereiche/.test(error.message)) continue;
      console.error("sprint could not start a ticket", error instanceof Error ? error.message : error);
    }
  }
  if (!first && !results.length) await finishSprint(env, tenantId, sprintId);
  return first;
}

/** A finished step's rating by one scorer (scorers.ts); reason is null for a full score. */
export interface StepScoreView {
  scorer: string;
  score: number;
  reason: string | null;
}

export interface WorkflowView {
  id: string;
  taskId: string;
  kind: string;
  status: string;
  step: string;
  rework: number;
  note: string | null;
  updatedAt: number;
  /** `startedAt` in ms; `progress`: where the machine is that works on a running step, null in the cloud. */
  steps: { step: string; label: string; agentId: string; threadId: string; attempt: number; status: string; summary: string | null; startedAt: number; progress: MachineProgress | null; scores: StepScoreView[] }[];
}

/** Open workflows of a kind and those finished in the last two weeks, with their steps. */
export async function listWorkflows(env: Env, tenantId: string, kind: WorkflowKind | readonly WorkflowKind[]): Promise<WorkflowView[]> {
  const kinds = typeof kind === "string" ? [kind] : [...kind];
  const among = `(${kinds.map(() => "?").join(", ")})`;
  const [runs, steps, progress, scores] = await Promise.all([
    env.DB.prepare(
      `SELECT id, task_id, kind, status, step, rework, note, updated_at FROM workflow_runs
        WHERE tenant_id = ? AND kind IN ${among} AND (status IN ${OPEN} OR updated_at > unixepoch() - 14 * 86400) ORDER BY updated_at DESC LIMIT 100`,
    ).bind(tenantId, ...kinds).all<{ id: string; task_id: string; kind: string; status: string; step: string; rework: number; note: string | null; updated_at: number }>(),
    env.DB.prepare(
      `SELECT s.id, s.run_id, s.step, s.agent_id, s.thread_id, s.attempt, s.status, s.summary, s.started_at FROM workflow_steps s
         JOIN workflow_runs r ON r.id = s.run_id AND r.tenant_id = s.tenant_id
        WHERE s.tenant_id = ? AND r.kind IN ${among} AND (r.status IN ${OPEN} OR r.updated_at > unixepoch() - 14 * 86400) ORDER BY s.started_at, s.rowid`,
    ).bind(tenantId, ...kinds).all<{ id: string; run_id: string; step: string; agent_id: string; thread_id: string; attempt: number; status: string; summary: string | null; started_at: number }>(),
    // Machines only implement tickets; a planning step has no progress of theirs.
    kinds.some(onTicket) ? machineProgress(env, tenantId) : new Map<string, MachineProgress>(),
    env.DB.prepare(
      `SELECT sc.step_id, sc.scorer, sc.score, sc.reason FROM step_scores sc
         JOIN workflow_runs r ON r.id = sc.run_id AND r.tenant_id = sc.tenant_id
        WHERE sc.tenant_id = ? AND r.kind IN ${among} AND (r.status IN ${OPEN} OR r.updated_at > unixepoch() - 14 * 86400) ORDER BY sc.scorer`,
    ).bind(tenantId, ...kinds).all<{ step_id: string; scorer: string; score: number; reason: string | null }>(),
  ]);
  const scoresOf = (stepId: string) => scores.results.filter((row) => row.step_id === stepId).map((row) => ({ scorer: row.scorer, score: Number(row.score), reason: row.reason }));
  return runs.results.map((run) => ({
    id: run.id,
    taskId: run.task_id,
    kind: run.kind,
    status: run.status,
    step: run.step,
    rework: run.rework,
    note: run.note,
    updatedAt: run.updated_at,
    steps: steps.results
      .filter((step) => step.run_id === run.id)
      .map((step) => ({ step: step.step, label: stepLabel(run.kind, step.step), agentId: step.agent_id, threadId: step.thread_id, attempt: step.attempt, status: step.status, summary: step.summary, startedAt: step.started_at * 1000, progress: step.status === "running" ? (progress.get(step.thread_id) ?? null) : null, scores: scoresOf(step.id) })),
  }));
}

export type DeliveryView = WorkflowView;
/** Every flow on a ticket: the team's delivery and the quick job (O2). */
export const listDeliveries = (env: Env, tenantId: string) => listWorkflows(env, tenantId, TICKET_FLOWS);
export const retryDelivery = (env: Env, caller: Caller, taskId: string) => retryWorkflow(env, caller, taskId);
export const cancelDelivery = cancelWorkflow;

/** The SQL adapter of the workflow port. */
export const sqlWorkflow: WorkflowPort = {
  start: startDelivery,
  stepFinished,
  retry: retryDelivery,
  cancel: cancelWorkflow,
  accepted: deliveryAccepted,
  list: listDeliveries,
};

/**
 * The handoff of a finished step (ADR 0056, A5). After an implementation the platform's facts come first: pull
 * request, commit, verification and files, exactly as recorded. The agent's own handoff follows, shorter, for what
 * only it knows (decisions, open points). Other steps keep their handoff as written.
 */
function stepSummary(output: string, facts: DeliveryFacts | null): string {
  const text = facts ? factsText(facts) : "";
  return text ? `Nachweise der Plattform:\n${text}\n\n${handoffOf(output, 1_200)}` : handoffOf(output);
}
