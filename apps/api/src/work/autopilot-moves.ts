import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { approveGoal, reviseGoal, startGoal } from "../projects/goal.ts";
import { approveGate, approvePlanning, approveReview, atGate, retryWorkflow, skipReview, startDelivery, startSprint, WorkflowError } from "../workflow/engine.ts";
import type { AutopilotMoves, MoveResult } from "./autopilot.ts";
import { type AutopilotMove, autopilotAnswer, NEXT_INITIATIVE_BRIEF, NEXT_INITIATIVE_TITLE } from "./autopilot-plan.ts";
import { createInitiative } from "./initiatives.ts";
import { answerOptions } from "./questions.ts";

/**
 * The autopilot's moves through the engine's own functions (ADR 0067): what Ugur's click runs, the autopilot runs.
 * A move that turns out not to apply (the state changed between the situation and now) returns done: false, and the
 * tick tries the next one. Only a real failure throws; it counts towards the circuit breaker.
 */

/** A stuck step is tried again at most this often. */
const RETRY_AFTER_SECONDS = 6 * 3_600;

const notApplicable = (error: unknown): MoveResult | null => (error instanceof WorkflowError && (error.status === 409 || error.status === 429) ? { done: false, detail: error.message } : null);

async function accept(env: Env, caller: Caller, projectId: string, initiativeId: string): Promise<MoveResult> {
  const run = await env.DB.prepare("SELECT kind, status FROM workflow_runs WHERE tenant_id = ? AND task_id = ? ORDER BY created_at DESC, updated_at DESC LIMIT 1")
    .bind(caller.tenantId, initiativeId)
    .first<{ kind: string; status: string }>();
  if (!run) return { done: false, detail: "Kein Ablauf zu diesem Vorhaben." };

  if (run.status === "waiting_owner") {
    // Stuck on an error, not on a question (those are answered above): one more try, not more than every six hours.
    const recent = await env.DB.prepare("SELECT 1 FROM autopilot_log WHERE tenant_id = ? AND target_id = ? AND move = 'retry' AND created_at > unixepoch() - ?")
      .bind(caller.tenantId, initiativeId, RETRY_AFTER_SECONDS)
      .first();
    if (recent) return { done: false, detail: "Ein hängender Ablauf wurde schon erneut versucht; jetzt braucht er dich." };
    await retryWorkflow(env, caller, initiativeId, "Der Autopilot startet den Schritt erneut, nachdem er hängen geblieben war. Prüfe zuerst, woran es lag.");
    return { done: true, move: "retry", detail: "Hängenden Ablauf erneut gestartet." };
  }
  if (run.status !== "awaiting_acceptance") return { done: false, detail: "Der Ablauf wartet nicht mehr." };

  try {
    switch (run.kind) {
      case "onboarding":
        try {
          const goal = await approveGoal(env, caller, projectId);
          return { done: true, move: "approve_goal", detail: `Ziel freigegeben, Pull Request ${goal.pullRequest}.` };
        } catch (error) {
          // A draft without a usable PRODUCT.md goes back to the product owner instead of waiting for Ugur.
          if (!(error instanceof WorkflowError) || !error.message.includes("keine verwendbare")) throw error;
          await reviseGoal(env, caller, projectId, `Der Entwurf ist so nicht verwendbar: ${error.message} Schreibe PRODUCT.md vollständig mit allen Pflichtabschnitten und mindestens einem Meilenstein.`);
          return { done: true, move: "revise_goal", detail: "Ziel-Entwurf unvollständig: zur Überarbeitung zurück." };
        }
      case "planning":
        if (await atGate(env, caller.tenantId, initiativeId)) {
          const design = await approveGate(env, caller, initiativeId);
          return { done: true, move: "approve_design", detail: `Entwurf freigegeben (${design.path}).` };
        } else {
          const plan = await approvePlanning(env, caller, initiativeId);
          return { done: true, move: "approve_plan", detail: plan.sprintId ? "Plan freigegeben, erster Sprint gestartet." : "Plan freigegeben." };
        }
      case "review":
        try {
          const review = await approveReview(env, caller, initiativeId);
          return { done: true, move: "approve_review", detail: `Rückblick angenommen: ${review.applied.added} neu, ${review.applied.moved} verschoben, ${review.applied.dropped} gestrichen.` };
        } catch (error) {
          // A patch that does not fit the plan as it is now: go on with the plan as it is.
          if (!(error instanceof WorkflowError)) throw error;
          await skipReview(env, caller, initiativeId);
          return { done: true, move: "skip_review", detail: `Patch passte nicht (${error.message.slice(0, 200)}); ohne Änderung weiter.` };
        }
      default:
        return { done: false, detail: `${run.kind} nimmt Ugur ab.` };
    }
  } catch (error) {
    const skip = notApplicable(error);
    if (skip) return skip;
    throw error;
  }
}

async function answer(env: Env, caller: Caller, initiativeId: string): Promise<MoveResult> {
  const { results } = await env.DB.prepare("SELECT id, kind, proposal, options FROM owner_questions WHERE tenant_id = ? AND initiative_id = ? AND answer IS NULL")
    .bind(caller.tenantId, initiativeId)
    .all<{ id: string; kind: string | null; proposal: string | null; options: string | null }>();
  if (!results.length) return { done: false, detail: "Die Rückfragen sind schon beantwortet." };
  await env.DB.batch(
    results.map((question) =>
      env.DB.prepare("UPDATE owner_questions SET answer = ?, answered_at = unixepoch() WHERE tenant_id = ? AND id = ? AND answer IS NULL")
        .bind(autopilotAnswer({ proposal: question.proposal, options: answerOptions(question.kind, question.options) }).slice(0, 4_000), caller.tenantId, question.id),
    ),
  );
  await retryWorkflow(
    env,
    caller,
    initiativeId,
    "Ugur hat die Frist für deine Rückfragen verstreichen lassen; der Autopilot hat deine Vorschläge als Antworten genommen (siehe „Ugurs Antworten“). Arbeite den Schritt damit vollständig aus und nenne die Annahmen.",
  ).catch((error: unknown) => {
    if (!(error instanceof WorkflowError)) throw error;
  });
  return { done: true, detail: `${results.length} ${results.length === 1 ? "Rückfrage" : "Rückfragen"} mit dem Vorschlag beantwortet.` };
}

/** The autopilot's last initiative planned nothing: the goal is reached or unclear, and planning again would only repeat it. */
async function lastPlanWasEmpty(env: Env, tenantId: string, projectId: string): Promise<boolean> {
  const last = await env.DB.prepare(
    `SELECT t.id, (SELECT status FROM workflow_runs w WHERE w.tenant_id = t.tenant_id AND w.task_id = t.id ORDER BY w.created_at DESC LIMIT 1) AS status,
            (SELECT COUNT(*) FROM tasks c WHERE c.tenant_id = t.tenant_id AND (c.parent_id = t.id OR c.parent_id IN (SELECT e.id FROM tasks e WHERE e.tenant_id = t.tenant_id AND e.parent_id = t.id))) AS children
       FROM tasks t WHERE t.tenant_id = ? AND t.project_id = ? AND t.kind = 'initiative' AND t.created_by = 'autopilot' AND t.title = ?
      ORDER BY t.created_at DESC, t.rowid DESC LIMIT 1`,
  ).bind(tenantId, projectId, NEXT_INITIATIVE_TITLE).first<{ id: string; status: string | null; children: number }>();
  return Boolean(last && last.status !== "running" && last.status !== "awaiting_acceptance" && last.status !== "waiting_owner" && Number(last.children) === 0);
}

export const engineMoves: AutopilotMoves = {
  async run(env: Env, caller: Caller, projectId: string, move: AutopilotMove): Promise<MoveResult> {
    try {
      switch (move.kind) {
        case "answer":
          return await answer(env, caller, move.initiativeId);
        case "accept":
          return await accept(env, caller, projectId, move.initiativeId);
        case "start_sprint": {
          const started = await startSprint(env, caller.tenantId, move.sprintId);
          const sprint = await env.DB.prepare("SELECT status FROM sprints WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, move.sprintId).first<{ status: string }>();
          if (sprint?.status !== "active") return { done: false, detail: "Der Sprint wartet auf einen anderen, der noch läuft." };
          return { done: true, detail: started ? "Sprint gestartet, erstes Ticket läuft." : "Sprint gestartet." };
        }
        case "start_task":
          await startDelivery(env, caller, move.taskId);
          return { done: true, detail: "Ticket an das Team gegeben (Entwickler, dann Reviewer)." };
        case "start_goal":
          await startGoal(env, caller, projectId, "");
          return { done: true, detail: "Ziel und Bestandsaufnahme beim Product Owner gestartet." };
        case "next_initiative": {
          if (await lastPlanWasEmpty(env, caller.tenantId, projectId)) {
            return { done: false, detail: "Der letzte Plan des Autopiloten war leer: Ziel erreicht oder unklar. Ändere PRODUCT.md oder beschreibe einen Wunsch." };
          }
          const created = await createInitiative(env, caller, { projectId, title: NEXT_INITIATIVE_TITLE, brief: NEXT_INITIATIVE_BRIEF });
          if ("error" in created) throw new Error(created.error);
          return { done: true, detail: "Nächstes Vorhaben aus PRODUCT.md in die Planung gegeben." };
        }
      }
    } catch (error) {
      const skip = notApplicable(error);
      if (skip) return skip;
      throw error;
    }
  },
};
