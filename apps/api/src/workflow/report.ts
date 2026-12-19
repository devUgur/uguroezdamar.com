import type { Env } from "../env.ts";
import { openWork, similarTo } from "../work/similar.ts";
import { createTask } from "../work/tasks.ts";
import { transitionTask } from "../work/transition.ts";
import { FLOW_DEFINITIONS, flowDefinition, flowOf, producedBy } from "./flows.ts";
import type { WorkflowRunRow } from "./steps.ts";

export { REPORT_SUBMIT, reportIn, reportRule, reportText, type ReportTicket } from "./report-form.ts";
import { REPORT_SUBMIT, reportIn } from "./report-form.ts";
import { PATCH_SUBMIT } from "./review.ts";

const REPORT_CHARS = 20_000;
/** A ticket's note of completion holds 2,000 characters; the whole report is the ticket's output. */
const NOTE_CHARS = 1_800;

/** The roles whose steps hand in a result with a tool: only their runs are asked which step they are. */
const SUBMITTERS = new Set(
  Object.keys(FLOW_DEFINITIONS).flatMap((kind) => flowOf(kind).filter((step) => step.produces === "report" || step.produces === "patch").map((step) => step.agentId)),
);

/**
 * The tool this conversation hands its result in with, when it is the step of a flow that has one (audit 16.12.2026,
 * C1): report_submit for a report, patch_submit for a review. Null for every other run.
 */
export async function submitToolOf(env: Env, tenantId: string, threadId: string, agentId: string): Promise<typeof REPORT_SUBMIT | typeof PATCH_SUBMIT | null> {
  if (!SUBMITTERS.has(agentId)) return null;
  const row = await env.DB.prepare("SELECT s.step, r.kind FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id AND r.tenant_id = s.tenant_id WHERE s.tenant_id = ? AND s.thread_id = ?")
    .bind(tenantId, threadId).first<{ step: string; kind: string }>();
  const produced = row ? producedBy(row.kind, row.step) : null;
  return produced === "report" ? REPORT_SUBMIT : produced === "patch" ? PATCH_SUBMIT : null;
}

/** Whether this conversation is a report step: it then gets only tools that read (runtime/thread-runtime.ts). */
export async function writesReport(env: Env, tenantId: string, threadId: string, agentId: string): Promise<boolean> {
  return (await submitToolOf(env, tenantId, threadId, agentId)) === REPORT_SUBMIT;
}

/**
 * The report is there: its tickets are filed, the ticket it ran on is done. A finding that is already open work is not
 * filed twice; the note names it. Returns the note for the run.
 */
export async function finishReport(env: Env, run: WorkflowRunRow, output: string): Promise<string> {
  const flow = flowDefinition(run.kind);
  const rule = flow.report ?? { maxTickets: 0, status: "backlog" as const, priority: "normal" as const };
  const { text, tickets } = reportIn(output, rule.maxTickets);
  const open = run.project_id && tickets.length ? (await openWork(env, run.tenant_id, run.project_id)).filter((work) => work.id !== run.task_id) : [];
  const filed: string[] = [];
  const lines: string[] = [];
  for (const ticket of tickets) {
    const same = similarTo(`${ticket.title}\n${ticket.description}`, open)[0];
    if (same) {
      lines.push(`„${ticket.title}“ nicht angelegt: ${same.key ?? "ein Ticket"} „${same.title}“ ist dazu schon offen.`);
      continue;
    }
    const created = await createTask(env, { actor: "workflow", tenantId: run.tenant_id, scopes: [] }, {
      projectId: run.project_id,
      title: ticket.title,
      description: `${ticket.description}\n\nAus dem Bericht „${flow.label}“.`,
      acceptanceCriteria: ticket.acceptanceCriteria.map((entry) => `- ${entry}`).join("\n"),
      priority: rule.priority,
      ...(ticket.role ? { role: ticket.role } : {}),
    });
    if ("error" in created) {
      lines.push(`„${ticket.title}“ nicht angelegt: ${created.error}`);
      continue;
    }
    filed.push(created.task.id);
    lines.push(`Ticket „${ticket.title}“ ${rule.status === "ready" ? "steht bereit" : "liegt im Backlog"}.`);
    if (rule.status === "ready") {
      await transitionTask(env, { tenantId: run.tenant_id, taskId: created.task.id, from: ["backlog"], to: "ready", source: "workflow", actor: "platform", reason: `Bericht „${flow.label}“`, evidence: `task:${run.task_id}` });
    }
  }
  const outcome = lines.join(" ") || "Keine Tickets nötig.";
  await transitionTask(env, {
    tenantId: run.tenant_id, taskId: run.task_id, from: "any", to: "done", source: "workflow", actor: "platform", reason: "Bericht liegt vor",
    set: { sql: "output = ?", binds: [text.slice(0, REPORT_CHARS)] },
    completion: { note: `${outcome}\n\n${text.slice(0, NOTE_CHARS - outcome.length)}`.slice(0, NOTE_CHARS), by: "platform" },
  });
  await env.DB.prepare("UPDATE flow_starts SET report = ?, tickets = ? WHERE tenant_id = ? AND task_id = ?")
    .bind(text.slice(0, REPORT_CHARS), JSON.stringify(filed), run.tenant_id, run.task_id).run();
  return outcome;
}
