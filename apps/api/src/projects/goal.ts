import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { SubrequestBudget } from "../runtime/budget.ts";
import type { ToolContext } from "../tools/port.ts";
import { toolByName } from "../tools/registry.ts";
import { answerOptions, questionKind, type QuestionKind } from "../work/questions.ts";
import { createTask } from "../work/tasks.ts";
import { changedRun, revisePlanning, startOnboarding, WorkflowError } from "../workflow/engine.ts";
import { GOAL_STEP, goalHash, goalIn, PRODUCT_FILE } from "../workflow/onboarding.ts";
import { PLANNER } from "../workflow/planning.ts";
import { workflowRuns } from "../workflow/run-store.ts";
import { type ProjectGoal, projectGoal } from "./goal-state.ts";

/**
 * The goal of a project (ADR 0059, Z3): the owner starts the draft, reads assessment and PRODUCT.md, sends it back with
 * his words or approves it. On approval the platform commits the file on a branch of its own and opens a pull request;
 * the project keeps the hash, the commit and the pull request. Answers to questions and cancelling go through the
 * routes of the initiative that carries the draft (work/initiatives.ts).
 */
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

const NOTE_CHARS = 4_000;
const DEFAULT_WISH = "Lies das Repository, halte fest, was es heute kann und wo es steht, und schlage das Ziel des Projekts als PRODUCT.md vor.";

interface ProjectRow {
  name: string;
  repo: string | null;
}

export interface GoalDraftView {
  initiativeId: string;
  /** Status of the workflow run: running, waiting_owner, awaiting_acceptance, done, cancelled. */
  status: string;
  note: string | null;
  /** The conversation of the newest pass, to watch it work. */
  threadId: string | null;
  version: number | null;
  assessment: string | null;
  product: string | null;
  /** Why the draft cannot be approved as it is; empty when it can. */
  problems: string[];
  openQuestions: { id: string; question: string; proposal: string | null; kind: QuestionKind; options: string[] }[];
  updatedAt: number;
}

export interface GoalView {
  goal: ProjectGoal | null;
  draft: GoalDraftView | null;
}

async function latestRun(env: Env, tenantId: string, projectId: string) {
  return env.DB.prepare(
    `SELECT r.id, r.task_id, r.status, r.step, r.note, r.updated_at FROM workflow_runs r JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id
      WHERE r.tenant_id = ? AND r.kind = 'onboarding' AND t.project_id = ? ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1`,
  ).bind(tenantId, projectId).first<{ id: string; task_id: string; status: string; step: string; note: string | null; updated_at: number }>();
}

export async function goalView(env: Env, tenantId: string, projectId: string): Promise<GoalView> {
  const [goal, run] = await Promise.all([projectGoal(env, tenantId, projectId), latestRun(env, tenantId, projectId)]);
  if (!run) return { goal, draft: null };
  const [artifact, thread, questions] = await Promise.all([
    env.DB.prepare("SELECT version, content FROM planning_artifacts WHERE tenant_id = ? AND initiative_id = ? AND kind = ? ORDER BY version DESC LIMIT 1")
      .bind(tenantId, run.task_id, GOAL_STEP).first<{ version: number; content: string }>(),
    env.DB.prepare("SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1").bind(tenantId, run.id).first<{ thread_id: string }>(),
    env.DB.prepare("SELECT id, question, proposal, kind, options FROM owner_questions WHERE tenant_id = ? AND initiative_id = ? AND answer IS NULL ORDER BY created_at").bind(tenantId, run.task_id)
      .all<{ id: string; question: string; proposal: string | null; kind: string | null; options: string | null }>(),
  ]);
  const found = artifact ? goalIn(artifact.content) : null;
  return {
    goal,
    draft: {
      initiativeId: run.task_id,
      status: run.status,
      note: run.note,
      threadId: thread?.thread_id ?? null,
      version: artifact?.version ?? null,
      assessment: found?.text ?? null,
      product: found?.product ?? null,
      problems: found?.problems ?? [],
      openQuestions: questions.results.map((row) => ({ id: row.id, question: row.question, proposal: row.proposal, kind: questionKind(row.kind), options: answerOptions(row.kind, row.options) })),
      updatedAt: run.updated_at,
    },
  };
}

/** Starts a draft of the goal; one at a time per project. */
export async function startGoal(env: Env, caller: Caller, projectId: string, note: string): Promise<{ initiativeId: string; threadId: string | null }> {
  const project = await env.DB.prepare("SELECT name, repo FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first<ProjectRow>();
  if (!project) throw new WorkflowError("Projekt nicht gefunden oder nicht aktiv.", 404);
  if (!project.repo) throw new WorkflowError("Das Projekt hat kein Repository; ein Ziel braucht eins.", 409);
  const open = await latestRun(env, caller.tenantId, projectId);
  if (open && ["running", "waiting_owner", "awaiting_acceptance"].includes(open.status)) throw new WorkflowError("Für dieses Projekt läuft schon ein Entwurf des Ziels.", 409);
  const wish = note.trim().slice(0, NOTE_CHARS) || DEFAULT_WISH;
  const created = await createTask(env, caller, { kind: "initiative", projectId, title: `Ziel: ${project.name}`.slice(0, 200), description: wish, priority: "normal" });
  if ("error" in created) throw new WorkflowError(created.error, 400);
  const started = await startOnboarding(env, caller, created.task.id);
  return { initiativeId: created.task.id, threadId: started.threadId };
}

async function awaitingRun(env: Env, tenantId: string, projectId: string) {
  const run = await latestRun(env, tenantId, projectId);
  if (!run || run.status !== "awaiting_acceptance") throw new WorkflowError("Kein Entwurf des Ziels wartet auf deine Freigabe.", 409);
  return run;
}

export async function reviseGoal(env: Env, caller: Caller, projectId: string, changes: string): Promise<{ threadId: string; round: number }> {
  const run = await awaitingRun(env, caller.tenantId, projectId);
  return revisePlanning(env, caller, run.task_id, changes);
}

/** The branch of an approved draft: one per draft, so an earlier, merged draft never gets a second commit. */
export function goalBranch(initiativeId: string): string {
  return `agent/produkt-ziel-${initiativeId.slice(0, 8)}`;
}

/**
 * Ugur approves the draft: PRODUCT.md is committed on its own branch and a pull request opened. Repeating it after a
 * failure is harmless: the same file on the same branch makes no second commit, and the open pull request is reused.
 */
export async function approveGoal(env: Env, caller: Caller, projectId: string): Promise<{ goal: ProjectGoal; pullRequest: string }> {
  const run = await awaitingRun(env, caller.tenantId, projectId);
  const view = await goalView(env, caller.tenantId, projectId);
  const product = view.draft?.product;
  if (!product) throw new WorkflowError(`Der Entwurf enthält keine verwendbare ${PRODUCT_FILE}: ${view.draft?.problems.join(" ") || "kein Entwurf"}. Verlange Änderungen.`, 409);
  const project = await env.DB.prepare("SELECT name, repo FROM projects WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, projectId).first<ProjectRow>();
  if (!project?.repo) throw new WorkflowError("Das Projekt hat kein Repository.", 409);

  const context: ToolContext = { env, tenantId: caller.tenantId, agentId: PLANNER, threadId: view.draft?.threadId ?? run.task_id, projectId, taskId: run.task_id, repo: project.repo, budget: new SubrequestBudget() };
  const branch = goalBranch(run.task_id);
  let commit: { commit: string };
  let pull: { number: number; url: string };
  try {
    commit = (await toolByName("repo_commit_files")!.run({ branch, message: `${PRODUCT_FILE}: Ziel des Projekts`, files: [{ path: PRODUCT_FILE, content: product }] }, context)) as { commit: string };
    pull = (await toolByName("repo_open_pull_request")!.run({
      branch,
      title: `Ziel des Projekts (${PRODUCT_FILE})`,
      body: `Von Ugur freigegebener Entwurf des Ziels (Fassung ${view.draft?.version ?? 1}). Gegen diese Datei plant die Plattform jedes weitere Vorhaben (ADR 0059).`,
    }, context)) as { number: number; url: string };
  } catch (error) {
    throw new WorkflowError(`GitHub hat die ${PRODUCT_FILE} nicht angenommen: ${error instanceof Error ? error.message : String(error)}. Dein Entwurf bleibt; versuche die Freigabe erneut.`, 502);
  }

  const sha = await goalHash(product);
  await env.DB.prepare("UPDATE projects SET goal_sha = ?, goal_commit = ?, goal_pr_url = ?, goal_at = unixepoch() WHERE tenant_id = ? AND id = ?")
    .bind(sha, commit.commit, pull.url, caller.tenantId, projectId).run();
  const row = { id: run.id, tenant_id: caller.tenantId, task_id: run.task_id, project_id: projectId, status: run.status, kind: "onboarding", step: run.step, rework: 0 };
  await workflowRuns(env.DB).setStatus(row, "done", `Freigegeben von ${caller.actor}`);
  await changedRun(env, row, "done", run.step, "Ziel freigegeben");
  await emit(env, { tenantId: caller.tenantId, projectId, type: "project_goal_approved", data: { sha, commit: commit.commit, pullRequest: pull.url, by: caller.actor } });
  return { goal: { sha, commit: commit.commit, prUrl: pull.url, at: Math.floor(Date.now() / 1000) }, pullRequest: pull.url };
}

export async function handleGoal(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const match = path.match(/^\/api\/projects\/([^/]+)\/goal(?:\/(approve|revise))?$/);
  if (!match) return null;
  const projectId = decodeURIComponent(match[1] ?? "");
  const action = match[2];
  try {
    if (!action && request.method === "GET") return json(await goalView(env, caller.tenantId, projectId));
    if (request.method !== "POST") return json({ error: "Methode nicht erlaubt." }, 405);
    const input = (await request.json().catch(() => ({}))) as { note?: unknown; changes?: unknown };
    if (!action) return json(await startGoal(env, caller, projectId, typeof input.note === "string" ? input.note : ""), 202);
    if (action === "revise") {
      if (typeof input.changes !== "string") return json({ error: "changes ist nötig: was sich am Entwurf ändern soll." }, 400);
      return json(await reviseGoal(env, caller, projectId, input.changes), 202);
    }
    // Writing to the repository: only who may write to GitHub approves.
    if (!caller.scopes.includes("github:write")) return json({ error: "Nur der Owner gibt das Ziel frei." }, 403);
    return json(await approveGoal(env, caller, projectId));
  } catch (error) {
    if (error instanceof WorkflowError) return json({ error: error.message }, error.status);
    throw error;
  }
}
