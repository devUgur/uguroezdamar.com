import type { Env } from "../env.ts";
import { openIncidents } from "../environments/incidents.ts";
import { blockedProjects } from "../plugins/readiness.ts";
import { ciJudge } from "../trace/ci.ts";
import { ruleProject } from "../trace/policy.ts";
import { withinHours } from "../usage/plan-gate.ts";
import { planPolicy } from "../usage/plan-policy.ts";
import { startReport, workflowCaller } from "../workflow/engine.ts";
import { FLOW_DEFINITIONS, type FlowDefinition } from "../workflow/flows.ts";
import { budgetBlock } from "./limits.ts";
import { createTask } from "./tasks.ts";
import { upkeepFacts } from "./upkeep-facts.ts";

/**
 * Flows that start by themselves (efficiency plan E18, ADR 0081). What starts a flow stands in its FLOW.md (`start`);
 * this file compares what is with what should be, so it is safe to call after every event and with the clock: a second
 * call with the same state starts nothing, and an event whose start failed is made up by the next call.
 *
 * Every start is one line in flow_starts, unique per cause. A flow starts again only when nothing of its last start is
 * open: neither its report nor a ticket the platform filed from it as ready.
 */
export interface StartedFlow {
  projectId: string;
  flow: string;
  taskId: string;
}

type SelfStarting = FlowDefinition & { start: NonNullable<FlowDefinition["start"]> };

export const SELF_STARTING: readonly SelfStarting[] = Object.values(FLOW_DEFINITIONS).filter((flow): flow is SelfStarting => flow.start !== null);

export interface FlowProject {
  id: string;
  name: string;
  repo: string | null;
  /** The autopilot is on and not paused: the project's mode says that the platform works by itself. */
  autopilot: boolean;
}

const DAY = 86_400;
/** A claim without a ticket after this long belongs to a call that died; the cause may start again. */
const STALE_CLAIM_SECONDS = 600;
/** How many red branches one call asks GitHub about: each costs up to five requests. */
const JUDGED_PER_CALL = 3;

export async function flowProjects(env: Env, tenantId: string, projectId = ""): Promise<FlowProject[]> {
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.name, p.repo, CASE WHEN a.enabled = 1 AND a.paused_at IS NULL THEN 1 ELSE 0 END AS autopilot
       FROM projects p LEFT JOIN project_autopilot a ON a.tenant_id = p.tenant_id AND a.project_id = p.id
      WHERE p.tenant_id = ? AND p.status = 'active' AND (? = '' OR p.id = ?) ORDER BY p.name`,
  ).bind(tenantId, projectId, projectId).all<{ id: string; name: string; repo: string | null; autopilot: number }>();
  return results.map((row) => ({ ...row, autopilot: Number(row.autopilot) === 1 }));
}

export async function flowSwitches(env: Env, tenantId: string): Promise<Map<string, boolean>> {
  const { results } = await env.DB.prepare("SELECT project_id, flow, enabled FROM flow_switches WHERE tenant_id = ?").bind(tenantId).all<{ project_id: string; flow: string; enabled: number }>();
  return new Map(results.map((row) => [`${row.project_id}:${row.flow}`, Number(row.enabled) === 1]));
}

/** Whether the flow may start by itself here: the owner's switch, else what the flow says about itself. */
export function switchedOn(flow: SelfStarting, project: FlowProject, switches: ReadonlyMap<string, boolean>): boolean {
  return switches.get(`${project.id}:${flow.kind}`) ?? (flow.start.switch === "autopilot" && project.autopilot);
}

/** Whether the last start still works, or a ticket filed as ready from its report is not done. */
async function stillOpen(env: Env, tenantId: string, projectId: string, flow: string): Promise<boolean> {
  const last = await env.DB.prepare("SELECT task_id, tickets FROM flow_starts WHERE tenant_id = ? AND project_id = ? AND flow = ? ORDER BY created_at DESC, id LIMIT 1")
    .bind(tenantId, projectId, flow).first<{ task_id: string | null; tickets: string | null }>();
  if (!last) return false;
  if (!last.task_id) return true;
  const ids = [last.task_id, ...idsIn(last.tickets)];
  return Boolean(await env.DB.prepare(`SELECT 1 FROM tasks WHERE tenant_id = ? AND id IN (${ids.map(() => "?").join(", ")}) AND status NOT IN ('done', 'backlog') LIMIT 1`).bind(tenantId, ...ids).first());
}

export function idsIn(json: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

interface Reason {
  cause: string;
  title: string;
  description: string;
}

/** The head of the integration branch when its CI is red, by the CI the project counts; null otherwise. */
async function redBranch(env: Env, tenantId: string, project: FlowProject, flow: string, judged: { left: number }): Promise<Reason | null> {
  const rules = await ruleProject(env, tenantId, project.id);
  if (!rules) return null;
  const head = await env.DB.prepare(
    `SELECT c.sha, c.ci_url FROM git_refs r JOIN git_commits c ON c.tenant_id = r.tenant_id AND c.project_id = r.project_id AND c.sha = r.sha
      WHERE r.tenant_id = ? AND r.project_id = ? AND r.kind = 'branch' AND r.name = ? AND c.ci_state = 'failure'
        AND NOT EXISTS (SELECT 1 FROM flow_starts f WHERE f.tenant_id = r.tenant_id AND f.project_id = r.project_id AND f.flow = ? AND f.cause = 'ci:' || r.sha)`,
  ).bind(tenantId, project.id, rules.integration, flow).first<{ sha: string; ci_url: string | null }>();
  if (!head) return null;
  // A failed deployment already has its incident and its repair ticket (work/dev-health.ts): the same cause twice helps nobody.
  if ((await openIncidents(env, tenantId, project.id)).length) return null;
  if (judged.left <= 0) return null;
  judged.left -= 1;
  // The mirror counts every check; the project may count only the required ones.
  if ((await ciJudge(env, rules).verdict(head.sha)) !== "failure") return null;
  const short = head.sha.slice(0, 7);
  return {
    cause: `ci:${head.sha}`,
    title: `CI rot auf ${rules.integration} (${short})`,
    description: [
      `Die CI des Zielbranches „${rules.integration}“ ist auf dem Commit ${head.sha} gescheitert.`,
      `Beleg: ${head.ci_url ?? `https://github.com/${rules.repo}/commit/${head.sha}/checks`}`,
    ].join("\n\n"),
  };
}

/** The flow's time has come: nothing started for `everyDays`, and it is inside the owner's operating window. */
async function timeHasCome(env: Env, tenantId: string, project: FlowProject, flow: SelfStarting, now: number): Promise<Reason | null> {
  const last = await env.DB.prepare("SELECT MAX(created_at) AS at FROM flow_starts WHERE tenant_id = ? AND project_id = ? AND flow = ?").bind(tenantId, project.id, flow.kind).first<{ at: number | null }>();
  if (last?.at != null && now - Number(last.at) < (flow.start.everyDays ?? 7) * DAY) return null;
  if (!withinHours(await planPolicy(env, tenantId), now * 1000).ok) return null;
  const day = new Date(now * 1000).toISOString().slice(0, 10);
  return {
    cause: `day:${day}`,
    title: `${flow.label} ${day.split("-").reverse().join(".")}`,
    description: `Regelmäßige Durchsicht des Projekts „${project.name}“.\n\n${await upkeepFacts(env, tenantId, project, now)}`,
  };
}

/** Claims the cause, files the ticket and starts the flow on it; null when another call was first. */
async function start(env: Env, tenantId: string, project: FlowProject, flow: SelfStarting, reason: Reason, now: number): Promise<StartedFlow | null> {
  const id = crypto.randomUUID();
  const claimed = await env.DB.prepare("INSERT INTO flow_starts (id, tenant_id, project_id, flow, cause, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING")
    .bind(id, tenantId, project.id, flow.kind, reason.cause, now).run();
  if (!claimed.meta.changes) return null;
  const caller = workflowCaller(tenantId);
  const created = await createTask(env, caller, {
    projectId: project.id,
    title: reason.title,
    description: reason.description,
    acceptanceCriteria: "- Der Bericht nennt zu jeder Aussage den Beleg (Datei, Commit oder Lauf).\n- Es ist nichts geändert.",
    priority: flow.report?.priority ?? "normal",
    role: flow.steps[0]?.agentId,
  });
  if ("error" in created) {
    // Nothing started: the cause stays free for the next call.
    await env.DB.prepare("DELETE FROM flow_starts WHERE tenant_id = ? AND id = ?").bind(tenantId, id).run();
    throw new Error(created.error);
  }
  const taskId = created.task.id;
  await env.DB.prepare("UPDATE flow_starts SET task_id = ? WHERE tenant_id = ? AND id = ?").bind(taskId, tenantId, id).run();
  // A start that fails from here on is the flow's: it waits for Ugur with its reason, like any other.
  await startReport(env, caller, taskId, flow.kind);
  return { projectId: project.id, flow: flow.kind, taskId };
}

/**
 * Starts what is due in one tenant's projects, or in one project. `event` limits it to the flows of one trigger (the
 * webhook asks only about the CI). A failure in one project is logged and stops no other.
 */
export async function startDueFlows(env: Env, tenantId: string, options: { projectId?: string; event?: SelfStarting["start"]["event"]; now?: number } = {}): Promise<StartedFlow[]> {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const flows = SELF_STARTING.filter((flow) => !options.event || flow.start.event === options.event);
  const [projects, switches] = await Promise.all([flowProjects(env, tenantId, options.projectId), flowSwitches(env, tenantId)]);
  const judged = { left: JUDGED_PER_CALL };
  const started: StartedFlow[] = [];
  for (const project of projects) {
    for (const flow of flows.filter((entry) => switchedOn(entry, project, switches))) {
      try {
        await env.DB.prepare("DELETE FROM flow_starts WHERE tenant_id = ? AND project_id = ? AND flow = ? AND task_id IS NULL AND created_at < ?").bind(tenantId, project.id, flow.kind, now - STALE_CLAIM_SECONDS).run();
        const today = await env.DB.prepare("SELECT COUNT(*) AS n FROM flow_starts WHERE tenant_id = ? AND project_id = ? AND flow = ? AND created_at > ?").bind(tenantId, project.id, flow.kind, now - DAY).first<{ n: number }>();
        if (Number(today?.n ?? 0) >= flow.start.maxPerDay || (await stillOpen(env, tenantId, project.id, flow.kind))) continue;
        const reason = flow.start.event === "check_failed" ? await redBranch(env, tenantId, project, flow.kind, judged) : await timeHasCome(env, tenantId, project, flow, now);
        if (!reason) continue;
        // Without a model or access to the repository the step would only fail; with the day's money spent, a round by
        // the clock waits for tomorrow, while a red CI is looked at with the free models.
        if ((await blockedProjects(env, tenantId, [project])).has(project.id)) continue;
        if (flow.start.event === "schedule" && (await budgetBlock(env, tenantId, project.id))) continue;
        const done = await start(env, tenantId, project, flow, reason, now);
        if (done) started.push(done);
      } catch (error) {
        console.error("[flow-starts] not started", project.id, flow.kind, error instanceof Error ? error.message : error);
      }
    }
  }
  return started;
}

/** The host's clock: every tenant with an active project. Returns how many flows started. */
export async function startAllDueFlows(env: Env): Promise<number> {
  const { results } = await env.DB.prepare("/* tenant:platform */ SELECT DISTINCT tenant_id FROM projects WHERE status = 'active' ORDER BY tenant_id").all<{ tenant_id: string }>();
  let started = 0;
  for (const { tenant_id: tenantId } of results) started += (await startDueFlows(env, tenantId)).length;
  return started;
}
