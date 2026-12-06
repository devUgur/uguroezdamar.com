import { AGENTS } from "../agents/registry.ts";
import { findStep } from "../workflow/flows.ts";
import type { Env } from "../env.ts";
import { previewLine, previewsOfTask } from "../environments/task-previews.ts";
import { threadObjectName } from "../tenancy.ts";
import type { NextAction, NextOption } from "./choices.ts";
import { optionsFromSituation } from "./choices.ts";
import { situationOf } from "./situation.ts";

/**
 * What delegated work reports back (orchestration plan O2, decided 03.12.2026). The platform writes it into the
 * conversation the work came from, without a model, at five moments, each with a choice: taken over, questions,
 * waiting for Ugur, stuck, done. Every moment is said once; the row remembers the last one.
 */
export type Moment = "taken" | "questions" | "waiting" | "stuck" | "done";

export interface DelegationRow {
  id: string;
  tenant_id: string;
  project_id: string | null;
  from_thread: string;
  from_agent: string;
  to_agent: string;
  kind: "conversation" | "planning" | "delivery" | "quick" | "review";
  brief: string;
  thread_id: string | null;
  task_id: string | null;
  workflow_run_id: string | null;
  status: string;
  last_moment: string | null;
}

/** How a quick job that grew too big waits (workflow/engine.ts TOO_BIG); kept as text to stay free of the engine. */
const TOO_BIG = "Größer als ein Schnellauftrag";
const BRIEF_SHOWN = 90;
const ANSWER_SHOWN = 600;

export const roleName = (id: string): string => AGENTS[id]?.name ?? id;
const cut = (text: string, length: number) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
};
/**
 * The start of an answer as it was written: lists and paragraphs keep their lines. It ends at a line where one is
 * near the limit, so a list item is not cut in the middle.
 */
export const excerpt = (text: string, length: number) => {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").map((line) => line.replace(/[ \t]+/g, " ").trimEnd());
  const kept = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (kept.length <= length) return kept;
  const head = kept.slice(0, length - 1);
  const end = head.lastIndexOf("\n");
  return `${end > length / 2 ? head.slice(0, end).trimEnd() : head.trimEnd()}\n…`;
};
const quoted = (row: DelegationRow) => `„${cut(row.brief, BRIEF_SHOWN)}“`;

/** One or more options, the first recommended; unlike an agent's choice a note may have a single way on. */
function choice(options: (NextOption | null)[]): NextOption[] {
  const kept = options.filter((option): option is NextOption => Boolean(option));
  const seen = new Set<string>();
  return kept.filter((option) => !seen.has(option.label) && seen.add(option.label)).slice(0, 5).map((option, index) => (index === 0 ? { ...option, recommended: true as const } : option));
}

const act = (label: string, action: NextAction, detail?: string): NextOption => ({ label, ...(detail ? { detail } : {}), action });

/** The conversation of the role that works on it now: the step's for a flow, the delegated one otherwise. */
async function workThread(env: Env, row: DelegationRow): Promise<string | null> {
  if (row.kind === "conversation" || row.kind === "review") return row.thread_id;
  if (!row.workflow_run_id) return null;
  const step = await env.DB.prepare("SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1")
    .bind(row.tenant_id, row.workflow_run_id)
    .first<{ thread_id: string | null }>();
  return step?.thread_id ?? null;
}

async function watch(env: Env, row: DelegationRow, label = "Verlauf ansehen"): Promise<NextOption | null> {
  const thread = await workThread(env, row);
  return thread ? act(label, { kind: "conversation", projectId: row.project_id ?? "", targetId: thread }) : null;
}

/** The platform's next steps for the project, after the work is done. */
async function nextOfProject(env: Env, row: DelegationRow): Promise<NextOption[]> {
  if (!row.project_id) return [];
  try {
    const found = await situationOf(env, row.tenant_id, row.project_id);
    return optionsFromSituation(found.next).slice(0, 3);
  } catch {
    return [];
  }
}

/** Writes the note into the conversation the work came from. A failure is logged: the work itself goes on. */
async function notify(env: Env, row: DelegationRow, text: string, next: NextOption[]): Promise<void> {
  try {
    await env.AGENTS.get(threadObjectName(row.tenant_id, row.from_thread)).notice({
      tenantId: row.tenant_id,
      threadId: row.from_thread,
      agentId: row.from_agent,
      projectId: row.project_id ?? "",
      text,
      next,
    });
  } catch (error) {
    console.error("delegation note not delivered", row.id, error instanceof Error ? error.message : error);
  }
}

/** Records the moment and says it; false when it was said already. */
async function say(env: Env, row: DelegationRow, moment: Moment, key: string, status: string, text: string, next: NextOption[]): Promise<boolean> {
  if (row.last_moment === key) return false;
  const claimed = await env.DB.prepare(
    "UPDATE delegations SET last_moment = ?, status = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND (last_moment IS NULL OR last_moment <> ?)",
  ).bind(key, status, row.tenant_id, row.id, key).run();
  if (!claimed.meta.changes) return false;
  await notify(env, { ...row, last_moment: key, status }, text, next);
  return true;
}

/** Said right after the handover; a flow that waits for a machine says so. */
export async function reportTaken(env: Env, row: DelegationRow, waitsForMachine = false): Promise<void> {
  const to = roleName(row.to_agent);
  const text = `${roleName(row.from_agent)} → ${to}: ${quoted(row)}. ${waitsForMachine ? `${to} übernimmt, sobald ein Rechner frei ist.` : `${to} hat übernommen.`}`;
  await say(env, row, "taken", "taken", "running", text, choice([await watch(env, row)]));
}

/**
 * A flow that carries delegated work changed (workflow/engine.ts `changed`). Called for every flow: the query finds
 * nothing for work Ugur started himself.
 */
export async function reportFlow(env: Env, run: { id: string; tenant_id: string; task_id: string; kind: string }, status: string, step: string, note?: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT * FROM delegations WHERE tenant_id = ? AND task_id = ? AND kind IN ('planning', 'delivery', 'quick') AND status IN ('running', 'waiting')")
    .bind(run.tenant_id, run.task_id)
    .all<DelegationRow>();
  for (const row of results) {
    try {
      await reportFlowRow(env, { ...row, workflow_run_id: row.workflow_run_id ?? run.id }, run, status, step, note);
    } catch (error) {
      console.error("delegation report failed", row.id, error instanceof Error ? error.message : error);
    }
  }
}

async function reportFlowRow(env: Env, row: DelegationRow, run: { id: string; task_id: string; kind: string }, status: string, step: string, note?: string): Promise<void> {
  const to = roleName(row.to_agent);
  const project = row.project_id ?? "";
  const task = await env.DB.prepare("SELECT title, kind FROM tasks WHERE tenant_id = ? AND id = ?").bind(row.tenant_id, run.task_id).first<{ title: string; kind: string }>();
  const title = `„${cut(task?.title ?? row.brief, BRIEF_SHOWN)}“`;
  const ticket = task?.kind !== "initiative";
  const on = ticket ? ("ticket" as const) : run.kind === "onboarding" ? ("goal" as const) : ("initiative" as const);
  const target = { projectId: project, targetId: run.task_id };

  if (status === "running") {
    if (note === "wartet auf deine Freigabe") {
      await say(env, row, "waiting", `approval:${step}`, "waiting", `${to} wartet bei ${title} auf deine Freigabe.`, choice([act("Freigaben öffnen", { kind: "approvals", projectId: project }), await watch(env, row)]));
    }
    return;
  }
  if (status === "waiting_owner") {
    const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM owner_questions WHERE tenant_id = ? AND initiative_id = ? AND answer IS NULL").bind(row.tenant_id, run.task_id).first<{ n: number }>();
    if (open?.n) {
      const n = Number(open.n);
      await say(env, row, "questions", `questions:${step}`, "waiting", `${to} hat ${n === 1 ? "eine Rückfrage" : `${n} Rückfragen`} zu ${title}.`, choice([act("Beantworten", { kind: "answer_questions", ...target, on }), await watch(env, row)]));
      return;
    }
    const why = cut(note ?? "", 400);
    if (why.startsWith(TOO_BIG)) {
      await say(env, row, "stuck", `too-big:${step}`, "waiting", `${to}: ${why}`, choice([
        act("Als Team-Ticket weiter", { kind: "team", ...target }, "Der Reviewer prüft den Pull Request, nichts wird neu gebaut."),
        act("Ansehen", { kind: "unblock", ...target, on: "ticket" }),
        act("Abbrechen", { kind: "cancel", ...target, on: "ticket" }),
      ]));
      return;
    }
    await say(env, row, "stuck", `stuck:${step}`, "waiting", `${to} kommt bei ${title} nicht weiter${why ? `: ${why}` : "."}`, choice([
      // A ticket's step runs again; a plan that hangs goes on with Ugur's answer or is cancelled.
      ticket ? act("Erneut versuchen", { kind: "retry", ...target, on: "ticket" }) : null,
      ticket ? act("Ansehen", { kind: "unblock", ...target, on: "ticket" }) : await watch(env, row, "Ansehen"),
      act("Abbrechen", { kind: "cancel", ...target, on }),
    ]));
    return;
  }
  // The design waits for its own approval before the plan (O4): the same buttons, about the design.
  if (status === "awaiting_acceptance" && findStep(run.kind, step)?.gate === "owner" && run.kind === "planning") {
    await say(env, row, "waiting", `gate:${step}`, "waiting", `Der Entwurf zu ${title} ist fertig und wartet auf dich.`, choice([
      act("Entwurf ansehen", { kind: "accept", ...target, on }),
      act("Freigeben", { kind: "approve_plan", ...target }, "Der Entwurf kommt als Pull Request ins Repository, dann wird geplant."),
      { label: "Ändern lassen", detail: "Schreib, was sich am Entwurf ändern soll." },
    ]));
    return;
  }
  if (status === "awaiting_acceptance") {
    const options = run.kind === "planning"
      ? [act("Plan ansehen", { kind: "accept", ...target, on }), act("Freigeben", { kind: "approve_plan", ...target }, "Der Plan gilt, die Sprints laufen nach deiner Autonomie."), { label: "Ändern lassen", detail: "Schreib, was sich ändern soll." }]
      : [act(ticket ? "Abnehmen" : "Ansehen", { kind: "accept", ...target, on }), await watch(env, row)];
    // A ticket's result comes with its preview: Ugur looks at the running app before he accepts (ADR 0063).
    const preview = ticket ? previewLine(await previewsOfTask(env, row.tenant_id, run.task_id).catch(() => [])) : "";
    const text = [`${title} ist fertig und wartet auf dich.`, preview].filter(Boolean).join("\n\n");
    await say(env, row, "waiting", `accept:${step}`, "waiting", text, choice(options));
    return;
  }
  if (status === "done" || status === "cancelled") {
    const text = status === "done" ? `${to} ist fertig: ${title}.` : `${title} wurde abgebrochen.`;
    await say(env, row, "done", status, status === "done" ? "done" : "cancelled", text, choice([...(await nextOfProject(env, row)), await watch(env, row)]));
  }
}

/**
 * The run of a delegated conversation, or of a review it started, ended (runtime/thread-runtime.ts). Only its first
 * answer is reported: after that Ugur talks with the role himself.
 */
export async function reportConversation(env: Env, input: { tenantId: string; threadId: string; outcome: "done" | "failed"; reply: string }): Promise<void> {
  const row = await env.DB.prepare("SELECT * FROM delegations WHERE tenant_id = ? AND thread_id = ? AND kind IN ('conversation', 'review') AND status IN ('running', 'waiting') LIMIT 1")
    .bind(input.tenantId, input.threadId)
    .first<DelegationRow>();
  if (!row) return;
  const to = roleName(row.to_agent);
  const open = await watch(env, row, "Gespräch öffnen");
  if (input.outcome === "failed") {
    await say(env, row, "stuck", "stuck", "waiting", `${to} kommt bei ${quoted(row)} nicht weiter: ${cut(input.reply, 300)}`, choice([open]));
    return;
  }
  const approvals = await env.DB.prepare("SELECT COUNT(*) AS n FROM approvals WHERE tenant_id = ? AND thread_id = ? AND status = 'pending'").bind(row.tenant_id, input.threadId).first<{ n: number }>();
  if (approvals?.n) {
    await say(env, row, "waiting", "approval", "waiting", `${to} wartet bei ${quoted(row)} auf deine Freigabe.`, choice([act("Freigaben öffnen", { kind: "approvals", projectId: row.project_id ?? "" }), open]));
    return;
  }
  // Answered: the bell shows it until Ugur opens the conversation it came from (answersSeen).
  await say(env, row, "done", "done", "answered", `${to} antwortet auf ${quoted(row)}:\n\n${excerpt(input.reply, ANSWER_SHOWN)}`, choice([open, ...(await nextOfProject(env, row))]));
}

/** Ugur opened the conversation: what was answered there no longer waits for him. */
export async function answersSeen(env: Env, tenantId: string, threadId: string): Promise<void> {
  await env.DB.prepare("UPDATE delegations SET status = 'done', updated_at = unixepoch() WHERE tenant_id = ? AND from_thread = ? AND status = 'answered'").bind(tenantId, threadId).run();
}

/** Delegated conversations whose answer Ugur has not read yet, for the bell; flows are there already. */
export async function unreadAnswers(env: Env, tenantId: string): Promise<{ id: string; fromThread: string; toAgent: string; brief: string; projectId: string | null; at: number }[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, from_thread, to_agent, brief, project_id, updated_at FROM delegations WHERE tenant_id = ? AND status = 'answered' ORDER BY updated_at DESC LIMIT 20",
  ).bind(tenantId).all<{ id: string; from_thread: string; to_agent: string; brief: string; project_id: string | null; updated_at: number }>();
  return results.map((row) => ({ id: row.id, fromThread: row.from_thread, toAgent: row.to_agent, brief: cut(row.brief, BRIEF_SHOWN), projectId: row.project_id, at: Number(row.updated_at) * 1000 }));
}
