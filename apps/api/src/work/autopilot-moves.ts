import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { approveGoal, reviseGoal, startGoal } from "../projects/goal.ts";
import { approveGate, approvePlanning, approveReview, atGate, cancelWorkflow, continueSprint, escalateToTeam, replanAside, retryWorkflow, skipReview, startDelivery, startSprint, WorkflowError } from "../workflow/engine.ts";
import { ROUNDS_SPENT } from "../workflow/delivery.ts";
import { codeStep, flowDefinition, TICKET_FLOWS_SQL } from "../workflow/flows.ts";
import type { AutopilotMoves, MoveResult } from "./autopilot.ts";
import { ASIDE_MARK, type AutopilotMove, autopilotAnswer, NEXT_INITIATIVE_BRIEF, NEXT_INITIATIVE_TITLE } from "./autopilot-plan.ts";
import { createInitiative } from "./initiatives.ts";
import { answerOptions } from "./questions.ts";
import { transitionTask } from "./transition.ts";

/**
 * The autopilot's moves through the engine's own functions (ADR 0067): what Ugur's click runs, the autopilot runs.
 * A move that turns out not to apply (the state changed between the situation and now) returns done: false, and the
 * tick tries the next one. Only a real failure throws; it counts towards the circuit breaker.
 */

/** A stuck step is tried again at most this often. */
const RETRY_AFTER_SECONDS = 6 * 3_600;

/** A full team or a used-up budget (429) is a wait for quota; a state that changed meanwhile (409) is tried again with the next tick. */
const notApplicable = (error: unknown): MoveResult | null =>
  error instanceof WorkflowError && (error.status === 409 || error.status === 429) ? { done: false, detail: error.message, code: error.status === 429 ? "quota" : "next_step" } : null;

async function accept(env: Env, caller: Caller, projectId: string, initiativeId: string): Promise<MoveResult> {
  // The open flow first: a review that starts within a second of its planning's end is otherwise not told apart from it.
  const run = await env.DB.prepare(
    "SELECT kind, status FROM workflow_runs WHERE tenant_id = ? AND task_id = ? ORDER BY CASE WHEN status IN ('running', 'waiting_owner', 'awaiting_acceptance') THEN 0 ELSE 1 END, created_at DESC, updated_at DESC LIMIT 1",
  )
    .bind(caller.tenantId, initiativeId)
    .first<{ kind: string; status: string }>();
  if (!run) return { done: false, detail: "Kein Ablauf zu diesem Vorhaben." };

  if (run.status === "waiting_owner") {
    // Stuck on an error, not on a question (those are answered above): one more try, not more than every six hours.
    const recent = await env.DB.prepare("SELECT 1 FROM autopilot_log WHERE tenant_id = ? AND target_id = ? AND move = 'retry' AND created_at > unixepoch() - ?")
      .bind(caller.tenantId, initiativeId, RETRY_AFTER_SECONDS)
      .first();
    if (recent) return { done: false, detail: "Ein hängender Ablauf wurde schon erneut versucht; jetzt braucht er dich.", code: "owner" };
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
        return { done: false, detail: `${run.kind} nimmt Ugur ab.`, code: "owner" };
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

/** What the last round of a ticket is told when Ugur let its grace period pass. */
export function lastRoundNote(reason: string): string {
  return [
    `Ugur hat in der Frist nicht entschieden; der Autopilot gibt diesem Ticket eine letzte Runde. Es wartete, weil: ${reason.slice(0, 1_500)}`,
    "Liefere, was ohne Ugur geht, und erfülle die Abnahmekriterien, soweit sie ohne ihn prüfbar sind. Braucht ein Teil wirklich Ugur (eine Messung am Gerät, ein Zugang, eine Entscheidung), behaupte ihn nicht: Schreib ihn in die Übergabe, mit dem, was er tun muss.",
    "Kommt das Ticket auch so nicht durch, legt der Autopilot es mit diesem Grund zurück ins Backlog, und der Planer plant es sofort neu ein.",
  ].join("\n\n");
}

interface SettleTask {
  id: string;
  title: string;
  status: string;
  sprint_id: string | null;
  output: string | null;
}

/**
 * The ticket and the tickets of its sprint that depend on it, directly or through others, go back to the backlog and
 * out of the sprint, each with its reason. The sprint can then finish, and the planner plans them again at once
 * (engine.ts, replanAside; U10). Returns how many tickets moved.
 */
async function layAside(env: Env, tenantId: string, task: SettleTask, reason: string): Promise<number> {
  const spent = reason.startsWith(ROUNDS_SPENT);
  const note = `Vom Autopiloten ${ASIDE_MARK}, ${spent ? "nachdem seine Runden verbraucht waren" : "nachdem es zu lange auf Ugur wartete"}: ${reason}`.slice(0, 5_000);
  let moved = await transitionTask(env, {
    tenantId, taskId: task.id, from: "any", to: "backlog", source: "workflow", actor: "autopilot", reason: spent ? "Rundenbudget verbraucht" : "wartete zu lange auf Ugur",
    set: { sql: "sprint_id = NULL, output = ?", binds: [note] },
  });
  if (!task.sprint_id) return moved;
  const dependents: string[] = [];
  let frontier = [task.id];
  for (let depth = 0; depth < 10 && frontier.length; depth += 1) {
    const { results } = await env.DB.prepare(
      `SELECT DISTINCT t.id FROM task_dependencies d JOIN tasks t ON t.tenant_id = d.tenant_id AND t.id = d.task_id
        WHERE d.tenant_id = ? AND t.sprint_id = ? AND t.status IN ('backlog', 'ready') AND d.depends_on IN (${frontier.map(() => "?").join(", ")})`,
    ).bind(tenantId, task.sprint_id, ...frontier).all<{ id: string }>();
    frontier = results.map((row) => row.id).filter((id) => !dependents.includes(id) && id !== task.id);
    dependents.push(...frontier);
  }
  if (dependents.length) {
    moved += await transitionTask(env, {
      tenantId, where: { sql: `id IN (${dependents.map(() => "?").join(", ")})`, binds: dependents }, from: "any", to: "backlog", source: "workflow", actor: "autopilot",
      reason: "hängt an einem zurückgelegten Ticket", set: { sql: "sprint_id = NULL, output = ?", binds: [`Hängt an „${task.title}“, das der Autopilot ${ASIDE_MARK} hat.`] },
    });
  }
  return moved;
}

/**
 * A ticket waited for Ugur's decision beyond its grace period (platform masterplan, R1). A quick job that grew too big
 * goes to the team, as his click would send it. Any other flow gets one last round with the reason; when that round
 * ends with Ugur again, or the ticket is blocked without a flow, it goes back to the backlog with the reason, and the
 * planner gets it at once: the backlog is no dead end (U10).
 */
async function settle(env: Env, caller: Caller, taskId: string): Promise<MoveResult> {
  const task = await env.DB.prepare("SELECT id, title, status, sprint_id, output FROM tasks WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, taskId).first<SettleTask>();
  if (!task) return { done: false, detail: "Das Ticket gibt es nicht mehr." };
  const run = await env.DB.prepare(
    `SELECT id, kind, status, step, note, created_at FROM workflow_runs WHERE tenant_id = ? AND task_id = ? AND kind IN ${TICKET_FLOWS_SQL}
       AND status IN ('running', 'waiting_owner', 'awaiting_acceptance') ORDER BY created_at DESC LIMIT 1`,
  ).bind(caller.tenantId, taskId).first<{ id: string; kind: string; status: string; step: string; note: string | null; created_at: number }>();
  if (run ? run.status !== "waiting_owner" : task.status !== "blocked") return { done: false, detail: "Das Ticket wartet nicht mehr auf Ugur." };
  const reason = (run?.note ?? task.output ?? "").trim() || "ohne genannten Grund";
  if (run) {
    if (flowDefinition(run.kind).maxFiles && run.step === codeStep(run.kind)) {
      await escalateToTeam(env, caller, taskId);
      return { done: true, move: "escalate", detail: `Schnellauftrag „${task.title}“ an das Team gegeben: ${reason.slice(0, 200)}` };
    }
    const tried = await env.DB.prepare("SELECT 1 FROM autopilot_log WHERE tenant_id = ? AND target_id = ? AND move = 'last_round' AND outcome = 'done' AND created_at >= ?")
      .bind(caller.tenantId, taskId, run.created_at)
      .first();
    // Spent rounds get no last round (PL2): the same work again would only repeat them; the planner cuts it anew.
    if (!tried && !reason.startsWith(ROUNDS_SPENT)) {
      await retryWorkflow(env, caller, taskId, lastRoundNote(reason));
      return { done: true, move: "last_round", detail: `Letzte Runde für „${task.title}“; es wartete auf dich: ${reason.slice(0, 200)}` };
    }
    // The ticket stays where it is until layAside moves it, with the reason and out of its sprint.
    await cancelWorkflow(env, caller, taskId, { keepTicket: true });
  }
  const moved = await layAside(env, caller.tenantId, task, reason);
  if (task.sprint_id) await continueSprint(env, caller.tenantId, task.sprint_id);
  // Not only after the sprint: the planner reads the reason now and patches the plan (a failure leaves it to the review after the sprint).
  const replanned = await replanAside(env, caller.tenantId, { taskId: task.id, sprintId: task.sprint_id }).catch((error: unknown) => {
    console.error("[autopilot] laid-aside ticket not planned again", error instanceof Error ? error.message : error);
    return false;
  });
  const others = moved > 1 ? ` (mit ${moved - 1} abhängigen)` : "";
  return { done: true, move: "lay_aside", detail: `„${task.title}“ zurück ins Backlog gelegt${others}${replanned ? "; der Planer plant neu" : ""}: ${reason.slice(0, 200)}` };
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
          if (sprint?.status !== "active") return { done: false, detail: "Der Sprint wartet auf einen anderen, der noch läuft.", code: "dependency" };
          return { done: true, detail: started ? "Sprint gestartet, erstes Ticket läuft." : "Sprint gestartet." };
        }
        case "start_task":
          await startDelivery(env, caller, move.taskId);
          return { done: true, detail: "Ticket an das Team gegeben (Entwickler, dann Reviewer)." };
        case "settle":
          return await settle(env, caller, move.taskId);
        case "start_goal":
          await startGoal(env, caller, projectId, "");
          return { done: true, detail: "Ziel und Bestandsaufnahme beim Product Owner gestartet." };
        case "next_initiative": {
          if (await lastPlanWasEmpty(env, caller.tenantId, projectId)) {
            return { done: false, detail: "Der letzte Plan des Autopiloten war leer: Ziel erreicht oder unklar. Ändere PRODUCT.md oder beschreibe einen Wunsch.", code: "nothing" };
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
