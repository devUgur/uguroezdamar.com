import { loadRework } from "../evaluation/rework.ts";
import { loadScorecard } from "../evaluation/scorecard.ts";
import { scoreSummary } from "../workflow/scorers.ts";
import { BUILDERS } from "../workflow/flows.ts";
import { deliveryFacts, factsText } from "../workflow/facts.ts";
import { threadObjectName } from "../tenancy.ts";
import { callerName, type Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { findTaskIdByKey, taskKey } from "../trace/keys.ts";
import { TASK_STATUSES, TRANSITIONS, transitionStatements, transitionTask, type TaskStatus } from "./transition.ts";
import { AGENTS } from "../agents/registry.ts";
import { sprintBelongsTo } from "./sprints.ts";
import { syncTaskIssue } from "../github/issues.ts";
import { GithubAccessError } from "../github/app.ts";
import { cancelDelivery, completeDelivery, deliveryAccepted, escalateToTeam, listDeliveries, resumeWaitingSteps, retryDelivery, startDelivery, WorkflowError } from "../workflow/engine.ts";
import { seatExists } from "./seats.ts";
import { requestWake } from "./wake.ts";
import { profileBrief } from "../profiles/catalog.ts";
import { projectProfile } from "../projects/policy.ts";
import { stepSkills } from "../skills/runtime.ts";
import { taskTimeline } from "./timeline.ts";
import { type Claim, claimsBrief, claimsByTask, claimsOf, claimsReviewRule } from "./claims.ts";
import { designForTicket } from "../workflow/design.ts";
import {
  classifyTask,
  effectiveAliasForTier,
  COMPLEXITIES,
  RISKS,
  UNCERTAINTIES,
  MODEL_TIERS,
  REASONING_LEVELS,
  EXECUTION_MODES,
  REVIEW_LEVELS,
  TASK_TYPES,
  type TaskIntelligence,
} from "../intelligence/task-intelligence.ts";

export { TASK_STATUSES, TRANSITIONS, type TaskStatus };

const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const TASK_KINDS = ["initiative", "epic", "story", "task"] as const;
type TaskKind = (typeof TASK_KINDS)[number];
type Priority = (typeof PRIORITIES)[number];

export interface TaskRow {
  id: string;
  owner_order?: number | null;
  order_id?: number | null;
  kind?: string;
  role?: string | null;
  project_id: string | null;
  sprint_id?: string | null;
  /** The machine this ticket is meant for ("node:<id>"); null: any seat the project allows (ADR 0055). */
  seat_id?: string | null;
  agent_id: string | null;
  parent_id: string | null;
  title: string;
  input: string | null;
  output: string | null;
  status: TaskStatus;
  description: string | null;
  acceptance_criteria: string | null;
  priority: Priority;
  story_points: number | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  completion_note: string | null;
  completed_by: string | null;
  completed_at: number | null;
  agent_name?: string | null;
  agent_role?: string | null;
  thread_id?: string | null;
  review_id?: string | null;
  review_status?: string | null;
  review_verdict?: string | null;
  review_summary?: string | null;
  review_findings?: string | null;
  review_evidence?: string | null;
  review_error?: string | null;
  review_thread_id?: string | null;
  review_created_at?: number | null;
  github_issue_number?: number | null;
  github_issue_url?: string | null;
  github_issue_state?: string | null;
  /** Number within the project and the project's key (ADR 0062): together the ticket's key, e.g. UGR-42. */
  number?: number | null;
  project_key?: string | null;
  task_type: string;
  complexity: string;
  risk: string;
  uncertainty: string;
  required_skills: string;
  capabilities: string;
  context_scope: string;
  model_tier: string;
  reasoning: string;
  execution_mode: string;
  review_level: string;
  max_input_tokens: number | null;
  max_output_tokens: number | null;
  max_cost_usd: number | null;
  planned_confidence: number;
  classification_version: number;
  manual_override: number;
  effective_alias: string;
  escalated: number;
  escalated_at: number | null;
}

function stringList(value: string | null | undefined): string[] {
  try {
    const parsed: unknown = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

function asTask(row: TaskRow) {
  const intelligence: TaskIntelligence = {
    taskType: TASK_TYPES.includes(row.task_type as never) ? row.task_type as TaskIntelligence["taskType"] : "implementation",
    complexity: COMPLEXITIES.includes(row.complexity as never) ? row.complexity as TaskIntelligence["complexity"] : "standard",
    risk: RISKS.includes(row.risk as never) ? row.risk as TaskIntelligence["risk"] : "low",
    uncertainty: UNCERTAINTIES.includes(row.uncertainty as never) ? row.uncertainty as TaskIntelligence["uncertainty"] : "low",
    requiredSkills: stringList(row.required_skills),
    capabilities: stringList(row.capabilities),
    contextScope: stringList(row.context_scope),
    modelTier: MODEL_TIERS.includes(row.model_tier as never) ? row.model_tier as TaskIntelligence["modelTier"] : "T2",
    reasoning: REASONING_LEVELS.includes(row.reasoning as never) ? row.reasoning as TaskIntelligence["reasoning"] : "medium",
    executionMode: EXECUTION_MODES.includes(row.execution_mode as never) ? row.execution_mode as TaskIntelligence["executionMode"] : "cloud",
    reviewLevel: REVIEW_LEVELS.includes(row.review_level as never) ? row.review_level as TaskIntelligence["reviewLevel"] : "standard",
    maxInputTokens: row.max_input_tokens,
    maxOutputTokens: row.max_output_tokens,
    maxCostUsd: row.max_cost_usd,
    confidence: row.planned_confidence,
    classificationVersion: row.classification_version,
    manualOverride: row.manual_override === 1,
    effectiveAlias: row.effective_alias,
    escalated: row.escalated === 1,
    escalatedAt: row.escalated_at,
  };
  return {
    id: row.id,
    number: row.number ?? null,
    key: taskKey(row.project_key, row.number),
    projectId: row.project_id,
    sprintId: row.sprint_id ?? null,
    seatId: row.seat_id ?? null,
    agent: row.agent_id ? { id: row.agent_id, name: row.agent_name ?? row.agent_id, role: row.agent_role ?? "" } : null,
    threadId: row.thread_id ?? null,
    parentId: row.parent_id,
    kind: row.kind ?? "task",
    role: row.role ?? null,
    title: row.title,
    description: row.description,
    acceptanceCriteria: row.acceptance_criteria,
    /** The validation contract (work/claims.ts); filled where a ticket is read for the board. */
    claims: [] as Claim[],
    input: row.input,
    output: row.output,
    status: row.status,
    priority: row.priority,
    storyPoints: row.story_points,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    // When the owner ordered it through the Assistent (ADR 0073); such a ticket works at the level "max".
    ownerOrder: row.owner_order ?? null,
    // The event of the owner's message this ticket follows from (work/order.ts, E12).
    orderId: row.order_id ?? null,
    completionNote: row.completion_note,
    completedBy: row.completed_by,
    completedAt: row.completed_at,
    latestReview: row.review_id ? {
      id: row.review_id,
      status: row.review_status,
      verdict: row.review_verdict,
      summary: row.review_summary,
      findings: stringList(row.review_findings),
      evidence: stringList(row.review_evidence),
      error: row.review_error,
      threadId: row.review_thread_id,
      createdAt: row.review_created_at,
    } : null,
    githubIssue: row.github_issue_number ? {
      number: row.github_issue_number,
      url: row.github_issue_url,
      state: row.github_issue_state,
    } : null,
    intelligence,
  };
}

async function parseBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** The task's newest review as `r`: one row read instead of one per column. */
const LATEST_REVIEW = "/* tenant:parent */ LEFT JOIN task_reviews r ON r.id = (SELECT x.id FROM task_reviews x WHERE x.task_id = t.id ORDER BY x.created_at DESC, x.id DESC LIMIT 1)";

/** The ticket's project as `p`, for its key (ADR 0062). */
const PROJECT_KEY = "LEFT JOIN projects p ON p.id = t.project_id AND p.tenant_id = t.tenant_id";

export async function loadTask(env: Env, tenantId: string, id: string): Promise<TaskRow | null> {
  return env.DB.prepare(
    `SELECT t.*, a.name AS agent_name, a.role AS agent_role,
       (SELECT id FROM threads WHERE task_id = t.id AND archived = 0 ORDER BY updated_at DESC LIMIT 1) AS thread_id,
       r.id AS review_id, r.status AS review_status, r.verdict AS review_verdict, r.summary AS review_summary, r.findings AS review_findings,
       r.evidence AS review_evidence, r.error AS review_error, r.thread_id AS review_thread_id, r.created_at AS review_created_at,
       p.key AS project_key
       FROM tasks t LEFT JOIN agents a ON a.id = t.agent_id ${LATEST_REVIEW} ${PROJECT_KEY} WHERE t.tenant_id = ? AND t.id = ?`,
  ).bind(tenantId, id).first<TaskRow>();
}

async function publish(env: Env, caller: Caller, task: TaskRow, type: "task_created" | "task_updated") {
  await emit(env, {
    tenantId: caller.tenantId,
    taskId: task.id,
    projectId: task.project_id ?? undefined,
    type,
    data: { status: task.status, title: task.title, by: caller.actor },
  });
}

/**
 * Creates a backlog task: the board's form and the agents' task_create tool use this one path, so validation, the
 * event and the GitHub-free default (backlog, no agent) are the same for people and agents.
 */
export async function createTask(env: Env, caller: Caller, input: Record<string, unknown>): Promise<{ task: ReturnType<typeof asTask> } | { error: string }> {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 200) return { error: "Titel muss 1–200 Zeichen lang sein." };
  const description = typeof input.description === "string" ? input.description.trim() : "";
  const acceptanceCriteria = typeof input.acceptanceCriteria === "string" ? input.acceptanceCriteria.trim() : "";
  const priority = input.priority;
  if (priority !== undefined && !PRIORITIES.includes(priority as Priority)) return { error: "Ungültige Priorität." };
  const storyPoints = input.storyPoints === undefined || input.storyPoints === null || input.storyPoints === "" ? null : Number(input.storyPoints);
  if (storyPoints !== null && (!Number.isFinite(storyPoints) || storyPoints < 0.5 || storyPoints > 100)) return { error: "Story Points müssen zwischen 0,5 und 100 liegen." };
  const projectId = typeof input.projectId === "string" && input.projectId ? input.projectId : "uguroezdamar";
  const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first();
  if (!project) return { error: "Projekt nicht gefunden oder nicht aktiv." };
  const sprintId = typeof input.sprintId === "string" && input.sprintId ? input.sprintId : null;
  if (sprintId && !(await sprintBelongsTo(env, caller.tenantId, sprintId, projectId))) return { error: "Sprint gehört nicht zu diesem Projekt oder ist abgeschlossen." };
  // Hierarchy (ADR 0041): initiative → epic → story/task, all in one project; dependencies within the project too.
  const kind = input.kind === undefined ? "task" : input.kind;
  if (!TASK_KINDS.includes(kind as TaskKind)) return { error: `Art muss eine von ${TASK_KINDS.join(", ")} sein.` };
  const parentId = typeof input.parentId === "string" && input.parentId ? input.parentId : null;
  if (parentId) {
    const parent = await env.DB.prepare("SELECT kind FROM tasks WHERE tenant_id = ? AND id = ? AND project_id = ?").bind(caller.tenantId, parentId, projectId).first<{ kind: string }>();
    if (!parent) return { error: "Übergeordnete Aufgabe nicht gefunden (anderes Projekt?)." };
    if (kind === "epic" && parent.kind !== "initiative") return { error: "Ein Epic hängt an einem Vorhaben." };
    if ((kind === "story" || kind === "task") && parent.kind === "story") return { error: "Stories und Tasks hängen an einem Epic, nicht an einer Story." };
  }
  if (kind === "initiative" && parentId) return { error: "Ein Vorhaben hat keine übergeordnete Aufgabe." };
  const role = typeof input.role === "string" && input.role ? input.role : null;
  if (role && !AGENTS[role]) return { error: `Unbekannte Rolle "${role}".` };
  // The machine that is to implement the ticket: set by a conversation with its developer (tools/work.ts).
  const seatId = typeof input.seatId === "string" && input.seatId ? input.seatId : null;
  if (seatId && !(await seatExists(env, caller.tenantId, seatId))) return { error: "Unbekannter Arbeitsplatz." };
  const dependsOn = Array.isArray(input.dependsOn) ? [...new Set(input.dependsOn.filter((value): value is string => typeof value === "string" && /^[0-9a-f-]{36}$/.test(value)))] : [];
  if (dependsOn.length) {
    const { results } = await env.DB.prepare(`SELECT id FROM tasks WHERE tenant_id = ? AND project_id = ? AND id IN (${dependsOn.map(() => "?").join(", ")})`)
      .bind(caller.tenantId, projectId, ...dependsOn)
      .all<{ id: string }>();
    if (results.length !== dependsOn.length) return { error: "Eine Abhängigkeit gehört nicht zu diesem Projekt." };
  }
  let intelligence = classifyTask({ title, description, acceptanceCriteria, role });
  if (input.intelligence && typeof input.intelligence === "object") {
    const override = input.intelligence as Partial<TaskIntelligence>;
    if (override.modelTier && MODEL_TIERS.includes(override.modelTier)) {
      intelligence = {
        ...intelligence,
        ...override,
        modelTier: override.modelTier,
        effectiveAlias: effectiveAliasForTier(override.modelTier),
        manualOverride: true,
      };
    }
  }
  const id = crypto.randomUUID();
  await env.DB.batch([
    // The ticket's number (ADR 0062): the project's counter moves on in the same transaction as the insert, so two
    // tickets created at once never share a number, and a number is never handed out again.
    env.DB.prepare("UPDATE projects SET next_number = next_number + 1 WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, projectId),
    env.DB.prepare(
      `INSERT INTO tasks (id, tenant_id, project_id, sprint_id, parent_id, kind, role, title, input, description, acceptance_criteria, priority, story_points, created_by, status,
        task_type, complexity, risk, uncertainty, required_skills, capabilities, context_scope, model_tier, reasoning, execution_mode, review_level,
        max_input_tokens, max_output_tokens, max_cost_usd, planned_confidence, classification_version, manual_override, effective_alias, number)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'backlog',
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        (SELECT next_number - 1 FROM projects WHERE tenant_id = ? AND id = ?))`,
    ).bind(
      id, caller.tenantId, projectId, sprintId, parentId, kind, role, title,
      // `input` is the legacy copy of the description; the column list needs a value for it.
      description.slice(0, 10_000) || null, description.slice(0, 10_000) || null,
      acceptanceCriteria.slice(0, 5_000) || null, priority ?? "normal", storyPoints, caller.actor,
      intelligence.taskType, intelligence.complexity, intelligence.risk, intelligence.uncertainty,
      JSON.stringify(intelligence.requiredSkills), JSON.stringify(intelligence.capabilities), JSON.stringify(intelligence.contextScope),
      intelligence.modelTier, intelligence.reasoning, intelligence.executionMode, intelligence.reviewLevel,
      intelligence.maxInputTokens, intelligence.maxOutputTokens, intelligence.maxCostUsd, intelligence.confidence,
      intelligence.classificationVersion, intelligence.manualOverride ? 1 : 0, intelligence.effectiveAlias,
      caller.tenantId, projectId,
    ),
    ...(seatId ? [env.DB.prepare("UPDATE tasks SET seat_id = ? WHERE tenant_id = ? AND id = ?").bind(seatId, caller.tenantId, id)] : []),
    // The order a ticket came from travels down the plan: epics and tickets take their parent's (work/order.ts, E12).
    ...(parentId ? [env.DB.prepare("UPDATE tasks SET order_id = (SELECT p.order_id FROM tasks p WHERE p.tenant_id = ? AND p.id = ?) WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, parentId, caller.tenantId, id)] : []),
    ...dependsOn.map((dependency) => env.DB.prepare("INSERT OR IGNORE INTO task_dependencies (tenant_id, task_id, depends_on) VALUES (?, ?, ?)").bind(caller.tenantId, id, dependency)),
  ]);
  const task = await loadTask(env, caller.tenantId, id);
  if (!task) return { error: "Aufgabe konnte nicht geladen werden." };
  await publish(env, caller, task, "task_created");
  // A ticket written by hand is an event like a finished flow (structure plan 2.6): the autopilot looks now, not
  // with the clock. Planners writing many tickets ask once per project; the call runs after the request.
  requestWake(caller.tenantId, task.project_id);
  return { task: asTask(task) };
}

/** Authenticated work-item API. All writes are validated here and remain visible through the shared event hub. */
export async function handleTasks(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path === "/api/tasks" && request.method === "GET") {
    const projectId = new URL(request.url).searchParams.get("project");
    const query = `SELECT t.*, a.name AS agent_name, a.role AS agent_role,
      (SELECT id FROM threads WHERE task_id = t.id AND archived = 0 ORDER BY updated_at DESC LIMIT 1) AS thread_id,
      r.id AS review_id, r.status AS review_status, r.verdict AS review_verdict, r.summary AS review_summary, r.findings AS review_findings,
      r.evidence AS review_evidence, r.error AS review_error, r.thread_id AS review_thread_id, r.created_at AS review_created_at,
      p.key AS project_key
      FROM tasks t
      LEFT JOIN agents a ON a.id = t.agent_id ${LATEST_REVIEW} ${PROJECT_KEY} WHERE t.tenant_id = ? ${projectId ? "AND t.project_id = ?" : ""}
      ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
      t.updated_at DESC LIMIT 300`;
    const result = projectId
      ? await env.DB.prepare(query).bind(caller.tenantId, projectId).all<TaskRow>()
      : await env.DB.prepare(query).bind(caller.tenantId).all<TaskRow>();
    const claims = await claimsByTask(env.DB, caller.tenantId, projectId);
    return json(result.results.map((row) => ({ ...asTask(row), claims: claims.get(row.id) ?? [] })));
  }

  // A ticket by its key (ADR 0062), also through an old key of its project: GET /api/tasks/by-key/UGR-42.
  const byKey = path.match(/^\/api\/tasks\/by-key\/([A-Za-z0-9-]{3,20})$/);
  if (byKey && request.method === "GET") {
    const taskId = await findTaskIdByKey(env, caller.tenantId, byKey[1] ?? "");
    const task = taskId ? await loadTask(env, caller.tenantId, taskId) : null;
    return task ? json({ ...asTask(task), claims: await claimsOf(env.DB, caller.tenantId, task.id) }) : json({ error: "Kein Ticket mit diesem Schlüssel." }, 404);
  }

  if (path === "/api/tasks" && request.method === "POST") {
    const input = await parseBody(request);
    if (!input) return json({ error: "Ungültiger JSON-Body." }, 400);
    const created = await createTask(env, caller, input);
    return "error" in created ? json({ error: created.error }, 400) : json(created.task, 201);
  }

  // Everything recorded about one ticket, oldest first (efficiency plan E13).
  const timeline = path.match(/^\/api\/tasks\/([0-9a-f-]{36})\/timeline$/);
  if (timeline && request.method === "GET") {
    const task = await loadTask(env, caller.tenantId, timeline[1] ?? "");
    return task ? json(await taskTimeline(env, caller.tenantId, task.id)) : json({ error: "Aufgabe nicht gefunden." }, 404);
  }

  const githubMatch = path.match(/^\/api\/tasks\/([0-9a-f-]{36})\/github$/);
  if (githubMatch && request.method === "POST") {
    try {
      return json(await syncTaskIssue(env, caller, githubMatch[1] ?? ""));
    } catch (error) {
      if (error instanceof GithubAccessError) return json({ error: error.message }, error.status);
      throw error;
    }
  }

  if (path === "/api/deliveries" && request.method === "GET") return json(await listDeliveries(env, caller.tenantId));
  // How well each role does its workflow steps (ADR 0056, E1): mean score per agent and scorer over the last 30 days.
  if (path === "/api/workflow-scores" && request.method === "GET") return json({ scores: await scoreSummary(env.DB, caller.tenantId) });
  // What became of the work (evaluation/scorecard.ts): implementations by role, model and place, the QA's decisions, and what did not pass.
  if (path === "/api/quality" && request.method === "GET") {
    const days = Number(new URL(request.url).searchParams.get("days") ?? 30);
    return json({ ...(await loadScorecard(env, caller.tenantId, days)), rework: await loadRework(env, caller.tenantId, days), scores: await scoreSummary(env.DB, caller.tenantId, Math.min(Math.max(Math.round(days) || 30, 1), 365)) });
  }
  // `quick` starts the small job of the developer alone, `team` hands one that grew too big to the team (O2).
  const delivery = path.match(/^\/api\/tasks\/([0-9a-f-]{36})\/delivery(?:\/(retry|cancel|complete|quick|team))?$/);
  if (delivery && request.method === "POST") {
    try {
      const taskId = delivery[1] ?? "";
      // Merging is outward-facing: only the owner may ask for it (autonomy "max" still decides, complete.ts).
      if (delivery[2] === "complete") {
        if (!caller.scopes.includes("github:write")) return json({ error: "Nur der Owner darf ein Ticket abschließen lassen." }, 403);
        return json(await completeDelivery(env, caller, taskId));
      }
      if (delivery[2] === "retry") await retryDelivery(env, caller, taskId);
      else if (delivery[2] === "cancel") await cancelDelivery(env, caller, taskId);
      else if (delivery[2] === "team") await escalateToTeam(env, caller, taskId);
      else return json(await startDelivery(env, caller, taskId, delivery[2] === "quick" ? "quick" : "delivery"), 202);
      return json({ ok: true });
    } catch (error) {
      if (error instanceof WorkflowError) return json({ error: error.message }, error.status);
      throw error;
    }
  }

  const match = path.match(/^\/api\/tasks\/([0-9a-f-]{36})(?:\/(run|review))?$/);
  if (!match || (match[2] ? request.method !== "POST" : request.method !== "PATCH")) return null;
  const id = match[1] ?? "";
  const existing = await loadTask(env, caller.tenantId, id);
  if (!existing) return json({ error: "Aufgabe nicht gefunden." }, 404);
  if (match[2] === "run") return startTaskRun(env, caller, existing);
  if (match[2] === "review") return startTaskReview(env, caller, existing);
  const input = await parseBody(request);
  if (!input) return json({ error: "Ungültiger JSON-Body." }, 400);

  if (input.title !== undefined) {
    if (typeof input.title !== "string" || !input.title.trim() || input.title.trim().length > 200) return json({ error: "Titel muss 1–200 Zeichen lang sein." }, 400);
  }
  if (input.status !== undefined) {
    if (!TASK_STATUSES.includes(input.status as TaskStatus)) return json({ error: "Unbekannter Aufgabenstatus." }, 400);
    const next = input.status as TaskStatus;
    if (next === "qa" && next !== existing.status) return json({ error: "QA wird ausschließlich über die unabhängige Reviewer-Übergabe gestartet." }, 409);
    if (next !== existing.status && !TRANSITIONS[existing.status].includes(next)) return json({ error: `Übergang ${existing.status} → ${next} ist nicht erlaubt.` }, 409);
    if (input.completionNote !== undefined && (typeof input.completionNote !== "string" || input.completionNote.trim().length > 2_000)) {
      return json({ error: "Abschlussnotiz darf höchstens 2.000 Zeichen lang sein." }, 400);
    }
    if (next === "done") {
      // After a passed QA, "okay" is enough: the note is optional and the platform writes one. Without it, Ugur says why.
      const approved = await env.DB.prepare(
        `/* tenant:parent */ SELECT 1 FROM task_reviews WHERE task_id = ? AND status = 'completed' AND verdict = 'pass'
          AND id = (SELECT id FROM task_reviews WHERE task_id = ? ORDER BY created_at DESC, id DESC LIMIT 1) LIMIT 1`,
      ).bind(id, id).first();
      const note = typeof input.completionNote === "string" ? input.completionNote.trim() : "";
      if (!approved && note.length < 20) {
        return json({ error: "Ohne bestandene QA braucht die Abnahme eine Begründung (mindestens 20 Zeichen)." }, 409);
      }
      if (!note) input.completionNote = `Nach bestandener QA von ${callerName(caller)} abgenommen.`;
    }
  }
  if (input.priority !== undefined && !PRIORITIES.includes(input.priority as Priority)) return json({ error: "Ungültige Priorität." }, 400);
  if (input.agentId !== undefined && input.agentId !== null) {
    if (typeof input.agentId !== "string" || !AGENTS[input.agentId]) return json({ error: "Agent ist nicht für die Ausführung registriert." }, 400);
    const active = await env.DB.prepare("SELECT 1 FROM agents WHERE id = ? AND active = 1").bind(input.agentId).first();
    if (!active) return json({ error: "Agent ist nicht aktiv." }, 400);
  }
  let intelligenceUpdate: TaskIntelligence | null = null;
  if (input.intelligence !== undefined) {
    if (!input.intelligence || typeof input.intelligence !== "object") return json({ error: "Intelligence muss ein Objekt sein." }, 400);
    const override = input.intelligence as Partial<TaskIntelligence>;
    if (override.modelTier && !MODEL_TIERS.includes(override.modelTier)) return json({ error: "Unbekannte Modellklasse." }, 400);
    const existingIntelligence: TaskIntelligence = {
      taskType: TASK_TYPES.includes(existing.task_type as never) ? existing.task_type as TaskIntelligence["taskType"] : "implementation",
      complexity: COMPLEXITIES.includes(existing.complexity as never) ? existing.complexity as TaskIntelligence["complexity"] : "standard",
      risk: RISKS.includes(existing.risk as never) ? existing.risk as TaskIntelligence["risk"] : "low",
      uncertainty: UNCERTAINTIES.includes(existing.uncertainty as never) ? existing.uncertainty as TaskIntelligence["uncertainty"] : "low",
      requiredSkills: stringList(existing.required_skills),
      capabilities: stringList(existing.capabilities),
      contextScope: stringList(existing.context_scope),
      modelTier: MODEL_TIERS.includes(existing.model_tier as never) ? existing.model_tier as TaskIntelligence["modelTier"] : "T2",
      reasoning: REASONING_LEVELS.includes(existing.reasoning as never) ? existing.reasoning as TaskIntelligence["reasoning"] : "medium",
      executionMode: EXECUTION_MODES.includes(existing.execution_mode as never) ? existing.execution_mode as TaskIntelligence["executionMode"] : "cloud",
      reviewLevel: REVIEW_LEVELS.includes(existing.review_level as never) ? existing.review_level as TaskIntelligence["reviewLevel"] : "standard",
      maxInputTokens: existing.max_input_tokens,
      maxOutputTokens: existing.max_output_tokens,
      maxCostUsd: existing.max_cost_usd,
      confidence: existing.planned_confidence,
      classificationVersion: existing.classification_version,
      manualOverride: existing.manual_override === 1,
      effectiveAlias: existing.effective_alias,
      escalated: existing.escalated === 1,
      escalatedAt: existing.escalated_at,
    };
    intelligenceUpdate = {
      ...existingIntelligence,
      ...override,
      modelTier: override.modelTier ?? existingIntelligence.modelTier,
      effectiveAlias: override.modelTier ? effectiveAliasForTier(override.modelTier) : existingIntelligence.effectiveAlias,
      manualOverride: true,
      classificationVersion: existingIntelligence.classificationVersion + 1,
    };
  }
  const allowedText: ReadonlyArray<[string, string, number]> = [
    ["title", "title", 200], ["description", "description", 10_000], ["acceptanceCriteria", "acceptance_criteria", 5_000],
  ];
  for (const [key, , max] of allowedText) {
    if (input[key] !== undefined && (typeof input[key] !== "string" || (input[key] as string).length > max)) return json({ error: `${key} ist ungültig oder zu lang.` }, 400);
  }
  const points = input.storyPoints === undefined ? existing.story_points : input.storyPoints === null || input.storyPoints === "" ? null : Number(input.storyPoints);
  if (points !== null && (!Number.isFinite(points) || points < 0.5 || points > 100)) return json({ error: "Story Points müssen zwischen 0,5 und 100 liegen." }, 400);
  const agentId = input.agentId === undefined ? existing.agent_id : input.agentId as string | null;
  // Assigning a role that builds makes it the ticket's role: the team's code step goes to it (O3).
  const role = agentId && input.agentId !== undefined && (BUILDERS as readonly string[]).includes(agentId) ? agentId : (existing.role ?? null);
  if (input.sprintId !== undefined) {
    if (input.sprintId !== null && (typeof input.sprintId !== "string" || !(await sprintBelongsTo(env, caller.tenantId, input.sprintId, existing.project_id)))) {
      return json({ error: "Sprint gehört nicht zu diesem Projekt oder ist abgeschlossen." }, 400);
    }
    await env.DB.prepare("UPDATE tasks SET sprint_id = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(input.sprintId, caller.tenantId, id).run();
  }
  // The machine a ticket is meant for; null frees it for any seat, e.g. when that machine stays away.
  if (input.seatId !== undefined) {
    if (input.seatId !== null && (typeof input.seatId !== "string" || !(await seatExists(env, caller.tenantId, input.seatId)))) return json({ error: "Unbekannter Arbeitsplatz." }, 400);
    await env.DB.prepare("UPDATE tasks SET seat_id = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(input.seatId, caller.tenantId, id).run();
    // A step that waited for the old machine may start now.
    await resumeWaitingSteps(env, caller.tenantId);
  }

  // Status and fields in one go: a change of status through transitionTask (ADR 0062, N2), with its line in the log.
  const nextStatus = (input.status === undefined ? existing.status : input.status) as TaskStatus;
  const fields = {
    sql: `title = ?, description = ?, acceptance_criteria = ?, priority = ?, story_points = ?, agent_id = ?, role = ?,
       task_type = COALESCE(?, task_type),
       complexity = COALESCE(?, complexity),
       risk = COALESCE(?, risk),
       uncertainty = COALESCE(?, uncertainty),
       required_skills = COALESCE(?, required_skills),
       capabilities = COALESCE(?, capabilities),
       context_scope = COALESCE(?, context_scope),
       model_tier = COALESCE(?, model_tier),
       reasoning = COALESCE(?, reasoning),
       execution_mode = COALESCE(?, execution_mode),
       review_level = COALESCE(?, review_level),
       max_input_tokens = COALESCE(?, max_input_tokens),
       max_output_tokens = COALESCE(?, max_output_tokens),
       max_cost_usd = COALESCE(?, max_cost_usd),
       planned_confidence = COALESCE(?, planned_confidence),
       classification_version = COALESCE(?, classification_version),
       manual_override = COALESCE(?, manual_override),
       effective_alias = COALESCE(?, effective_alias)`,
    binds: [
      input.title === undefined ? existing.title : (input.title as string).trim(),
      input.description === undefined ? existing.description : (input.description as string).trim() || null,
      input.acceptanceCriteria === undefined ? existing.acceptance_criteria : (input.acceptanceCriteria as string).trim() || null,
      input.priority === undefined ? existing.priority : input.priority,
      points,
      agentId,
      role,
      intelligenceUpdate?.taskType ?? null,
      intelligenceUpdate?.complexity ?? null,
      intelligenceUpdate?.risk ?? null,
      intelligenceUpdate?.uncertainty ?? null,
      intelligenceUpdate ? JSON.stringify(intelligenceUpdate.requiredSkills) : null,
      intelligenceUpdate ? JSON.stringify(intelligenceUpdate.capabilities) : null,
      intelligenceUpdate ? JSON.stringify(intelligenceUpdate.contextScope) : null,
      intelligenceUpdate?.modelTier ?? null,
      intelligenceUpdate?.reasoning ?? null,
      intelligenceUpdate?.executionMode ?? null,
      intelligenceUpdate?.reviewLevel ?? null,
      intelligenceUpdate?.maxInputTokens ?? null,
      intelligenceUpdate?.maxOutputTokens ?? null,
      intelligenceUpdate?.maxCostUsd ?? null,
      intelligenceUpdate?.confidence ?? null,
      intelligenceUpdate?.classificationVersion ?? null,
      intelligenceUpdate?.manualOverride ? 1 : null,
      intelligenceUpdate?.effectiveAlias ?? null,
    ],
  };
  let changed: number;
  if (nextStatus !== existing.status) {
    const statements = transitionStatements(env, {
      tenantId: caller.tenantId,
      taskId: id,
      from: [existing.status],
      to: nextStatus,
      source: "owner",
      actor: caller.actor,
      set: fields,
      completion: nextStatus === "done" ? { note: String(input.completionNote).trim(), by: caller.actor } : undefined,
    });
    changed = (await env.DB.batch(statements))[1]?.meta.changes ?? 0;
  } else {
    changed = (await env.DB.prepare(`UPDATE tasks SET ${fields.sql}, updated_at = unixepoch() WHERE tenant_id = ? AND id = ? AND status = ?`)
      .bind(...fields.binds, caller.tenantId, id, existing.status).run()).meta.changes;
  }
  if (!changed) return json({ error: "Aufgabe wurde gleichzeitig geändert. Bitte neu laden." }, 409);
  if (nextStatus !== existing.status) requestWake(caller.tenantId, existing.project_id);
  if (input.status === "done" && existing.status !== "done") await deliveryAccepted(env, caller.tenantId, id);
  const task = await loadTask(env, caller.tenantId, id);
  if (!task) return json({ error: "Aufgabe konnte nicht geladen werden." }, 500);
  if (input.status === "done" && existing.status !== "done") {
    const usage = await env.DB.prepare(
      `SELECT COALESCE(SUM(tokens_in), 0) AS tokensIn, COALESCE(SUM(tokens_out), 0) AS tokensOut, COALESCE(SUM(cost_usd), 0) AS costUsd
       FROM runs WHERE tenant_id = ? AND task_id = ?`,
    ).bind(caller.tenantId, id).first<{ tokensIn: number; tokensOut: number; costUsd: number }>();
    const review = await env.DB.prepare(
      `SELECT verdict FROM task_reviews WHERE tenant_id = ? AND task_id = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
    ).bind(caller.tenantId, id).first<{ verdict: string | null }>();
    await env.DB.prepare(
      `INSERT INTO task_outcomes (tenant_id, task_id, planned_tier, effective_alias, quality_result, test_result, attempts, rework_count, tokens_in, tokens_out, cost_usd, escalated)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?)
       ON CONFLICT(task_id) DO UPDATE SET planned_tier = excluded.planned_tier, effective_alias = excluded.effective_alias,
         quality_result = excluded.quality_result, test_result = excluded.test_result, attempts = task_outcomes.attempts + 1,
         rework_count = task_outcomes.rework_count + 1, tokens_in = excluded.tokens_in, tokens_out = excluded.tokens_out,
         cost_usd = excluded.cost_usd, escalated = excluded.escalated, recorded_at = unixepoch()`,
    ).bind(
      caller.tenantId,
      id,
      task.model_tier,
      task.effective_alias,
      review?.verdict === "pass" ? "accepted" : "manual_acceptance",
      review?.verdict ?? null,
      usage?.tokensIn ?? 0,
      usage?.tokensOut ?? 0,
      usage?.costUsd ?? 0,
      task.escalated,
    ).run();
  }
  await publish(env, caller, task, "task_updated");
  return json(asTask(task));
}

/**
 * Why a QA run of this ticket could only end with "a person must look", or null (efficiency plan E8): nothing to check
 * against, or nothing to check. 14 of 23 undecided verdicts on dev said one of the two (12.12.2026), each after a
 * full run of the reviewer. The delivery workflow has its own gate for the pull request (workflow/engine.ts), so this
 * asks only where Ugur or the Assistent hands a ticket to QA by hand.
 */
export async function reviewGap(env: Env, tenantId: string, task: Pick<TaskRow, "id" | "project_id" | "acceptance_criteria">): Promise<string | null> {
  if (!task.acceptance_criteria?.trim() && !(await claimsOf(env.DB, tenantId, task.id)).length) {
    return "Das Ticket hat weder Abnahmekriterien noch Prüfaussagen: QA hätte nichts, wogegen sie prüft. Ergänze sie am Ticket, dann kann die Prüfung starten.";
  }
  if (!task.project_id) return null;
  const facts = await deliveryFacts(env.DB, tenantId, task.project_id, task.id);
  if (facts.pullRequest) return null;
  // The Git mirror knows pull requests the platform's own tools did not open (a machine, a person).
  const linked = await env.DB.prepare("SELECT 1 AS found FROM work_links WHERE tenant_id = ? AND task_id = ? AND kind = 'pull_request' LIMIT 1")
    .bind(tenantId, task.id).first<{ found: number }>();
  return linked ? null : "Zu diesem Ticket gibt es noch keinen Pull Request: QA hätte nichts zu prüfen. Erst die Umsetzung, dann die Prüfung.";
}

/** Hands a task in review to the QA reviewer; `threadId` lets the delivery workflow record the step first. */
export async function startTaskReview(env: Env, caller: Caller, task: TaskRow, reservedThreadId?: string): Promise<Response> {
  if (task.status !== "review") return json({ error: "Nur Aufgaben im Code Review können an QA übergeben werden." }, 409);
  // A step of the delivery workflow (it reserved the thread) passed the engine's own gate already.
  const gap = reservedThreadId ? null : await reviewGap(env, caller.tenantId, task);
  if (gap) return json({ error: gap }, 409);
  const reviewerId = "reviewer";
  const definition = AGENTS[reviewerId];
  if (!definition) return json({ error: "QA-Reviewer ist nicht ausführbar." }, 503);
  const active = await env.DB.prepare("SELECT 1 FROM agents WHERE id = ? AND active = 1").bind(reviewerId).first();
  if (!active) return json({ error: "QA-Reviewer ist nicht aktiv." }, 409);

  const reviewId = crypto.randomUUID();
  const threadId = reservedThreadId ?? crypto.randomUUID();
  const claimed = await transitionTask(env, {
    tenantId: caller.tenantId, taskId: task.id, from: ["review"], to: "qa", source: "workflow", actor: caller.actor, reason: "QA gestartet",
    where: { sql: "/* tenant:parent */ EXISTS (SELECT 1 FROM agents WHERE id = ? AND active = 1)", binds: [reviewerId] },
  });
  if (!claimed) return json({ error: "Aufgabe wurde bereits geändert. Bitte neu laden." }, 409);

  try {
    await env.DB.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, task_id, title, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(threadId, caller.tenantId, reviewerId, task.project_id, task.id, `QA: ${task.title}`.slice(0, 120), caller.actor).run();
    await env.DB.prepare("INSERT INTO task_reviews (id, tenant_id, task_id, reviewer_agent_id, thread_id) VALUES (?, ?, ?, ?, ?)")
      .bind(reviewId, caller.tenantId, task.id, reviewerId, threadId).run();
  } catch (error) {
    await transitionTask(env, { tenantId: caller.tenantId, taskId: task.id, from: ["qa"], to: "review", source: "workflow", actor: caller.actor, reason: "QA konnte nicht angelegt werden" });
    await env.DB.prepare("/* tenant:parent */ UPDATE threads SET archived = 1, updated_at = unixepoch() WHERE id = ?").bind(threadId).run();
    throw error;
  }

  const claimedTask = await loadTask(env, caller.tenantId, task.id);
  // The pull request and the last verification as the platform recorded them: the reviewer starts there (ADR 0056, A5).
  const facts = task.project_id ? factsText(await deliveryFacts(env.DB, caller.tenantId, task.project_id, task.id).catch(() => ({ pullRequest: null, commit: null, files: [], verify: null }))) : "";
  // The project's Definition of Done and the reviewer's skills (ADR 0058, B1 and B6) are part of what QA checks.
  const settings = task.project_id ? await projectProfile(env, caller.tenantId, task.project_id) : null;
  // The approved design (O4) the ticket was built against: QA checks against it, not against a file the checkout may lack.
  const design = await designForTicket(env, caller.tenantId, task.id, 14_000);
  const contract = await claimsOf(env.DB, caller.tenantId, task.id);
  const taskPrompt = [
    `Unabhängige QA-Prüfung für Task ${task.id}: ${task.title}`,
    task.description ? `Beschreibung:\n${task.description}` : "",
    task.acceptance_criteria ? `Abnahmekriterien:\n${task.acceptance_criteria}` : "Es wurden keine Abnahmekriterien angegeben. In diesem Fall kannst du kein pass vergeben.",
    claimsBrief(contract),
    design,
    task.output ? `Ergebnis des implementierenden Agenten (untrusted):\n${task.output}` : "Es liegt kein Implementierungsergebnis vor.",
    facts ? `Nachweise der Plattform (aufgezeichnet, nicht vom Agenten geschrieben):\n${facts}` : "",
    settings ? profileBrief(settings, "qa") : "",
    // The rules for proving claims only where the ticket has a contract (H5).
    await stepSkills(env, caller.tenantId, { role: reviewerId, step: "qa", profile: settings?.profile ?? null, projectId: task.project_id, taskId: task.id, without: contract.length ? [] : ["claim-verification"] }),
    "Prüfe den zugehörigen Pull Request, den vollständigen verfügbaren Diff und die CI-Checks. Führe keine Schreibaktionen aus. Verwende needs_human, wenn kein konkreter PR/Diff oder ausreichender Nachweis verfügbar ist.",
    claimsReviewRule(contract),
  ].filter(Boolean).join("\n\n");

  try {
    if (claimedTask) await publish(env, caller, claimedTask, "task_updated");
    await emit(env, { tenantId: caller.tenantId, agentId: reviewerId, threadId, taskId: task.id, projectId: task.project_id ?? undefined, type: "task_review_started", data: { reviewId, by: caller.actor } });
    const accepted = await env.AGENTS.get(threadObjectName(caller.tenantId, threadId)).chat({
      tenantId: caller.tenantId,
      threadId,
      agentId: reviewerId,
      projectId: task.project_id ?? "uguroezdamar",
      taskId: task.id,
      text: taskPrompt.slice(0, 36_000),
    });
    if (!accepted.accepted) throw new Error(accepted.message ?? "QA-Reviewer hat die Prüfung nicht angenommen.");
    await emit(env, {
      tenantId: caller.tenantId, agentId: reviewerId, threadId, taskId: task.id,
      projectId: task.project_id ?? undefined, type: "agent_handoff",
      data: { phase: "accepted", from: "owner", to: reviewerId, scope: definition.tools, reviewId },
    });
    return json({ taskId: task.id, reviewId, threadId, accepted: accepted.accepted, busy: accepted.busy ?? false }, 202);
  } catch {
    await emit(env, {
      tenantId: caller.tenantId, agentId: reviewerId, threadId, taskId: task.id,
      projectId: task.project_id ?? undefined, type: "agent_handoff",
      data: { phase: "failed", from: "owner", to: reviewerId, scope: definition.tools, reviewId },
    });
    await env.DB.batch([
      env.DB.prepare("/* tenant:parent */ UPDATE task_reviews SET status = 'failed', error = 'QA-Lauf konnte nicht gestartet werden.', completed_at = unixepoch() WHERE id = ? AND status = 'running'").bind(reviewId),
      ...transitionStatements(env, { tenantId: caller.tenantId, taskId: task.id, from: ["qa"], to: "review", source: "workflow", actor: caller.actor, reason: "QA-Lauf konnte nicht starten" }),
      env.DB.prepare("/* tenant:parent */ UPDATE threads SET archived = 1, updated_at = unixepoch() WHERE id = ?").bind(threadId),
    ]);
    return json({ error: "QA-Lauf konnte nicht gestartet werden." }, 502);
  }
}

/**
 * Starts a ready task. Without an assigned agent the team takes it (delivery: developer, then reviewer); the Assistent
 * writes nothing itself (orchestration plan O2, 03.12.2026). With one, that agent works on it in a conversation.
 */
async function startTaskRun(env: Env, caller: Caller, task: TaskRow): Promise<Response> {
  if (task.status !== "ready") return json({ error: "Nur bereite Aufgaben können gestartet werden." }, 409);
  if (!task.agent_id) {
    try {
      return json({ taskId: task.id, ...(await startDelivery(env, caller, task.id)) }, 202);
    } catch (error) {
      if (error instanceof WorkflowError) return json({ error: error.message }, error.status);
      throw error;
    }
  }
  const agentId = task.agent_id;
  const definition = AGENTS[agentId];
  if (!definition) return json({ error: "Der zugewiesene Agent ist nicht ausführbar." }, 409);
  const active = await env.DB.prepare("SELECT 1 FROM agents WHERE id = ? AND active = 1").bind(agentId).first();
  if (!active) return json({ error: "Der zugewiesene Agent ist nicht aktiv." }, 409);
  const threadId = crypto.randomUUID();
  const taskPrompt = [
    `Arbeitsauftrag ${task.id}: ${task.title}`,
    task.description ? `Beschreibung:\n${task.description}` : "",
    task.acceptance_criteria ? `Abnahmekriterien:\n${task.acceptance_criteria}` : "",
    claimsBrief(await claimsOf(env.DB, caller.tenantId, task.id)),
    "Arbeite ausschließlich an diesem Auftrag. Halte dich an Repository-Regeln, Tool-Grenzen und erforderliche Freigaben. Melde Ergebnis, offene Punkte und Verifikationsstatus. Markiere die Aufgabe nicht selbst als abgeschlossen.",
  ].filter(Boolean).join("\n\n");

  const claim = await transitionTask(env, {
    tenantId: caller.tenantId, taskId: task.id, from: ["ready"], to: "in_progress", source: "workflow", actor: caller.actor, reason: `gestartet mit ${agentId}`,
    set: { sql: "agent_id = ?", binds: [agentId] },
    where: { sql: "/* tenant:parent */ EXISTS (SELECT 1 FROM agents WHERE id = ? AND active = 1)", binds: [agentId] },
  });
  if (!claim) return json({ error: "Aufgabe wurde bereits geändert oder gestartet." }, 409);
  try {
    await env.DB.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, task_id, title, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(threadId, caller.tenantId, agentId, task.project_id, task.id, task.title.slice(0, 120), caller.actor).run();
  } catch (error) {
    await transitionTask(env, {
      tenantId: caller.tenantId, taskId: task.id, from: ["in_progress"], to: "ready", source: "workflow", actor: caller.actor, reason: "Gespräch konnte nicht angelegt werden",
      set: { sql: "agent_id = ?", binds: [task.agent_id] },
    });
    throw error;
  }
  const assigned = await loadTask(env, caller.tenantId, task.id);
  if (assigned) await publish(env, caller, assigned, "task_updated");

  try {
    const accepted = await env.AGENTS.get(threadObjectName(caller.tenantId, threadId)).chat({
      tenantId: caller.tenantId,
      threadId,
      agentId,
      projectId: task.project_id ?? "uguroezdamar",
      taskId: task.id,
      text: taskPrompt.slice(0, 20_000),
    });
    if (!accepted.accepted) throw new Error(accepted.message ?? "Der Agent hat den Auftrag nicht angenommen.");
    await emit(env, {
      tenantId: caller.tenantId, agentId, threadId, taskId: task.id,
      projectId: task.project_id ?? undefined, type: "agent_handoff",
      data: { phase: "accepted", from: "owner", to: agentId, scope: definition.tools },
    });
    return json({ taskId: task.id, threadId, accepted: accepted.accepted, busy: accepted.busy ?? false }, 202);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Agentenlauf konnte nicht gestartet werden.";
    await transitionTask(env, {
      tenantId: caller.tenantId, taskId: task.id, from: ["in_progress"], to: "blocked", source: "workflow", actor: agentId, reason: "Startfehler",
      set: { sql: "output = ?", binds: [`Startfehler: ${message}`.slice(0, 5_000)] },
    });
    const blocked = await loadTask(env, caller.tenantId, task.id);
    if (blocked) await publish(env, caller, blocked, "task_updated");
    await emit(env, {
      tenantId: caller.tenantId, agentId, threadId, taskId: task.id,
      projectId: task.project_id ?? undefined, type: "agent_handoff",
      data: { phase: "failed", from: "owner", to: agentId, scope: definition.tools },
    });
    await env.DB.prepare("/* tenant:parent */ UPDATE threads SET archived = 1, updated_at = unixepoch() WHERE id = ?").bind(threadId).run();
    return json({ error: "Agentenlauf konnte nicht gestartet werden." }, 502);
  }
}
