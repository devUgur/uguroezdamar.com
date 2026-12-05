import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { syncTaskIssue } from "../github/issues.ts";
import { findTaskIdByKey, taskKey } from "../trace/keys.ts";
import { retryWorkflow, revisePlanning, WorkflowError } from "../workflow/engine.ts";
import { CHANGE_REQUEST_LENGTH } from "../workflow/planning.ts";
import { OPEN } from "../workflow/run-store.ts";
import { CHANGE_REQUEST } from "./plan.ts";

/**
 * Ugur adds to work that already runs (05.12.2026). His answer to an open question of UGR-11 had become an initiative of
 * its own with a planning, a design step and tickets beside the ones it meant; the ticket itself kept waiting for him.
 * work_amend puts his words where the work is instead:
 *
 * - a ticket gets them in its description (and new criteria, if any); a run of it that waits for him goes on with them;
 * - an initiative in planning gets them as a change request, which every later step reads. A plan waiting for his
 *   approval is drafted anew with them; a planning waiting for him has its open questions answered and goes on.
 *
 * An initiative whose planning is over is amended through its tickets; the error names them.
 */
export interface AmendInput {
  /** A ticket key (UGR-11) or the id of a ticket or initiative. */
  target: string;
  /** Ugur's words, complete: whoever goes on reads only this. */
  text: string;
  /** For a ticket: further acceptance criteria, one per entry. */
  criteria?: string[] | undefined;
}

export interface Amended {
  id: string;
  key: string | null;
  kind: "initiative" | "ticket";
  /** What happened, for the conversation. */
  how: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DESCRIPTION_CHARS = 10_000;
const CRITERIA_CHARS = 5_000;

interface TargetRow {
  id: string;
  kind: string;
  title: string;
  status: string;
  project_id: string | null;
  number: number | null;
  project_key: string | null;
  description: string | null;
  acceptance_criteria: string | null;
}

const today = () => new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });

/** Where to put a note of this length: the description's end, cutting the old text rather than the note. */
export function appendNote(description: string | null, note: string, limit = DESCRIPTION_CHARS): string {
  const old = (description ?? "").trimEnd();
  const room = Math.max(0, limit - note.length - 2);
  return `${old.slice(0, room)}${old ? "\n\n" : ""}${note}`.slice(0, limit);
}

export async function amendWork(env: Env, caller: Caller, projectId: string, input: AmendInput): Promise<Amended | { error: string }> {
  const text = input.text.trim();
  if (text.length < CHANGE_REQUEST_LENGTH.min || text.length > CHANGE_REQUEST_LENGTH.max) {
    return { error: `Schreib den Nachtrag vollständig in Ugurs Sinn (${CHANGE_REQUEST_LENGTH.min} bis ${CHANGE_REQUEST_LENGTH.max.toLocaleString("de-DE")} Zeichen).` };
  }
  const target = input.target.trim();
  const id = UUID.test(target) ? target : await findTaskIdByKey(env, caller.tenantId, target);
  const row = id
    ? await env.DB.prepare(
        `SELECT t.id, t.kind, t.title, t.status, t.project_id, t.number, p.key AS project_key, t.description, t.acceptance_criteria
           FROM tasks t LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id WHERE t.tenant_id = ? AND t.id = ?`,
      ).bind(caller.tenantId, id).first<TargetRow>()
    : null;
  if (!row || (projectId && row.project_id !== projectId)) return { error: `„${target}“ gibt es in diesem Projekt nicht. Nenne den Schlüssel (z. B. UGR-11) oder die ID aus tasks_list.` };
  return row.kind === "initiative" ? amendInitiative(env, caller, row, text) : amendTicket(env, caller, row, text, input.criteria ?? []);
}

async function amendInitiative(env: Env, caller: Caller, row: TargetRow, text: string): Promise<Amended | { error: string }> {
  const key = taskKey(row.project_key, row.number);
  const name = key ?? `„${row.title}“`;
  const run = await env.DB.prepare(`SELECT id, status FROM workflow_runs WHERE tenant_id = ? AND task_id = ? AND kind = 'planning' AND status IN ${OPEN} ORDER BY created_at DESC LIMIT 1`)
    .bind(caller.tenantId, row.id).first<{ id: string; status: string }>();
  if (!run) {
    const tickets = await openTicketsOf(env, caller.tenantId, row.id);
    return tickets.length
      ? { error: `Die Planung von ${name} ist abgeschlossen. Ergänze die betroffenen Tickets mit work_amend: ${tickets.join("; ")}.` }
      : { error: `Die Planung von ${name} ist beendet, und offene Tickets hat es keine. Neue Arbeit dazu ist ein neues Vorhaben.` };
  }
  const base = { id: row.id, key, kind: "initiative" as const };
  if (run.status === "awaiting_acceptance") {
    try {
      await revisePlanning(env, caller, row.id, text);
    } catch (error) {
      if (error instanceof WorkflowError) return { error: error.message };
      throw error;
    }
    return { ...base, how: `Der Entwurf von ${name} wird mit dem Nachtrag neu erstellt; Ugur gibt ihn danach im Office frei.` };
  }
  await env.DB.prepare(
    `INSERT INTO planning_artifacts (tenant_id, initiative_id, kind, version, content, agent_id, thread_id)
     VALUES (?, ?, ?, COALESCE((SELECT MAX(version) FROM planning_artifacts WHERE tenant_id = ? AND initiative_id = ? AND kind = ?), 0) + 1, ?, NULL, NULL)`,
  ).bind(caller.tenantId, row.id, CHANGE_REQUEST, caller.tenantId, row.id, CHANGE_REQUEST, `Nachtrag aus dem Gespräch: ${text}`).run();
  if (run.status !== "waiting_owner") {
    return { ...base, how: `Gespeichert: Jeder weitere Schritt der Planung von ${name} liest den Nachtrag. Kommt der Plan ohne ihn zur Freigabe, schick ihn mit work_amend zurück.` };
  }
  // He answered in the conversation: what the planning asked him counts as answered with his words.
  const answered = await env.DB.prepare("UPDATE owner_questions SET answer = ?, answered_at = unixepoch() WHERE tenant_id = ? AND initiative_id = ? AND answer IS NULL")
    .bind(`Ugur im Gespräch: ${text}`, caller.tenantId, row.id).run();
  try {
    await retryWorkflow(env, caller, row.id, "Ugur hat im Gespräch nachgetragen (siehe „Ugurs Antworten“ und „Ugurs Änderungswünsche“). Arbeite den Schritt damit vollständig aus.");
  } catch (error) {
    if (!(error instanceof WorkflowError)) throw error;
  }
  const questions = Number(answered.meta.changes ?? 0);
  return { ...base, how: `${questions ? `${questions} offene Frage${questions === 1 ? "" : "n"} beantwortet; d` : "D"}ie Planung von ${name} läuft mit dem Nachtrag weiter.` };
}

async function amendTicket(env: Env, caller: Caller, row: TargetRow, text: string, criteria: readonly string[]): Promise<Amended | { error: string }> {
  const key = taskKey(row.project_key, row.number);
  const name = key ?? `„${row.title}“`;
  if (row.status === "done") return { error: `${name} ist erledigt. Arbeit, die darauf aufbaut, ist ein neues Ticket (delegate an developer) oder ein neues Vorhaben.` };
  const added = criteria.map((line) => line.trim()).filter(Boolean);
  const description = appendNote(row.description, `Nachtrag von Ugur (${today()}): ${text}`);
  const acceptance = added.length ? [row.acceptance_criteria?.trimEnd(), ...added].filter(Boolean).join("\n").slice(0, CRITERIA_CHARS) : row.acceptance_criteria;
  await env.DB.prepare("UPDATE tasks SET description = ?, acceptance_criteria = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?")
    .bind(description, acceptance, caller.tenantId, row.id).run();
  await emit(env, { tenantId: caller.tenantId, taskId: row.id, projectId: row.project_id ?? undefined, type: "task_updated", data: { status: row.status, title: row.title, by: caller.actor } });
  // The issue on GitHub shows the same text; without GitHub the ticket is amended all the same.
  await syncTaskIssue(env, caller, row.id).catch(() => undefined);

  const base = { id: row.id, key, kind: "ticket" as const };
  const run = await env.DB.prepare(`SELECT status FROM workflow_runs WHERE tenant_id = ? AND task_id = ? AND status IN ${OPEN} ORDER BY created_at DESC LIMIT 1`)
    .bind(caller.tenantId, row.id).first<{ status: string }>();
  if (run?.status === "waiting_owner") {
    try {
      await retryWorkflow(env, caller, row.id, `Ugur hat das Ticket ergänzt (Nachtrag in der Beschreibung): ${text}`);
      return { ...base, how: `${name} ist ergänzt und läuft mit dem Nachtrag weiter.` };
    } catch (error) {
      if (!(error instanceof WorkflowError)) throw error;
    }
  }
  // Finished work that waits for his acceptance has no next step: only he sends it back.
  if (run?.status === "awaiting_acceptance") return { ...base, how: `${name} ist ergänzt, wartet aber schon auf Ugurs Abnahme. Soll das Team nachbessern, drückt er bei der Abnahme „Ändern lassen“; die nächste Runde liest den Nachtrag.` };
  return { ...base, how: run ? `${name} ist ergänzt; der nächste Schritt seines Ablaufs liest den Nachtrag.` : `${name} ist ergänzt; wer es beginnt, liest den Nachtrag.` };
}

/** The open tickets below an initiative (its epics and theirs), as "UGR-12 „Titel“". */
async function openTicketsOf(env: Env, tenantId: string, initiativeId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT t.title, t.number, p.key AS project_key FROM tasks e
       JOIN tasks t ON t.tenant_id = e.tenant_id AND (t.id = e.id OR t.parent_id = e.id)
       LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
      WHERE e.tenant_id = ? AND e.parent_id = ? AND t.kind <> 'epic' AND t.status <> 'done'
      ORDER BY t.number LIMIT 12`,
  ).bind(tenantId, initiativeId).all<{ title: string; number: number | null; project_key: string | null }>();
  return results.map((ticket) => `${taskKey(ticket.project_key, ticket.number) ?? "ohne Schlüssel"} „${ticket.title}“`);
}
