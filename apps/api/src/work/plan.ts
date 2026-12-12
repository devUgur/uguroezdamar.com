import type { Env } from "../env.ts";

/**
 * The plan of an initiative as rows (ADR 0054, Nachtrag 1): its tickets below the epics and the sprints they lie in. Until Ugur
 * approves, these rows are a draft: nothing starts them, and every new pass of the planning step throws the draft
 * away first, so a revised plan never doubles a ticket.
 */

/** Ugur's change requests are kept beside the steps' artifacts (planning_artifacts) under this kind. */
export const CHANGE_REQUEST = "change_request";

/** Tickets of an initiative: below it or below one of its epics. Binds tenant, initiative, tenant, initiative. */
const OF_INITIATIVE = "(t.parent_id = ? OR t.parent_id IN (SELECT e.id FROM tasks e WHERE e.tenant_id = ? AND e.parent_id = ?))";

/** D1 binds at most 100 values per statement. */
const IDS_PER_STATEMENT = 40;

function chunks<T>(values: T[], size = IDS_PER_STATEMENT): T[][] {
  const parts: T[][] = [];
  for (let index = 0; index < values.length; index += size) parts.push(values.slice(index, index + size));
  return parts;
}

const marks = (values: unknown[]) => values.map(() => "?").join(", ");

/**
 * Removes what the planner drafted for this initiative and nobody touched: tickets an agent filed that are still in
 * the backlog, have no GitHub issue and no conversation, run, review or approval; epics left without tickets; and the
 * planned sprints left empty. A ticket Ugur wrote himself, moved or started stays, and so does its epic and sprint.
 */
export async function discardDraft(env: Env, tenantId: string, initiativeId: string): Promise<{ tickets: number; sprints: number }> {
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.kind, t.sprint_id FROM tasks t
      WHERE t.tenant_id = ? AND ${OF_INITIATIVE} AND t.kind IN ('epic', 'story', 'task')
        AND t.status = 'backlog' AND t.created_by LIKE 'agent:%' AND t.github_issue_number IS NULL
        AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.tenant_id = t.tenant_id AND r.task_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM threads h WHERE h.tenant_id = t.tenant_id AND h.task_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM approvals a WHERE a.tenant_id = t.tenant_id AND a.task_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM task_reviews v WHERE v.tenant_id = t.tenant_id AND v.task_id = t.id)
        AND NOT EXISTS (SELECT 1 FROM task_outcomes o WHERE o.tenant_id = t.tenant_id AND o.task_id = t.id)`,
  )
    .bind(tenantId, initiativeId, tenantId, initiativeId)
    .all<{ id: string; kind: string; sprint_id: string | null }>();
  const tickets = results.filter((row) => row.kind !== "epic").map((row) => row.id);
  const gone = new Set(tickets);
  // An epic goes only when every ticket below it goes.
  const candidates = results.filter((row) => row.kind === "epic").map((row) => row.id);
  const kept = new Set<string>();
  for (const part of chunks(candidates)) {
    const children = await env.DB.prepare(`SELECT id, parent_id FROM tasks WHERE tenant_id = ? AND parent_id IN (${marks(part)})`).bind(tenantId, ...part).all<{ id: string; parent_id: string }>();
    for (const child of children.results) if (!gone.has(child.id)) kept.add(child.parent_id);
  }
  const epics = candidates.filter((id) => !kept.has(id));
  const sprints = [...new Set(results.map((row) => row.sprint_id).filter((id): id is string => Boolean(id)))];
  if (!tickets.length && !epics.length) return { tickets: 0, sprints: 0 };

  const removed = [...tickets, ...epics];
  const before = sprints.length ? await countSprints(env, tenantId, sprints) : 0;
  // One transaction, children first: dependencies, tickets, their epics, then the sprints nothing is left in.
  await env.DB.batch([
    ...chunks(removed).flatMap((part) => [
      env.DB.prepare(`DELETE FROM task_dependencies WHERE tenant_id = ? AND task_id IN (${marks(part)})`).bind(tenantId, ...part),
      env.DB.prepare(`DELETE FROM task_dependencies WHERE tenant_id = ? AND depends_on IN (${marks(part)})`).bind(tenantId, ...part),
      env.DB.prepare(`DELETE FROM task_claims WHERE tenant_id = ? AND task_id IN (${marks(part)})`).bind(tenantId, ...part),
    ]),
    ...chunks(tickets).map((part) => env.DB.prepare(`DELETE FROM tasks WHERE tenant_id = ? AND status = 'backlog' AND id IN (${marks(part)})`).bind(tenantId, ...part)),
    ...chunks(epics).map((part) => env.DB.prepare(`DELETE FROM tasks WHERE tenant_id = ? AND status = 'backlog' AND id IN (${marks(part)})`).bind(tenantId, ...part)),
    ...chunks(sprints).map((part) =>
      env.DB.prepare(
        `DELETE FROM sprints WHERE tenant_id = ? AND status = 'planned' AND created_by LIKE 'agent:%' AND id IN (${marks(part)})
           AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.tenant_id = sprints.tenant_id AND t.sprint_id = sprints.id)`,
      ).bind(tenantId, ...part),
    ),
  ]);
  return { tickets: tickets.length, sprints: before - (sprints.length ? await countSprints(env, tenantId, sprints) : 0) };
}

async function countSprints(env: Env, tenantId: string, ids: string[]): Promise<number> {
  let total = 0;
  for (const part of chunks(ids)) {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM sprints WHERE tenant_id = ? AND id IN (${marks(part)})`).bind(tenantId, ...part).first<{ n: number }>();
    total += Number(row?.n ?? 0);
  }
  return total;
}

export interface PlanTicket {
  id: string;
  kind: string;
  title: string;
  status: string;
  epicId: string | null;
  role: string | null;
  storyPoints: number | null;
  /** One checkable condition per entry. */
  acceptanceCriteria: string[];
  /** What has to be finished first; may lie outside the initiative. */
  dependsOn: { id: string; title: string }[];
  issueNumber: number | null;
}

export interface PlanView {
  epics: { id: string; title: string }[];
  /** In the order they run. */
  sprints: { id: string; name: string; goal: string | null; status: string; tickets: PlanTicket[] }[];
  /** Stories and tasks that lie in no sprint. */
  unplanned: PlanTicket[];
  /** What Ugur asked to change, oldest first. */
  changeRequests: { version: number; text: string; createdAt: number }[];
}

/** The plan Ugur reads before he approves: every sprint with its goal and tickets, criteria and dependencies. */
export async function planOf(env: Env, tenantId: string, initiativeId: string): Promise<PlanView> {
  const scope = [tenantId, initiativeId, tenantId, initiativeId] as const;
  const [tasks, dependencies, sprints, requests] = await Promise.all([
    env.DB.prepare(
      `SELECT t.id, t.kind, t.parent_id, t.title, t.status, t.role, t.story_points, t.acceptance_criteria, t.sprint_id, t.github_issue_number
         FROM tasks t WHERE t.tenant_id = ? AND ${OF_INITIATIVE} AND t.kind IN ('epic', 'story', 'task') ORDER BY t.created_at, t.rowid LIMIT 300`,
    ).bind(...scope).all<{ id: string; kind: string; parent_id: string | null; title: string; status: string; role: string | null; story_points: number | null; acceptance_criteria: string | null; sprint_id: string | null; github_issue_number: number | null }>(),
    env.DB.prepare(
      `SELECT d.task_id, d.depends_on, b.title FROM task_dependencies d
         JOIN tasks t ON t.tenant_id = d.tenant_id AND t.id = d.task_id
         JOIN tasks b ON b.tenant_id = d.tenant_id AND b.id = d.depends_on
        WHERE d.tenant_id = ? AND ${OF_INITIATIVE}`,
    ).bind(...scope).all<{ task_id: string; depends_on: string; title: string }>(),
    env.DB.prepare(
      `SELECT s.id, s.name, s.goal, s.status FROM sprints s
        WHERE s.tenant_id = ? AND EXISTS (SELECT 1 FROM tasks t WHERE t.tenant_id = s.tenant_id AND t.sprint_id = s.id AND ${OF_INITIATIVE})
        ORDER BY s.created_at, s.id`,
    ).bind(tenantId, initiativeId, tenantId, initiativeId).all<{ id: string; name: string; goal: string | null; status: string }>(),
    env.DB.prepare("SELECT version, content, created_at FROM planning_artifacts WHERE tenant_id = ? AND initiative_id = ? AND kind = ? ORDER BY version")
      .bind(tenantId, initiativeId, CHANGE_REQUEST).all<{ version: number; content: string; created_at: number }>(),
  ]);
  const epics = tasks.results.filter((row) => row.kind === "epic");
  const epicIds = new Set(epics.map((epic) => epic.id));
  const tickets = tasks.results.filter((row) => row.kind !== "epic");
  const ticket = (row: (typeof tickets)[number]): PlanTicket => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    status: row.status,
    epicId: row.parent_id && epicIds.has(row.parent_id) ? row.parent_id : null,
    role: row.role,
    storyPoints: row.story_points === null ? null : Number(row.story_points),
    acceptanceCriteria: (row.acceptance_criteria ?? "").split("\n").map((line) => line.trim()).filter(Boolean),
    dependsOn: dependencies.results.filter((entry) => entry.task_id === row.id).map((entry) => ({ id: entry.depends_on, title: entry.title })),
    issueNumber: row.github_issue_number === null ? null : Number(row.github_issue_number),
  });
  const sprintIds = new Set(sprints.results.map((sprint) => sprint.id));
  return {
    epics: epics.map((epic) => ({ id: epic.id, title: epic.title })),
    sprints: sprints.results.map((sprint) => ({ ...sprint, tickets: tickets.filter((row) => row.sprint_id === sprint.id).map(ticket) })),
    unplanned: tickets.filter((row) => !row.sprint_id || !sprintIds.has(row.sprint_id)).map(ticket),
    changeRequests: requests.results.map((row) => ({ version: Number(row.version), text: row.content, createdAt: Number(row.created_at) })),
  };
}

const PLANNING_STATE: Record<string, string> = {
  running: "Der Planer arbeitet gerade am Plan. Ändern lässt er sich erst wieder, wenn er auf Ugurs Freigabe wartet.",
  waiting_owner: "Die Planung wartet auf Ugur (Rückfragen oder ein Fehler); der Plan unten ist noch nicht fertig.",
  awaiting_acceptance: "Der Plan ist fertig und wartet auf Ugurs Freigabe. Bis dahin kann er überarbeitet werden.",
  done: "Ugur hat den Plan freigegeben; er wird umgesetzt. Überarbeiten lässt er sich nicht mehr: Was jetzt dazukommt, ist ein neues Ticket oder ein neues Vorhaben.",
  cancelled: "Die Planung wurde abgebrochen.",
};

const ticketLine = (ticket: PlanTicket) =>
  [
    `   - ${ticket.title}${ticket.storyPoints ? ` (${ticket.storyPoints} Punkte)` : ""}${ticket.dependsOn.length ? `, braucht: ${ticket.dependsOn.map((entry) => entry.title).join(", ")}` : ""}`,
    ...ticket.acceptanceCriteria.slice(0, 6).map((criterion) => `     · ${criterion.slice(0, 200)}`),
  ].join("\n");

/**
 * What the planner knows in a conversation with Ugur about an initiative's plan: the wish, where the planning stands
 * and the plan as Ugur sees it. Null when the conversation is none: the task is no initiative, or the thread is a
 * step of the workflow, which gets its own prompt (workflow/steps.ts).
 */
export async function planConversation(env: Env, tenantId: string, taskId: string, threadId: string, reviseTool: string): Promise<string | null> {
  const initiative = await env.DB.prepare(
    `SELECT t.title, t.description,
            (SELECT r.status FROM workflow_runs r WHERE r.tenant_id = t.tenant_id AND r.task_id = t.id AND r.kind = 'planning' ORDER BY r.updated_at DESC LIMIT 1) AS planning
       FROM tasks t WHERE t.tenant_id = ? AND t.id = ? AND t.kind = 'initiative'
        AND NOT EXISTS (SELECT 1 FROM workflow_steps s WHERE s.tenant_id = t.tenant_id AND s.thread_id = ?)`,
  ).bind(tenantId, taskId, threadId).first<{ title: string; description: string | null; planning: string | null }>();
  if (!initiative) return null;
  const plan = await planOf(env, tenantId, taskId);
  const sprints = plan.sprints.map((sprint, index) => `${index + 1}. ${sprint.name} (${sprint.status}). Ziel: ${sprint.goal ?? "keines"}\n${sprint.tickets.map(ticketLine).join("\n")}`);
  return [
    "",
    `Dies ist ein Gespräch mit Ugur über den Plan des Vorhabens „${initiative.title}“, kein Planungsschritt: Antworte ihm direkt in normalem Text, auch wenn dein Auftrag oben anderes nennt.`,
    `Stand: ${PLANNING_STATE[initiative.planning ?? ""] ?? "Für dieses Vorhaben läuft keine Planung."}`,
    `Ugurs Wunsch:\n${(initiative.description ?? initiative.title).slice(0, 2_000)}`,
    sprints.length ? `Der Plan, wie Ugur ihn im Office sieht (Sprints in der Reihenfolge, in der sie laufen):\n${sprints.join("\n")}` : "Der Plan hat noch keine Sprints.",
    plan.unplanned.length ? `In keinem Sprint:\n${plan.unplanned.map(ticketLine).join("\n")}` : "",
    plan.changeRequests.length ? `Was Ugur schon ändern ließ:\n${plan.changeRequests.map((request) => `${request.version}. ${request.text.slice(0, 600)}`).join("\n")}` : "",
    `Erkläre den Plan, beantworte Fragen dazu und zeig Varianten mit ihren Folgen. Tickets und Sprints legst du in diesem Gespräch nicht selbst an und änderst sie nicht. Will Ugur etwas am Plan ändern und wartet der Plan auf seine Freigabe, fasse zusammen, was sich ändern soll, und rufe ${reviseTool} damit auf: Der Planungsschritt läuft dann neu und ersetzt den Entwurf, nichts entsteht doppelt. Rufe ${reviseTool} erst auf, wenn klar ist, was er will; im Zweifel frag nach. Freigeben kann nur Ugur selbst, beim Vorhaben im Office.`,
  ].filter((part, index) => index === 0 || part).join("\n\n").slice(0, 14_000);
}
