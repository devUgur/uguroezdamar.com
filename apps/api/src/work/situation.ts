import type { Env } from "../env.ts";
import { listProjectPolicies } from "../policy/engine.ts";

/**
 * The situation (flow-plan.md, K3): what is due in each project and in the firm, computed by the platform from its own
 * tables, without a model and without tokens. Agents read it with the tool `situation` and turn it into a choice for
 * Ugur; the office shows its first steps as "Jetzt dran". The order of `next` is the platform's recommendation: what
 * waits for Ugur first, then what he can start, then what is missing.
 */

/** What a next step does; the office runs most of them with one click (K4). */
export type NextKind = "answer_questions" | "accept" | "approvals" | "unblock" | "start_sprint" | "start_task" | "goal" | "autonomy" | "plan";

export interface NextStep {
  kind: NextKind;
  /** Short, in Ugur's words, with the project's name. */
  label: string;
  projectId: string;
  /** The ticket, initiative or sprint it is about. */
  targetId?: string;
}

export interface ProjectSituation {
  id: string;
  name: string;
  autonomy: string;
  hasGoal: boolean;
  tasks: Record<string, number>;
  activeSprint: { id: string; name: string; goal: string | null } | null;
  waitingForOwner: number;
  next: NextStep[];
}

export interface Situation {
  scope: string;
  projects: ProjectSituation[];
  /** Machines that are online; the cloud is always there. */
  machinesOnline: number;
  /** The most important steps across the scope, at most five, the first is the recommendation. */
  next: NextStep[];
}

const MAX_NEXT = 5;
const ACCEPT: Record<string, string> = { planning: "Plan freigeben", delivery: "Ticket abnehmen", review: "Rückblick annehmen", onboarding: "Ziel freigeben" };
const WAITING: Record<string, string> = { planning: "Planung", delivery: "Lieferung", review: "Rückblick", onboarding: "Ziel" };

interface Rows {
  projects: { id: string; name: string; goal_at: number | null }[];
  counts: { project_id: string; status: string; n: number }[];
  tasks: { id: string; project_id: string; title: string; status: string; sprint_id: string | null }[];
  questions: { initiative_id: string; project_id: string; title: string; n: number }[];
  workflows: { task_id: string; project_id: string; title: string; kind: string; status: string }[];
  approvals: { project_id: string; n: number }[];
  sprints: { id: string; project_id: string; name: string; goal: string | null; status: string }[];
}

async function read(env: Env, tenantId: string, projectId: string): Promise<Rows> {
  const scoped = (column: string) => `(? = '' OR ${column} = ?)`;
  const bind = [tenantId, projectId, projectId];
  const [projects, counts, tasks, questions, workflows, approvals, sprints] = await Promise.all([
    env.DB.prepare(`SELECT id, name, goal_at FROM projects WHERE tenant_id = ? AND status = 'active' AND ${scoped("id")} ORDER BY name`).bind(...bind).all<Rows["projects"][number]>(),
    env.DB.prepare(`SELECT project_id, status, COUNT(*) AS n FROM tasks WHERE tenant_id = ? AND kind IN ('task', 'story') AND status <> 'done' AND ${scoped("project_id")} GROUP BY project_id, status`)
      .bind(...bind).all<Rows["counts"][number]>(),
    env.DB.prepare(
      `SELECT id, project_id, title, status, sprint_id FROM tasks WHERE tenant_id = ? AND kind IN ('task', 'story') AND status IN ('ready', 'blocked') AND ${scoped("project_id")}
        ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, created_at LIMIT 60`,
    ).bind(...bind).all<Rows["tasks"][number]>(),
    env.DB.prepare(
      `SELECT q.initiative_id, t.project_id, t.title, COUNT(*) AS n FROM owner_questions q JOIN tasks t ON t.tenant_id = q.tenant_id AND t.id = q.initiative_id
        WHERE q.tenant_id = ? AND q.answer IS NULL AND ${scoped("t.project_id")} GROUP BY q.initiative_id, t.project_id, t.title ORDER BY MIN(q.created_at)`,
    ).bind(...bind).all<Rows["questions"][number]>(),
    env.DB.prepare(
      `SELECT w.task_id, t.project_id, t.title, w.kind, w.status FROM workflow_runs w JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
        WHERE w.tenant_id = ? AND w.status IN ('waiting_owner', 'awaiting_acceptance') AND ${scoped("t.project_id")} ORDER BY w.updated_at LIMIT 30`,
    ).bind(...bind).all<Rows["workflows"][number]>(),
    env.DB.prepare(
      `SELECT t.project_id, COUNT(*) AS n FROM workflow_steps s JOIN workflow_runs w ON w.tenant_id = s.tenant_id AND w.id = s.run_id JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
        WHERE s.tenant_id = ? AND s.status = 'waiting_approval' AND ${scoped("t.project_id")} GROUP BY t.project_id`,
    ).bind(...bind).all<Rows["approvals"][number]>(),
    env.DB.prepare(`SELECT id, project_id, name, goal, status FROM sprints WHERE tenant_id = ? AND status IN ('planned', 'active') AND ${scoped("project_id")} ORDER BY created_at`)
      .bind(...bind).all<Rows["sprints"][number]>(),
  ]);
  return {
    projects: projects.results,
    counts: counts.results,
    tasks: tasks.results,
    questions: questions.results,
    workflows: workflows.results,
    approvals: approvals.results,
    sprints: sprints.results,
  };
}

/** The steps of one project, most urgent first. Pure, so the order is tested without a database. */
export function nextSteps(project: { id: string; name: string; autonomy: string; hasGoal: boolean }, rows: Omit<Rows, "projects" | "counts">, counts: Record<string, number>): NextStep[] {
  const mine = <T extends { project_id: string }>(list: T[]) => list.filter((row) => row.project_id === project.id);
  const at = `in „${project.name}“`;
  const steps: NextStep[] = [];
  for (const question of mine(rows.questions)) {
    steps.push({ kind: "answer_questions", label: `${question.n} ${question.n === 1 ? "Rückfrage" : "Rückfragen"} zu „${question.title}“ beantworten`, projectId: project.id, targetId: question.initiative_id });
  }
  for (const workflow of mine(rows.workflows)) {
    const label = workflow.status === "awaiting_acceptance" ? `${ACCEPT[workflow.kind] ?? "Abnehmen"}: „${workflow.title}“` : `${WAITING[workflow.kind] ?? "Ablauf"} „${workflow.title}“ wartet auf dich`;
    steps.push({ kind: "accept", label, projectId: project.id, targetId: workflow.task_id });
  }
  const approvals = mine(rows.approvals)[0]?.n ?? 0;
  if (approvals) steps.push({ kind: "approvals", label: `${approvals} ${approvals === 1 ? "Freigabe" : "Freigaben"} ${at} erteilen`, projectId: project.id });
  for (const task of mine(rows.tasks).filter((row) => row.status === "blocked").slice(0, 2)) {
    steps.push({ kind: "unblock", label: `Blockiertes Ticket „${task.title}“ klären`, projectId: project.id, targetId: task.id });
  }
  const sprints = mine(rows.sprints);
  const active = sprints.find((sprint) => sprint.status === "active");
  const planned = sprints.find((sprint) => sprint.status === "planned");
  const busy = (counts.in_progress ?? 0) + (counts.review ?? 0) + (counts.qa ?? 0) > 0;
  if (!active && planned) steps.push({ kind: "start_sprint", label: `Sprint „${planned.goal ?? planned.name}“ ${at} starten`, projectId: project.id, targetId: planned.id });
  const ready = mine(rows.tasks).find((task) => task.status === "ready" && (!task.sprint_id || task.sprint_id === active?.id));
  if (ready && !busy) steps.push({ kind: "start_task", label: `Ticket „${ready.title}“ starten`, projectId: project.id, targetId: ready.id });
  if (!project.hasGoal) steps.push({ kind: "goal", label: `Ziel (PRODUCT.md) für „${project.name}“ erarbeiten`, projectId: project.id });
  if (project.autonomy === "manual") steps.push({ kind: "autonomy", label: `Autonomie ${at} heben (steht auf Manuell, alles wartet auf dich)`, projectId: project.id });
  if (!busy && !active && !planned && !ready) steps.push({ kind: "plan", label: `Neues Vorhaben für „${project.name}“ planen`, projectId: project.id });
  return steps;
}

/** The order across projects: what waits for Ugur before what he can start, before what is missing. */
const RANK: Record<NextKind, number> = { answer_questions: 0, accept: 1, approvals: 2, unblock: 3, start_sprint: 4, start_task: 5, goal: 6, autonomy: 7, plan: 8 };

export async function situationOf(env: Env, tenantId: string, projectId = ""): Promise<Situation> {
  const [rows, policies, machines] = await Promise.all([
    read(env, tenantId, projectId),
    listProjectPolicies(env.DB, tenantId),
    env.DB.prepare("SELECT COUNT(*) AS n FROM execution_nodes WHERE tenant_id = ? AND status = 'online'").bind(tenantId).first<{ n: number }>(),
  ]);
  const projects = rows.projects.map((row): ProjectSituation => {
    const counts = Object.fromEntries(rows.counts.filter((count) => count.project_id === row.id).map((count) => [count.status, Number(count.n)]));
    const autonomy = policies.find((policy) => policy.projectId === row.id)?.level ?? "manual";
    const active = rows.sprints.find((sprint) => sprint.project_id === row.id && sprint.status === "active");
    const next = nextSteps({ id: row.id, name: row.name, autonomy, hasGoal: row.goal_at !== null }, rows, counts);
    return {
      id: row.id,
      name: row.name,
      autonomy,
      hasGoal: row.goal_at !== null,
      tasks: counts,
      activeSprint: active ? { id: active.id, name: active.name, goal: active.goal } : null,
      waitingForOwner: next.filter((step) => RANK[step.kind] <= RANK.approvals).length,
      next,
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
  };
}
