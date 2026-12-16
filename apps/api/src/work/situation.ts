import type { Env } from "../env.ts";
import { incidentText, openIncidents } from "../environments/incidents.ts";
import type { TargetKind } from "./choices.ts";
import { listProjectPolicies } from "../policy/engine.ts";
import { blockedProjects } from "../plugins/readiness.ts";
import { onTicket } from "../workflow/flows.ts";
import { areaConflict, budgetBlock, capacityBlock, parseAreas, stops } from "./limits.ts";
import { heldByDev, idleReason, isWaitCode, projectWait, type TicketHold, type TicketWait, ticketWait, wait, type WaitReason } from "./reason.ts";

/**
 * The situation (flow-plan.md, K3): what is due in each project and in the firm, computed by the platform from its own
 * tables, without a model and without tokens. Agents read it with the tool `situation` and turn it into a choice for
 * Ugur; the office shows its first steps as "Jetzt dran". The order of `next` is the platform's recommendation: what
 * waits for Ugur first, then what he can start, then what is missing.
 *
 * It also says why something stands still (platform masterplan, R3; reason.ts): one reason per project, per ticket that
 * does not run, and one for whoever is free.
 */

/** What a next step does; the office runs most of them with one click (K4). */
export const NEXT_KINDS = ["answer_questions", "accept", "approvals", "unblock", "start_sprint", "start_task", "goal", "autonomy", "plan"] as const;
export type NextKind = (typeof NEXT_KINDS)[number];

export interface NextStep {
  kind: NextKind;
  /** Short, in Ugur's words, with the project's name. */
  label: string;
  /** Why it is due, or what happens when Ugur picks it. */
  detail?: string;
  projectId: string;
  /** The ticket, initiative or sprint it is about. */
  targetId?: string;
  /** What targetId names, so that the office opens the right place. */
  on?: TargetKind;
  /** For a flow that is stuck (not one that is finished): why it waits, as the flow wrote it. */
  stuck?: string;
}

export interface ProjectSituation {
  id: string;
  name: string;
  autonomy: string;
  /** The autopilot takes the next step itself (ADR 0067); paused when its circuit breaker tripped. */
  autopilot: "on" | "off" | "paused";
  hasGoal: boolean;
  tasks: Record<string, number>;
  activeSprint: { id: string; name: string; goal: string | null } | null;
  waitingForOwner: number;
  next: NextStep[];
  /** Why the project stands still; null while somebody works in it. */
  waiting: WaitReason | null;
  /** A capability nothing moves without has no usable connection (structure plan S6); the autopilot takes no step then. */
  blocked: WaitReason | null;
  /** A dev environment that does not run: the project merges only its repair until it does (structure plan SD8). */
  incident: { app: string; text: string; taskId: string | null; taskKey: string | null; logUrl: string | null; since: number } | null;
  /** Its tickets that do not run, each with its reason; at most twenty. */
  waits: TicketWait[];
}

export interface Situation {
  scope: string;
  projects: ProjectSituation[];
  /** Machines that are online; the cloud is always there. */
  machinesOnline: number;
  /** The most important steps across the scope, at most five, the first is the recommendation. */
  next: NextStep[];
  /** Why whoever is free has no work, over all projects of the scope. */
  idle: WaitReason;
}

const MAX_NEXT = 5;
const ACCEPT: Record<string, string> = { planning: "Plan freigeben", delivery: "Ticket abnehmen", quick: "Schnellauftrag abnehmen", review: "Rückblick annehmen", onboarding: "Ziel freigeben" };
const WAITING: Record<string, string> = { planning: "Planung", delivery: "Lieferung", quick: "Schnellauftrag", review: "Rückblick", onboarding: "Ziel", "ci-failure": "Untersuchung der CI", upkeep: "Pflege" };

interface Rows {
  projects: { id: string; name: string; goal_at: number | null; repo: string | null }[];
  counts: { project_id: string; status: string; n: number }[];
  tasks: { id: string; project_id: string; title: string; status: string; sprint_id: string | null; role: string | null; areas?: string | null }[];
  questions: { initiative_id: string; project_id: string; title: string; n: number }[];
  workflows: { task_id: string; project_id: string; title: string; kind: string; status: string; note?: string | null }[];
  approvals: { project_id: string; n: number }[];
  sprints: { id: string; project_id: string; name: string; goal: string | null; status: string }[];
  /** Projects in which an initiative is being planned, drafted or reviewed right now. */
  planning: { project_id: string; n: number }[];
  /** Flows that run; `parked` is the reason of one that waits for a machine or a plan (workflow/waits.ts). */
  /** awaiting: the flow's step waits for Ugur's approval; nobody works on it meanwhile (07.12.2026). */
  running?: { task_id: string; project_id: string; title: string; kind: string; parked: string | null; parked_cause?: string | null; awaiting?: number }[];
  /** Ready tickets with a dependency that is not done, and that dependency. */
  held?: { task_id: string; project_id: string; title: string; status: string }[];
}

async function read(env: Env, tenantId: string, projectId: string): Promise<Rows> {
  const scoped = (column: string) => `(? = '' OR ${column} = ?)`;
  const bind = [tenantId, projectId, projectId];
  const [projects, counts, tasks, questions, workflows, approvals, sprints, planning, running, held] = await Promise.all([
    env.DB.prepare(`SELECT id, name, goal_at, repo FROM projects WHERE tenant_id = ? AND status = 'active' AND ${scoped("id")} ORDER BY name`).bind(...bind).all<Rows["projects"][number]>(),
    env.DB.prepare(`SELECT project_id, status, COUNT(*) AS n FROM tasks WHERE tenant_id = ? AND kind IN ('task', 'story') AND status <> 'done' AND ${scoped("project_id")} GROUP BY project_id, status`)
      .bind(...bind).all<Rows["counts"][number]>(),
    env.DB.prepare(
      `SELECT id, project_id, title, status, sprint_id, role, areas FROM tasks WHERE tenant_id = ? AND kind IN ('task', 'story') AND status IN ('ready', 'blocked') AND ${scoped("project_id")}
        ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, created_at LIMIT 60`,
    ).bind(...bind).all<Rows["tasks"][number]>(),
    env.DB.prepare(
      `SELECT q.initiative_id, t.project_id, t.title, COUNT(*) AS n FROM owner_questions q JOIN tasks t ON t.tenant_id = q.tenant_id AND t.id = q.initiative_id
        WHERE q.tenant_id = ? AND q.answer IS NULL AND ${scoped("t.project_id")} GROUP BY q.initiative_id, t.project_id, t.title ORDER BY MIN(q.created_at)`,
    ).bind(...bind).all<Rows["questions"][number]>(),
    env.DB.prepare(
      `SELECT w.task_id, t.project_id, t.title, w.kind, w.status, w.note FROM workflow_runs w JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
        WHERE w.tenant_id = ? AND w.status IN ('waiting_owner', 'awaiting_acceptance') AND ${scoped("t.project_id")} ORDER BY w.updated_at LIMIT 30`,
    ).bind(...bind).all<Rows["workflows"][number]>(),
    env.DB.prepare(
      `SELECT t.project_id, COUNT(*) AS n FROM workflow_steps s JOIN workflow_runs w ON w.tenant_id = s.tenant_id AND w.id = s.run_id JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
        WHERE s.tenant_id = ? AND s.status = 'waiting_approval' AND ${scoped("t.project_id")} GROUP BY t.project_id`,
    ).bind(...bind).all<Rows["approvals"][number]>(),
    env.DB.prepare(`SELECT id, project_id, name, goal, status FROM sprints WHERE tenant_id = ? AND status IN ('planned', 'active') AND ${scoped("project_id")} ORDER BY created_at`)
      .bind(...bind).all<Rows["sprints"][number]>(),
    env.DB.prepare(
      `SELECT t.project_id, COUNT(*) AS n FROM workflow_runs w JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
        WHERE w.tenant_id = ? AND t.kind = 'initiative' AND w.status IN ('running', 'waiting_owner', 'awaiting_acceptance') AND ${scoped("t.project_id")} GROUP BY t.project_id`,
    ).bind(...bind).all<Rows["planning"][number]>(),
    env.DB.prepare(
      `SELECT w.task_id, t.project_id, t.title, w.kind, (SELECT x.reason FROM workflow_waits x WHERE x.tenant_id = w.tenant_id AND x.run_id = w.id) AS parked,
              (SELECT x.cause FROM workflow_waits x WHERE x.tenant_id = w.tenant_id AND x.run_id = w.id) AS parked_cause,
              (SELECT COUNT(*) FROM workflow_steps a WHERE a.tenant_id = w.tenant_id AND a.run_id = w.id AND a.status = 'waiting_approval') AS awaiting
         FROM workflow_runs w JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
        WHERE w.tenant_id = ? AND w.status = 'running' AND ${scoped("t.project_id")} ORDER BY w.updated_at LIMIT 100`,
    ).bind(...bind).all<NonNullable<Rows["running"]>[number]>(),
    env.DB.prepare(
      `SELECT d.task_id, t.project_id, b.title, b.status FROM task_dependencies d
         JOIN tasks t ON t.tenant_id = d.tenant_id AND t.id = d.task_id
         JOIN tasks b ON b.tenant_id = d.tenant_id AND b.id = d.depends_on
        WHERE d.tenant_id = ? AND t.status = 'ready' AND b.status <> 'done' AND ${scoped("t.project_id")} LIMIT 100`,
    ).bind(...bind).all<NonNullable<Rows["held"]>[number]>(),
  ]);
  return {
    projects: projects.results,
    counts: counts.results,
    tasks: tasks.results,
    questions: questions.results,
    workflows: workflows.results,
    approvals: approvals.results,
    sprints: sprints.results,
    planning: planning.results,
    running: running.results,
    held: held.results,
  };
}

const STUCK_LENGTH = 400;

/** A flow's note, on one line and short enough for a card; undefined when there is none. */
function shorten(note: string | null | undefined): string | undefined {
  const line = note?.replace(/\s+/g, " ").trim();
  if (!line) return undefined;
  return line.length > STUCK_LENGTH ? `${line.slice(0, STUCK_LENGTH - 1)}…` : line;
}

/** The steps of one project, most urgent first. Pure, so the order is tested without a database. */
export function nextSteps(project: { id: string; name: string; autonomy: string; hasGoal: boolean }, rows: Omit<Rows, "projects" | "counts">, counts: Record<string, number>): NextStep[] {
  const mine = <T extends { project_id: string }>(list: T[]) => list.filter((row) => row.project_id === project.id);
  const at = `in „${project.name}“`;
  const steps: NextStep[] = [];
  const flows = mine(rows.workflows);
  const asked = new Set<string>();
  for (const question of mine(rows.questions)) {
    asked.add(question.initiative_id);
    const goal = flows.some((flow) => flow.task_id === question.initiative_id && flow.kind === "onboarding");
    steps.push({
      kind: "answer_questions",
      label: `${question.n} ${question.n === 1 ? "Rückfrage" : "Rückfragen"} zu „${question.title}“ beantworten`,
      detail: goal ? "Das Ziel wartet auf deine Antworten; danach schreibt der Product Owner weiter." : "Die Planung wartet auf deine Antworten; danach plant das Team weiter.",
      projectId: project.id,
      targetId: question.initiative_id,
      on: goal ? "goal" : "initiative",
    });
  }
  // A flow that waits for answers is already the step above: it is not offered twice.
  // A ticket held because dev does not run waits for the repair, not for Ugur: it is no step of his (reason.ts).
  for (const workflow of flows.filter((flow) => !asked.has(flow.task_id) && !(flow.status === "awaiting_acceptance" && heldByDev(flow.note)))) {
    const label = workflow.status === "awaiting_acceptance" ? `${ACCEPT[workflow.kind] ?? "Abnehmen"}: „${workflow.title}“` : `${WAITING[workflow.kind] ?? "Ablauf"} „${workflow.title}“ wartet auf dich`;
    // The flow's own note says why it stopped; that is what Ugur needs to decide, not that it stopped.
    const stuck = workflow.status === "waiting_owner" ? shorten(workflow.note) : undefined;
    const on: TargetKind = onTicket(workflow.kind) ? "ticket" : workflow.kind === "onboarding" ? "goal" : "initiative";
    // A finished ticket waits for the merge, and its note says why the platform did not merge it itself (structure plan, S1).
    const finished = on === "ticket" ? shorten(workflow.note) ?? "Wartet auf deinen Merge; danach geht es von selbst weiter." : "Fertig und wartet auf dein Okay; danach geht es von selbst weiter.";
    const detail = workflow.status === "awaiting_acceptance" ? finished : stuck ?? "Hängt an einer Entscheidung oder einem Fehler; du siehst, woran.";
    steps.push({ kind: "accept", label, detail, projectId: project.id, targetId: workflow.task_id, on, ...(stuck ? { stuck } : {}) });
  }
  const approvals = mine(rows.approvals)[0]?.n ?? 0;
  if (approvals) steps.push({ kind: "approvals", label: `${approvals} ${approvals === 1 ? "Freigabe" : "Freigaben"} ${at} erteilen`, detail: "Agenten warten mit einem Commit, Pull Request oder Deploy auf dich.", projectId: project.id });
  for (const task of mine(rows.tasks).filter((row) => row.status === "blocked").slice(0, 2)) {
    steps.push({ kind: "unblock", label: `Blockiertes Ticket „${task.title}“ klären`, detail: "Steht still, bis jemand den Grund behebt oder das Ticket freigibt.", projectId: project.id, targetId: task.id, on: "ticket" });
  }
  const sprints = mine(rows.sprints);
  const active = sprints.find((sprint) => sprint.status === "active");
  const planned = sprints.find((sprint) => sprint.status === "planned");
  const busy = (counts.in_progress ?? 0) + (counts.review ?? 0) + (counts.qa ?? 0) > 0;
  if (!active && planned) steps.push({ kind: "start_sprint", label: `Sprint „${planned.goal ?? planned.name}“ ${at} starten`, detail: "Der nächste geplante Sprint; seine Tickets laufen dann nacheinander oder nebeneinander los.", projectId: project.id, targetId: planned.id, on: "sprint" });
  const ready = mine(rows.tasks).find((task) => task.status === "ready" && (!task.sprint_id || task.sprint_id === active?.id));
  if (ready && !busy) steps.push({ kind: "start_task", label: `Ticket „${ready.title}“ starten`, detail: `Das Team liefert es: ${ready.role === "devops" ? "DevOps" : "Entwickler"} setzt um, Reviewer prüft; auf deinem Rechner, sonst in der Cloud.`, projectId: project.id, targetId: ready.id, on: "ticket" });
  if (!project.hasGoal) steps.push({ kind: "goal", label: `Ziel (PRODUCT.md) für „${project.name}“ erarbeiten`, detail: "Der Product Owner schreibt Ziel und Bestandsaufnahme; du gibst es per Pull Request frei. Danach plant das Team darauf.", projectId: project.id });
  if (project.autonomy === "manual") steps.push({ kind: "autonomy", label: `Betriebsart ${at} wählen (Stufe Manuell: alles wartet auf dich)`, detail: "„Begleitet“: Das Team arbeitet bis zum Pull Request, du mergst. „Selbstständig“: Es mergt nach bestandener QA selbst. Release und CI fragen immer.", projectId: project.id });
  // An initiative in planning is something planned: a second one beside it would plan the same project twice.
  const planning = (mine(rows.planning ?? [])[0]?.n ?? 0) > 0;
  if (!busy && !active && !planned && !ready && !planning) steps.push({ kind: "plan", label: `Neues Vorhaben für „${project.name}“ planen`, detail: "Nichts läuft und nichts ist geplant; du beschreibst den Wunsch, das Team plant Sprints und Tickets.", projectId: project.id });
  return steps;
}

const autopilotOf = (row: { paused_at: number | null } | undefined): ProjectSituation["autopilot"] => (!row ? "off" : row.paused_at === null ? "on" : "paused");

const MAX_WAITS = 20;
/** For how many ready tickets the limits are asked (a few queries each). */
const MAX_HOLDS = 6;

/**
 * The tickets of one project that do not run, each with its reason (reason.ts): what waits for Ugur, what is parked,
 * and the ready tickets of the active sprint (or without a sprint). Pure. `holds` says, by ticket, what work/limits.ts
 * has against one that could start.
 */
export function ticketWaits(projectId: string, rows: Pick<Rows, "tasks" | "workflows" | "sprints" | "running" | "held">, project: WaitReason | null, holds: ReadonlyMap<string, TicketHold> = new Map()): TicketWait[] {
  const mine = <T extends { project_id: string }>(list: T[] | undefined) => (list ?? []).filter((row) => row.project_id === projectId);
  const active = mine(rows.sprints).find((sprint) => sprint.status === "active");
  const out: TicketWait[] = [];
  const seen = new Set<string>();
  const around = { project, hold: null };
  const add = (entry: TicketWait | null) => {
    if (!entry || seen.has(entry.taskId)) return;
    seen.add(entry.taskId);
    out.push(entry);
  };
  for (const flow of mine(rows.workflows).filter((row) => onTicket(row.kind))) {
    add(ticketWait({ id: flow.task_id, title: flow.title, projectId, status: "", flow: { status: flow.status, note: flow.note ?? null, parked: null }, heldBy: null }, around));
  }
  for (const flow of mine(rows.running).filter((row) => row.parked && onTicket(row.kind))) {
    add(ticketWait({ id: flow.task_id, title: flow.title, projectId, status: "", flow: { status: "running", note: null, parked: flow.parked, parkedCause: flow.parked_cause ?? null }, heldBy: null }, around));
  }
  const runs = new Set(mine(rows.running).map((row) => row.task_id));
  for (const task of mine(rows.tasks).filter((row) => !runs.has(row.id) &&(row.status === "blocked" || !row.sprint_id || row.sprint_id === active?.id))) {
    const heldBy = mine(rows.held).find((row) => row.task_id === task.id) ?? null;
    add(ticketWait({ id: task.id, title: task.title, projectId, status: task.status, flow: null, heldBy: heldBy ? { title: heldBy.title, status: heldBy.status } : null }, { project, hold: holds.get(task.id) ?? null }));
  }
  return out.slice(0, MAX_WAITS);
}

/** The order across projects: what waits for Ugur before what he can start, before what is missing. */
const RANK: Record<NextKind, number> = { answer_questions: 0, accept: 1, approvals: 2, unblock: 3, start_sprint: 4, start_task: 5, goal: 6, autonomy: 7, plan: 8 };

export async function situationOf(env: Env, tenantId: string, projectId = ""): Promise<Situation> {
  const rows = await read(env, tenantId, projectId);
  const [policies, machines, pilots, blocked, incidents] = await Promise.all([
    listProjectPolicies(env.DB, tenantId),
    env.DB.prepare("SELECT COUNT(*) AS n FROM execution_nodes WHERE tenant_id = ? AND status = 'online'").bind(tenantId).first<{ n: number }>(),
    env.DB.prepare("SELECT project_id, paused_at, paused_reason, last_reason, last_note FROM project_autopilot WHERE tenant_id = ? AND enabled = 1")
      .bind(tenantId).all<{ project_id: string; paused_at: number | null; paused_reason: string | null; last_reason: string | null; last_note: string | null }>(),
    // What nothing moves without (plugins/registry.ts). A failure to read it blocks nothing: the reasons below still hold.
    blockedProjects(env, tenantId, rows.projects).catch((error: unknown) => {
      console.error("[situation] connections not read", error instanceof Error ? error.message : error);
      return new Map<string, { code: "connection" | "no_binding"; text: string }>();
    }),
    openIncidents(env, tenantId, projectId),
  ]);
  // A ready ticket of an active sprint that could start and did not: the owner's limit, his budget or a running ticket
  // in the same areas says why, the checks of startDelivery (work/limits.ts). Asked for a few such tickets only.
  const activeSprints = new Set(rows.sprints.filter((sprint) => sprint.status === "active").map((sprint) => sprint.id));
  const startable = rows.tasks
    .filter((task) => task.status === "ready" && task.sprint_id && activeSprints.has(task.sprint_id) && !(rows.held ?? []).some((row) => row.task_id === task.id))
    .slice(0, MAX_HOLDS);
  const holds = new Map<string, TicketHold>();
  await Promise.all(
    startable.map(async (task) => {
      const areas = parseAreas(task.areas);
      const full = (await capacityBlock(env, tenantId, task.project_id, areas)) ?? stops(await budgetBlock(env, tenantId, task.project_id, task.id))?.message;
      if (full) return void holds.set(task.id, { code: "quota", text: full });
      const overlap = await areaConflict(env, tenantId, task.project_id, areas);
      if (overlap) holds.set(task.id, { code: "dependency", text: overlap });
    }),
  ).catch((error: unknown) => console.error("[situation] limits not read", error instanceof Error ? error.message : error));
  const projects = rows.projects.map((row): ProjectSituation => {
    const counts = Object.fromEntries(rows.counts.filter((count) => count.project_id === row.id).map((count) => [count.status, Number(count.n)]));
    const autonomy = policies.find((policy) => policy.projectId === row.id)?.level ?? "manual";
    const active = rows.sprints.find((sprint) => sprint.project_id === row.id && sprint.status === "active");
    const next = nextSteps({ id: row.id, name: row.name, autonomy, hasGoal: row.goal_at !== null }, rows, counts);
    const pilot = pilots.results.find((entry) => entry.project_id === row.id);
    const flows = (rows.running ?? []).filter((flow) => flow.project_id === row.id);
    const problem = blocked.get(row.id) ?? null;
    const parked = flows.find((flow) => flow.parked);
    const incident = incidents.find((entry) => entry.projectId === row.id) ?? null;
    const waiting = projectWait({
      id: row.id,
      name: row.name,
      hasGoal: row.goal_at !== null,
      steps: next,
      // A flow that waits for a machine or for Ugur's approval is not at work: the project then says why it stands.
      working: flows.filter((flow) => !flow.parked && !Number(flow.awaiting ?? 0)).length,
      parked: parked?.parked ?? null,
      parkedCause: parked?.parked_cause ?? null,
      blocked: problem,
      autopilot: autopilotOf(pilot),
      pausedReason: pilot?.paused_reason ?? null,
      lastReason: isWaitCode(pilot?.last_reason) ? pilot.last_reason : null,
      lastNote: pilot?.last_note ?? null,
    });
    return {
      id: row.id,
      name: row.name,
      autonomy,
      autopilot: autopilotOf(pilot),
      hasGoal: row.goal_at !== null,
      tasks: counts,
      activeSprint: active ? { id: active.id, name: active.name, goal: active.goal } : null,
      waitingForOwner: next.filter((step) => RANK[step.kind] <= RANK.approvals).length,
      next,
      waiting,
      blocked: problem ? wait(problem.code, problem.text, { projectId: row.id }) : null,
      incident: incident ? { app: incident.app, text: incidentText(incident), taskId: incident.taskId, taskKey: incident.taskKey, logUrl: incident.logUrl, since: incident.openedAt } : null,
      waits: ticketWaits(row.id, rows, waiting, holds),
    };
  });
  // One step per project first, so that no project hides the others; then the rest, by rank.
  const firsts = projects.flatMap((project) => project.next.slice(0, 1));
  const rest = projects.flatMap((project) => project.next.slice(1));
  const byRank = (a: NextStep, b: NextStep) => RANK[a.kind] - RANK[b.kind];
  return {
    scope: projectId || "alle Projekte",
    projects,
    machinesOnline: Number(machines?.n ?? 0),
    next: [...firsts.sort(byRank), ...rest.sort(byRank)].slice(0, MAX_NEXT),
    idle: idleReason(projects),
  };
}
