import { z } from "zod";
import type { Env } from "../env.ts";
import { openWork, similarTo } from "../work/similar.ts";
import { createTask } from "../work/tasks.ts";
import { transitionTask } from "../work/transition.ts";
import { FLOW_DEFINITIONS, flowDefinition, flowOf, producedBy } from "./flows.ts";
import type { WorkflowRunRow } from "./steps.ts";

/**
 * A flow that ends with a report (efficiency plan E18, ADR 0081): a role reads and writes down what it found; it
 * changes nothing. What should be done stands at the end as a block of tickets, and the platform files them, so a
 * report needs no writing tool and its tickets pass the same checks as every other.
 */
const TICKET = z.object({
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(20).max(6_000),
  acceptanceCriteria: z.array(z.string().trim().min(3).max(500)).min(1).max(7),
  role: z.enum(["developer", "devops"]).optional(),
});
export type ReportTicket = z.output<typeof TICKET>;

const BLOCK = /```tickets[ \t]*\r?\n([\s\S]*?)```/;
const REPORT_CHARS = 20_000;
/** A ticket's note of completion holds 2,000 characters; the whole report is the ticket's output. */
const NOTE_CHARS = 1_800;

/** What every report step is told about the form of its answer. */
export function reportRule(maxTickets: number): string {
  return [
    "Du hast in diesem Schritt nur lesende Werkzeuge. Antworte mit dem Bericht in Markdown (höchstens 4.000 Zeichen), das Ergebnis zuerst.",
    `Am Ende steht genau ein Block \`\`\`tickets mit einer JSON-Liste (höchstens ${maxTickets}, sonst leer: []), danach nichts mehr. Form je Eintrag: {"title":"…","description":"Ziel, Beleg, Umfang","acceptanceCriteria":["prüfbar"],"role":"developer|devops"}. Die Plattform legt daraus die Tickets an.`,
  ].join("\n");
}

/** The report's text and its tickets, or what is wrong with them. */
export function reportIn(output: string, maxTickets: number): { text: string; tickets: ReportTicket[]; problem: string | null } {
  const block = output.match(BLOCK);
  const text = output.replace(BLOCK, "").trim();
  const bad = (problem: string) => ({ text, tickets: [], problem });
  if (!text) return bad("Der Bericht ist leer.");
  if (!block) return bad("Der Block ```tickets am Ende fehlt (ohne Arbeit: eine leere Liste []).");
  let raw: unknown;
  try {
    raw = JSON.parse(block[1] ?? "");
  } catch {
    return bad("Der Block ```tickets ist kein gültiges JSON.");
  }
  const parsed = z.array(TICKET).safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return bad(`Der Block \`\`\`tickets passt nicht zur Form: ${issue?.path.join(".") || "Liste"}: ${issue?.message ?? "ungültig"}.`);
  }
  if (parsed.data.length > maxTickets) return bad(`Höchstens ${maxTickets} Tickets, es sind ${parsed.data.length}.`);
  return { text, tickets: parsed.data, problem: null };
}

/** The roles that write reports: only their runs are asked whether they are one. */
const REPORTERS = new Set(Object.keys(FLOW_DEFINITIONS).flatMap((kind) => flowOf(kind).filter((step) => step.produces === "report").map((step) => step.agentId)));

/** Whether this conversation is a report step: it then gets only tools that read (runtime/thread-runtime.ts). */
export async function writesReport(env: Env, tenantId: string, threadId: string, agentId: string): Promise<boolean> {
  if (!REPORTERS.has(agentId)) return false;
  const row = await env.DB.prepare("SELECT s.step, r.kind FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id AND r.tenant_id = s.tenant_id WHERE s.tenant_id = ? AND s.thread_id = ?")
    .bind(tenantId, threadId).first<{ step: string; kind: string }>();
  return row ? producedBy(row.kind, row.step) === "report" : false;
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
