import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { skillStamp } from "../core/skill.ts";
import { emit } from "../events.ts";
import { githubToken } from "../github/credentials.ts";
import { SKILLS } from "../skills/catalog.ts";
import { parseSkillList } from "../skills/withheld.ts";
import { createTask } from "../work/tasks.ts";
import { transitionStatements } from "../work/transition.ts";
import { pullRequestBranch } from "../workflow/branch.ts";
import { cancelWorkflow, startDelivery, WorkflowError } from "../workflow/engine.ts";
import { argument } from "./retrieval.ts";
import { type Outcome, outcomeOf, type StepRow } from "./scorecard.ts";

/**
 * The regression collection (audit of 02.12.2026, step 1): tasks from real work that are run again and again, each
 * from the same commit, to see whether a change of model, prompt or skill made the agents better or worse.
 *
 * - A **case** is a task with its acceptance criteria, the project it runs in and the commit its branch starts from.
 *   It is taken from a real ticket (best: one that did not pass) or written by the owner.
 * - A **round** runs every active case of a project once, as an ordinary ticket through the ordinary delivery: the
 *   same roles, policy, machines and limits as real work, because that is what is measured. Such a ticket is never
 *   merged, and closing the round closes its pull requests and removes its branches.
 * - The **result** of a case is what happened to its first implementation: the QA passed it, sent it back, handed it
 *   to the owner, or it failed (evaluation/scorecard.ts). Nothing is judged by a model.
 *
 * - The **skill check** (efficiency plan E16): a round may run without some built-in skills. The same cases, once with
 *   a skill and once without, show what it is worth (`skillChecks`): pass rate, tokens, and whether it was read.
 *
 * A round costs real money or plan quota. It never starts by itself.
 */
export const MAX_CASES = 60;
/** How many skills one round may leave out: the fewer, the clearer what the difference comes from. */
export const MAX_WITHOUT = 3;
const SHA = /^[0-9a-f]{40}$/;
const UUID = /^[0-9a-f-]{36}$/;
const PROJECT = /^[a-z0-9-]{1,60}$/;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

interface ProjectRow {
  id: string;
  repo: string | null;
  default_branch: string | null;
  write_mode: string | null;
}

const projectOf = (env: Env, tenantId: string, projectId: string) =>
  env.DB.prepare("SELECT id, repo, default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, projectId).first<ProjectRow>();

async function github<T>(env: Env, tenantId: string, repo: string, path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: T | null }> {
  const token = await githubToken(env, tenantId, repo.split("/")[0] ?? "");
  const response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  return { ok: response.ok, status: response.status, body: response.status === 204 ? null : ((await response.json().catch(() => null)) as T | null) };
}

/** The commit a new case starts from when none is given: where the project's target branch stands now. */
async function headOf(env: Env, tenantId: string, project: ProjectRow): Promise<string | null> {
  if (!project.repo) return null;
  const branch = project.write_mode === "dev-first" ? "dev" : project.default_branch || "main";
  const ref = await github<{ object?: { sha?: string } }>(env, tenantId, project.repo, `/git/ref/heads/${encodeURIComponent(branch)}`).catch(() => null);
  const sha = ref?.body?.object?.sha;
  return sha && SHA.test(sha) ? sha : null;
}

/** The commit the original ticket started from, where a machine recorded it. */
async function recordedBase(env: Env, tenantId: string, taskId: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT data FROM events WHERE tenant_id = ? AND task_id = ? AND type = 'local_implementation' AND data LIKE '%\"started\"%' ORDER BY id LIMIT 1")
    .bind(tenantId, taskId).first<{ data: string | null }>();
  try {
    const base = (JSON.parse(row?.data ?? "{}") as { base?: unknown }).base;
    return typeof base === "string" && SHA.test(base) ? base : null;
  } catch {
    return null;
  }
}

export interface EvalCase {
  id: string;
  projectId: string;
  title: string;
  description: string;
  acceptance: string;
  baseSha: string;
  sourceTaskId: string | null;
  note: string | null;
  active: boolean;
  createdAt: number;
}

interface CaseRow {
  id: string;
  project_id: string;
  title: string;
  description: string;
  acceptance: string;
  base_sha: string;
  source_task_id: string | null;
  note: string | null;
  active: number;
  created_at: number;
}

const toCase = (row: CaseRow): EvalCase => ({ id: row.id, projectId: row.project_id, title: row.title, description: row.description, acceptance: row.acceptance, baseSha: row.base_sha, sourceTaskId: row.source_task_id, note: row.note, active: row.active === 1, createdAt: row.created_at });

export async function listCases(env: Env, tenantId: string, projectId?: string): Promise<EvalCase[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, project_id, title, description, acceptance, base_sha, source_task_id, note, active, created_at FROM eval_cases WHERE tenant_id = ?${projectId ? " AND project_id = ?" : ""} ORDER BY created_at, title`,
  ).bind(tenantId, ...(projectId ? [projectId] : [])).all<CaseRow>();
  return results.map(toCase);
}

/**
 * A new case: from a real ticket (its text, its project, and the commit it started from where that is known) or from
 * what the owner writes. Without a commit it starts where the project's target branch stands now.
 */
export async function createCase(env: Env, caller: Caller, input: Record<string, unknown>): Promise<{ case: EvalCase } | { error: string; status: number }> {
  const sourceTaskId = typeof input.taskId === "string" && UUID.test(input.taskId) ? input.taskId : null;
  const source = sourceTaskId
    ? await env.DB.prepare("SELECT title, description, acceptance_criteria, project_id FROM tasks WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, sourceTaskId)
        .first<{ title: string; description: string | null; acceptance_criteria: string | null; project_id: string | null }>()
    : null;
  if (sourceTaskId && !source) return { error: "Ticket nicht gefunden.", status: 404 };
  const projectId = text(input.projectId, 60) || source?.project_id || "";
  if (!PROJECT.test(projectId)) return { error: "Das Projekt fehlt.", status: 400 };
  const project = await projectOf(env, caller.tenantId, projectId);
  if (!project) return { error: "Projekt nicht gefunden oder nicht aktiv.", status: 404 };
  if (!project.repo) return { error: "Das Projekt hat kein Repository.", status: 400 };
  const title = text(input.title, 180) || (source?.title ?? "").slice(0, 180);
  const acceptance = text(input.acceptance, 4_000) || (source?.acceptance_criteria ?? "").trim();
  if (!title) return { error: "Der Titel fehlt.", status: 400 };
  // Without criteria the QA may only hand the ticket to the owner: such a case would measure nothing.
  if (!acceptance) return { error: "Abnahmekriterien fehlen: Ohne sie kann die QA nicht entscheiden, und die Aufgabe misst nichts.", status: 400 };
  const given = text(input.baseSha, 40).toLowerCase();
  if (given && !SHA.test(given)) return { error: "Der Ausgangsstand ist kein vollständiger Commit (40 Zeichen).", status: 400 };
  const baseSha = given || (sourceTaskId && projectId === source?.project_id ? await recordedBase(env, caller.tenantId, sourceTaskId) : null) || (await headOf(env, caller.tenantId, project));
  if (!baseSha) return { error: "Der Ausgangsstand ließ sich nicht bestimmen. Gib den Commit an.", status: 502 };
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM eval_cases WHERE tenant_id = ?").bind(caller.tenantId).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_CASES) return { error: `Höchstens ${MAX_CASES} Aufgaben; entferne zuerst eine.`, status: 400 };
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO eval_cases (id, tenant_id, project_id, title, description, acceptance, base_sha, source_task_id, note, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, caller.tenantId, projectId, title, text(input.description, 8_000) || (source?.description ?? "").trim(), acceptance, baseSha, sourceTaskId, text(input.note, 500) || null, caller.actor).run();
  const row = (await env.DB.prepare("SELECT id, project_id, title, description, acceptance, base_sha, source_task_id, note, active, created_at FROM eval_cases WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, id).first<CaseRow>())!;
  return { case: toCase(row) };
}

/** How a ticket of a round names itself, and the branch it is told to use: unique per round and case, so no round finds another's work. */
const ticketTitle = (label: string, title: string) => `[Regression ${label}] ${title}`.slice(0, 200);
export const roundBranch = (roundId: string, caseId: string) => `agent/regression-${roundId.slice(0, 8)}-${caseId.slice(0, 8)}`;

async function startReady(env: Env, caller: Caller, roundId: string): Promise<number> {
  // In the order of the cases, so a round always takes them up the same way.
  const { results } = await env.DB.prepare(
    "SELECT t.id FROM tasks t JOIN eval_round_cases rc ON rc.tenant_id = t.tenant_id AND rc.task_id = t.id WHERE t.tenant_id = ? AND t.eval_round_id = ? AND t.status = 'ready' ORDER BY rc.position",
  ).bind(caller.tenantId, roundId).all<{ id: string }>();
  let started = 0;
  for (const { id } of results) {
    try {
      await startDelivery(env, caller, id);
      started += 1;
    } catch (error) {
      // No room or no budget now (the owner's limits): the rest waits and is taken up when a ticket of the round ends.
      if (error instanceof WorkflowError && error.status === 429) break;
      if (!(error instanceof WorkflowError)) console.error("regression ticket not started", error instanceof Error ? error.message : error);
    }
  }
  return started;
}

/** Tickets of running rounds that wait for room: called when work ends and by the maintenance run. Never fails its caller. */
export async function continueRounds(env: Env, tenantId?: string): Promise<number> {
  try {
    const { results } = await env.DB.prepare(`SELECT id, tenant_id, created_by FROM eval_rounds WHERE status = 'running'${tenantId ? " AND tenant_id = ?" : ""} ORDER BY created_at LIMIT 20`)
      .bind(...(tenantId ? [tenantId] : [])).all<{ id: string; tenant_id: string; created_by: string }>();
    let started = 0;
    for (const round of results) started += await startReady(env, { tenantId: round.tenant_id, actor: round.created_by, scopes: [] } as unknown as Caller, round.id);
    return started;
  } catch (error) {
    console.error("regression rounds not continued", error instanceof Error ? error.message : error);
    return 0;
  }
}

/** Starts a round: one ticket per active case of the project, each from its case's commit. */
export async function startRound(env: Env, caller: Caller, input: Record<string, unknown>): Promise<{ roundId: string; tickets: number; started: number } | { error: string; status: number }> {
  const projectId = text(input.projectId, 60);
  if (!PROJECT.test(projectId) || !(await projectOf(env, caller.tenantId, projectId))) return { error: "Projekt nicht gefunden oder nicht aktiv.", status: 404 };
  const without = [...new Set(Array.isArray(input.withoutSkills) ? input.withoutSkills.filter((entry): entry is string => typeof entry === "string") : [])];
  const unknown = without.filter((id) => !SKILLS.some((skill) => skill.id === id));
  if (unknown.length) return { error: `Kein eingebauter Skill: ${unknown.join(", ").slice(0, 200)}.`, status: 400 };
  if (without.length > MAX_WITHOUT) return { error: `Höchstens ${MAX_WITHOUT} Skills je Runde weglassen, sonst ist nicht zu sagen, woran der Unterschied liegt.`, status: 400 };
  const label = text(input.label, 40) || (without.length ? `ohne ${without.join(", ")}`.slice(0, 40) : new Date().toISOString().slice(0, 16).replace("T", " "));
  if (!/^[^\p{C}<>"'`\\[\]]{1,40}$/u.test(label)) return { error: "Bezeichnung: 1 bis 40 Zeichen, ohne Klammern, Anführungszeichen und Steuerzeichen.", status: 400 };
  const open = await env.DB.prepare("SELECT 1 FROM eval_rounds WHERE tenant_id = ? AND project_id = ? AND status = 'running'").bind(caller.tenantId, projectId).first();
  if (open) return { error: "In diesem Projekt läuft schon eine Runde. Schließe sie zuerst ab.", status: 409 };
  const cases = (await listCases(env, caller.tenantId, projectId)).filter((entry) => entry.active);
  if (!cases.length) return { error: "Keine aktive Aufgabe in diesem Projekt.", status: 400 };

  const roundId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO eval_rounds (id, tenant_id, project_id, label, created_by, without_skills, skill_stamps) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(roundId, caller.tenantId, projectId, label, caller.actor, without.length ? JSON.stringify(without) : null, JSON.stringify(currentStamps())).run();
  let tickets = 0;
  for (const entry of cases) {
    const branch = roundBranch(roundId, entry.id);
    const created = await createTask(env, caller, {
      title: ticketTitle(label, entry.title),
      description: `${entry.description}\n\nDas ist eine Aufgabe der Regressionssammlung. Arbeite auf dem Branch ${branch} und auf keinem anderen. Der Pull Request wird nie gemergt.`.trim(),
      acceptanceCriteria: entry.acceptance,
      projectId,
    });
    if ("error" in created) {
      console.error("regression ticket not created", created.error);
      continue;
    }
    await env.DB.batch([
      ...transitionStatements(env, {
        tenantId: caller.tenantId, taskId: created.task.id, from: ["backlog"], to: "ready", source: "workflow", actor: caller.actor, reason: "Regressionsrunde",
        set: { sql: "base_sha = ?, eval_round_id = ?", binds: [entry.baseSha, roundId] },
      }),
      env.DB.prepare("INSERT INTO eval_round_cases (tenant_id, round_id, case_id, task_id, position) VALUES (?, ?, ?, ?, ?)").bind(caller.tenantId, roundId, entry.id, created.task.id, tickets),
    ]);
    tickets += 1;
  }
  await emit(env, { tenantId: caller.tenantId, projectId, type: "regression_round", data: { change: "started", roundId, label, tickets, without, by: caller.actor } });
  return { roundId, tickets, started: await startReady(env, caller, roundId) };
}

export interface CaseResult {
  caseId: string;
  title: string;
  taskId: string;
  /** What became of the first implementation. */
  outcome: Outcome;
  /** The QA passed it in the end, whatever happened before. */
  passed: boolean;
  attempts: number;
  model: string | null;
  place: "cloud" | "machine" | null;
  costUsd: number;
  minutes: number | null;
  threadId: string | null;
  /**
   * Tool calls and distinct files read with repo_read_file over all runs of the ticket (knowledge plan, W1): what a
   * better search should lower. Null where the implementation ran on a machine, whose CLI reads without our tools.
   */
  toolCalls: number | null;
  filesRead: number | null;
  /** Tokens in and out over all runs of the ticket, as the platform counted them; a CLI on a machine may report none. */
  tokens: number;
  /** The skills the agents of the ticket read with skill_read. */
  skillReads: string[];
}

export interface RoundView {
  id: string;
  projectId: string;
  label: string;
  status: "running" | "closed";
  createdAt: number;
  closedAt: number | null;
  results: CaseResult[];
  /** Over the decided cases: passed at the first try, and passed in the end. Null while nothing is decided. */
  firstPass: number | null;
  finalPass: number | null;
  costUsd: number;
  /** Means over the cases measured in the cloud; null while there is none. */
  meanToolCalls: number | null;
  meanFilesRead: number | null;
  /** The built-in skills the tickets of this round worked without (E16). */
  withoutSkills: string[];
  /** Built-in skills whose text changed since the round began; empty for rounds from before E16, which recorded none. */
  changedSkills: string[];
  /** Mean tokens per decided case. */
  meanTokens: number | null;
}

interface ResultRow {
  case_id: string;
  title: string;
  task_id: string;
  step_id: string | null;
  run_id: string | null;
  step: string | null;
  thread_id: string | null;
  attempt: number | null;
  status: string | null;
  started_at: number | null;
  finished_at: number | null;
  verdict: string | null;
  provider: string | null;
  model: string | null;
  seat_id: string | null;
  cost_usd: number | null;
  tokens?: number | null;
}

export interface RunMeasure {
  toolCalls: number;
  filesRead: number;
  skillReads?: string[];
}

const currentStamps = (): Record<string, string> => Object.fromEntries(SKILLS.map((skill) => [skill.id, skillStamp(skill)]));

/** Tool calls and distinct files read per ticket, from the tool calls of its runs. */
export function runMeasures(rows: readonly { task_id: string; tool: string; args_preview: string | null }[]): Map<string, RunMeasure> {
  const calls = new Map<string, number>();
  const files = new Map<string, Set<string>>();
  const skills = new Map<string, Set<string>>();
  for (const row of rows) {
    calls.set(row.task_id, (calls.get(row.task_id) ?? 0) + 1);
    const skill = row.tool === "skill_read" ? argument(row.args_preview, "name") : null;
    if (skill) skills.set(row.task_id, (skills.get(row.task_id) ?? new Set()).add(skill));
    const path = row.tool === "repo_read_file" ? argument(row.args_preview, "path")?.replace(/^\.?\/+/, "") : null;
    if (path) files.set(row.task_id, (files.get(row.task_id) ?? new Set()).add(path));
  }
  return new Map([...calls].map(([taskId, toolCalls]) => [taskId, { toolCalls, filesRead: files.get(taskId)?.size ?? 0, skillReads: [...(skills.get(taskId) ?? [])].sort() }]));
}

const meanOf = (values: number[]) => (values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null);

/** The result of every case of a round, from the steps its ticket took and the tool calls of its runs. */
export function caseResults(rows: readonly ResultRow[], measures: ReadonlyMap<string, RunMeasure> = new Map()): CaseResult[] {
  const byCase = new Map<string, ResultRow[]>();
  for (const row of rows) byCase.set(row.case_id, [...(byCase.get(row.case_id) ?? []), row]);
  return [...byCase.values()].map((list) => {
    const first = list[0]!;
    const steps: StepRow[] = list
      .filter((row) => row.step_id)
      .map((row) => ({
        stepId: row.step_id!, runId: row.run_id ?? "", kind: "delivery", step: row.step ?? "", agentId: "", threadId: row.thread_id ?? "", attempt: Number(row.attempt ?? 1), status: row.status ?? "", summary: null,
        startedAt: Number(row.started_at ?? 0), finishedAt: row.finished_at === null ? null : Number(row.finished_at), taskId: row.task_id, title: row.title, projectId: null,
        provider: row.provider, model: row.model, seatId: row.seat_id, costUsd: Number(row.cost_usd ?? 0), verdict: row.verdict,
      }))
      .sort((left, right) => left.startedAt - right.startedAt);
    const implementations = steps.filter((entry) => entry.step === "implement");
    const start = implementations[0];
    const outcome: Outcome = start ? outcomeOf(start, steps.slice(steps.indexOf(start) + 1).find((entry) => entry.step === "qa")) : "open";
    const ends = steps.map((entry) => entry.finishedAt).filter((value): value is number => value !== null);
    const place = start ? (start.seatId?.startsWith("node:") ? "machine" : "cloud") : null;
    const measure = place === "cloud" ? (measures.get(first.task_id) ?? { toolCalls: 0, filesRead: 0 }) : null;
    return {
      caseId: first.case_id,
      title: first.title,
      taskId: first.task_id,
      outcome,
      passed: steps.some((entry) => entry.step === "qa" && entry.verdict === "pass"),
      attempts: implementations.length,
      model: start?.model ? `${start.provider ?? "?"}/${start.model}` : null,
      place,
      costUsd: Math.round(steps.reduce((sum, entry) => sum + entry.costUsd, 0) * 10_000) / 10_000,
      minutes: start && ends.length ? Math.round(((Math.max(...ends) - start.startedAt) / 60) * 10) / 10 : null,
      threadId: start?.threadId ?? null,
      toolCalls: measure?.toolCalls ?? null,
      filesRead: measure?.filesRead ?? null,
      tokens: list.reduce((sum, row) => sum + Number(row.tokens ?? 0), 0),
      skillReads: measures.get(first.task_id)?.skillReads ?? [],
    };
  });
}

export async function listRounds(env: Env, tenantId: string, projectId?: string): Promise<RoundView[]> {
  const { results: rounds } = await env.DB.prepare(
    `SELECT id, project_id, label, status, created_at, closed_at, without_skills, skill_stamps FROM eval_rounds WHERE tenant_id = ?${projectId ? " AND project_id = ?" : ""} ORDER BY created_at DESC LIMIT 12`,
  ).bind(tenantId, ...(projectId ? [projectId] : [])).all<{ id: string; project_id: string; label: string; status: "running" | "closed"; created_at: number; closed_at: number | null; without_skills: string | null; skill_stamps: string | null }>();
  const views: RoundView[] = [];
  const now = currentStamps();
  for (const round of rounds) {
    const { results } = await env.DB.prepare(
      `SELECT rc.case_id, c.title, rc.task_id, s.id AS step_id, s.run_id, s.step, s.thread_id, s.attempt, s.status, s.started_at, s.finished_at, tr.verdict,
              (SELECT mc.provider FROM model_calls mc WHERE mc.tenant_id = rc.tenant_id AND mc.thread_id = s.thread_id AND mc.status = 'ok' ORDER BY mc.id DESC LIMIT 1) AS provider,
              (SELECT mc.model FROM model_calls mc WHERE mc.tenant_id = rc.tenant_id AND mc.thread_id = s.thread_id AND mc.status = 'ok' ORDER BY mc.id DESC LIMIT 1) AS model,
              (SELECT ru.seat_id FROM runs ru WHERE ru.tenant_id = rc.tenant_id AND ru.thread_id = s.thread_id ORDER BY ru.started_at DESC LIMIT 1) AS seat_id,
              (SELECT COALESCE(SUM(ru.cost_usd), 0) FROM runs ru WHERE ru.tenant_id = rc.tenant_id AND ru.thread_id = s.thread_id) AS cost_usd,
              (SELECT COALESCE(SUM(ru.tokens_in + ru.tokens_out), 0) FROM runs ru WHERE ru.tenant_id = rc.tenant_id AND ru.thread_id = s.thread_id) AS tokens
         FROM eval_round_cases rc
         JOIN eval_cases c ON c.tenant_id = rc.tenant_id AND c.id = rc.case_id
         LEFT JOIN workflow_runs wr ON wr.tenant_id = rc.tenant_id AND wr.task_id = rc.task_id
         LEFT JOIN workflow_steps s ON s.tenant_id = rc.tenant_id AND s.run_id = wr.id
         LEFT JOIN task_reviews tr ON tr.tenant_id = rc.tenant_id AND tr.thread_id = s.thread_id
        WHERE rc.tenant_id = ? AND rc.round_id = ? ORDER BY rc.position, s.started_at`,
    ).bind(tenantId, round.id).all<ResultRow>();
    const { results: calls } = await env.DB.prepare(
      `SELECT r.task_id, c.tool, c.args_preview FROM tool_calls c JOIN runs r ON r.tenant_id = c.tenant_id AND r.id = c.run_id
        WHERE c.tenant_id = ? AND r.task_id IN (SELECT task_id FROM eval_round_cases WHERE tenant_id = ? AND round_id = ?)`,
    ).bind(tenantId, tenantId, round.id).all<{ task_id: string; tool: string; args_preview: string | null }>();
    const cases = caseResults(results, runMeasures(calls));
    const measured = cases.filter((entry) => entry.toolCalls !== null && entry.outcome !== "open");
    const decided = cases.filter((entry) => entry.outcome !== "open");
    const share = (count: number) => (decided.length ? Math.round((count / decided.length) * 100) / 100 : null);
    views.push({
      id: round.id, projectId: round.project_id, label: round.label, status: round.status, createdAt: round.created_at, closedAt: round.closed_at, results: cases,
      firstPass: share(decided.filter((entry) => entry.outcome === "accepted").length),
      finalPass: share(decided.filter((entry) => entry.passed).length),
      costUsd: Math.round(cases.reduce((sum, entry) => sum + entry.costUsd, 0) * 10_000) / 10_000,
      meanToolCalls: meanOf(measured.map((entry) => entry.toolCalls ?? 0)),
      meanFilesRead: meanOf(measured.map((entry) => entry.filesRead ?? 0)),
      withoutSkills: parseSkillList(round.without_skills),
      changedSkills: changedSince(round.skill_stamps, now),
      meanTokens: decided.length ? Math.round(decided.reduce((sum, entry) => sum + entry.tokens, 0) / decided.length) : null,
    });
  }
  return views;
}

/** The skills whose stamp at the start of a round is not the one of now; a skill added since counts as changed. */
function changedSince(stamps: string | null, now: Record<string, string>): string[] {
  if (!stamps) return [];
  try {
    const then = JSON.parse(stamps) as Record<string, string>;
    return Object.keys(now).filter((id) => then[id] !== now[id]).sort();
  } catch {
    return [];
  }
}

export interface SkillCheck {
  skill: string;
  projectId: string;
  /** The newest round that left the skill out, and the newest of the same project that had it. */
  withRound: { id: string; label: string };
  withoutRound: { id: string; label: string };
  /** Cases decided in both rounds: only they are compared. */
  cases: number;
  firstPass: { with: number; without: number };
  finalPass: { with: number; without: number };
  meanTokens: { with: number; without: number };
  /** In how many of those cases an agent read the skill with skill_read, in the round that had it. */
  reads: number;
  /** The skill's text changed since one of the two rounds began: the numbers describe an older skill. */
  stale: boolean;
  /** Both rounds were implemented by the same models, case by case; otherwise the difference may be the model's. */
  sameModels: boolean;
}

/**
 * What each skill is worth, from pairs of rounds (E16): for every skill a round left out, that round against the
 * newest round of the same project that had the skill, over the cases both decided. Nothing is judged by a model, and
 * with few cases a difference is an indication, not a proof: `cases` says how few.
 */
export function skillChecks(rounds: readonly RoundView[]): SkillCheck[] {
  const checks: SkillCheck[] = [];
  const seen = new Set<string>();
  const decided = (round: RoundView) => new Map(round.results.filter((entry) => entry.outcome !== "open").map((entry) => [entry.caseId, entry]));
  const share = (count: number, of: number) => Math.round((count / of) * 100) / 100;
  // Newest first, as listRounds returns them.
  for (const without of rounds) {
    for (const skill of without.withoutSkills) {
      const key = `${without.projectId}:${skill}`;
      if (seen.has(key)) continue;
      const withIt = rounds.find((round) => round.projectId === without.projectId && round.id !== without.id && !round.withoutSkills.includes(skill) && round.results.some((entry) => entry.outcome !== "open"));
      if (!withIt) continue;
      const left = decided(withIt);
      const right = decided(without);
      const common = [...left.keys()].filter((caseId) => right.has(caseId));
      if (!common.length) continue;
      seen.add(key);
      const pick = (side: Map<string, CaseResult>) => common.map((caseId) => side.get(caseId)!);
      const figures = (list: CaseResult[]) => ({
        first: share(list.filter((entry) => entry.outcome === "accepted").length, list.length),
        final: share(list.filter((entry) => entry.passed).length, list.length),
        tokens: Math.round(list.reduce((sum, entry) => sum + entry.tokens, 0) / list.length),
      });
      const a = figures(pick(left));
      const b = figures(pick(right));
      checks.push({
        skill, projectId: without.projectId, withRound: { id: withIt.id, label: withIt.label }, withoutRound: { id: without.id, label: without.label }, cases: common.length,
        firstPass: { with: a.first, without: b.first }, finalPass: { with: a.final, without: b.final }, meanTokens: { with: a.tokens, without: b.tokens },
        reads: pick(left).filter((entry) => entry.skillReads.includes(skill)).length,
        stale: withIt.changedSkills.includes(skill) || without.changedSkills.includes(skill),
        sameModels: common.every((caseId) => left.get(caseId)!.model === right.get(caseId)!.model),
      });
    }
  }
  return checks;
}

/**
 * Ends a round: what still runs is cancelled, every pull request of the round is closed and its branch removed, and
 * the tickets leave the board. The results stay. Cleaning up at GitHub is best effort; a branch that stayed is named.
 */
export async function closeRound(env: Env, caller: Caller, roundId: string): Promise<{ closed: true; left: string[] } | { error: string; status: number }> {
  const round = await env.DB.prepare("SELECT id, project_id, status FROM eval_rounds WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, roundId).first<{ id: string; project_id: string; status: string }>();
  if (!round) return { error: "Runde nicht gefunden.", status: 404 };
  if (round.status === "closed") return { closed: true, left: [] };
  const project = await projectOf(env, caller.tenantId, round.project_id);
  const { results: tickets } = await env.DB.prepare("SELECT task_id, case_id FROM eval_round_cases WHERE tenant_id = ? AND round_id = ?").bind(caller.tenantId, roundId).all<{ task_id: string; case_id: string }>();
  const left: string[] = [];
  for (const ticket of tickets) {
    await cancelWorkflow(env, caller, ticket.task_id).catch(() => undefined);
    const run = await env.DB.prepare("SELECT id, tenant_id, task_id, project_id, kind, status, step, rework FROM workflow_runs WHERE tenant_id = ? AND task_id = ? ORDER BY created_at DESC LIMIT 1")
      .bind(caller.tenantId, ticket.task_id).first<Parameters<typeof pullRequestBranch>[1]>();
    // The branch the agent really used, and the one it was told to use: both go.
    const branches = new Set([roundBranch(roundId, ticket.case_id), ...(run ? [await pullRequestBranch(env, run).catch(() => null)] : [])].filter((branch): branch is string => Boolean(branch)));
    if (!project?.repo) continue;
    const owner = project.repo.split("/")[0] ?? "";
    for (const branch of branches) {
      try {
        const pulls = await github<{ number: number }[]>(env, caller.tenantId, project.repo, `/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=5`);
        for (const pull of pulls.body ?? []) await github(env, caller.tenantId, project.repo, `/pulls/${pull.number}`, { method: "PATCH", body: JSON.stringify({ state: "closed" }) });
        const removed = await github(env, caller.tenantId, project.repo, `/git/refs/heads/${branch}`, { method: "DELETE" });
        // 422 or 404: there never was such a branch.
        if (!removed.ok && ![404, 422].includes(removed.status)) left.push(branch);
      } catch {
        left.push(branch);
      }
    }
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE eval_rounds SET status = 'closed', closed_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, roundId),
    // Off the board without the side effects of an accepted ticket: nothing was delivered.
    ...transitionStatements(env, {
      tenantId: caller.tenantId, where: { sql: "eval_round_id = ?", binds: [roundId] }, from: "any", to: "done", source: "workflow", actor: caller.actor, reason: "Regressionsrunde geschlossen",
    }),
  ]);
  await emit(env, { tenantId: caller.tenantId, projectId: round.project_id, type: "regression_round", data: { change: "closed", roundId, left, by: caller.actor } });
  return { closed: true, left };
}

/**
 * GET    /api/regression                     cases and the latest rounds with their results (?project=)
 * POST   /api/regression/cases               a new case ({ taskId } from a ticket, or title, acceptance, projectId; baseSha optional)
 * PUT    /api/regression/cases/:id           switch a case on or off ({ active })
 * DELETE /api/regression/cases/:id           remove a case; results of past rounds stay
 * POST   /api/regression/rounds              start a round ({ projectId, label?, withoutSkills? }: built-in skills the round works without, E16)
 * POST   /api/regression/rounds/:id/close    end it and clean up
 * Everything but reading is the owner's: a round spends his money or his plan's quota.
 */
export async function handleRegression(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (!path.startsWith("/api/regression")) return null;
  const method = request.method;
  if (path === "/api/regression" && method === "GET") {
    const project = new URL(request.url).searchParams.get("project") ?? undefined;
    const scope = project && PROJECT.test(project) ? project : undefined;
    const rounds = await listRounds(env, caller.tenantId, scope);
    return json({
      cases: await listCases(env, caller.tenantId, scope), rounds, limit: MAX_CASES,
      // The skill check (E16): what can be left out, and what the rounds so far say about each skill.
      skills: SKILLS.map((skill) => ({ id: skill.id, onDemand: skill.load === "demand" })), skillChecks: skillChecks(rounds),
    });
  }
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner pflegt die Regressionssammlung und startet Runden." }, 403);
  if (path === "/api/regression/cases" && method === "POST") {
    const created = await createCase(env, caller, await body(request));
    return "error" in created ? json({ error: created.error }, created.status) : json(created.case, 201);
  }
  const one = path.match(/^\/api\/regression\/cases\/([0-9a-f-]{36})$/);
  if (one && method === "PUT") {
    const changed = await env.DB.prepare("UPDATE eval_cases SET active = ? WHERE tenant_id = ? AND id = ?").bind((await body(request)).active === false ? 0 : 1, caller.tenantId, one[1]).run();
    return changed.meta.changes ? json({ ok: true }) : json({ error: "Aufgabe nicht gefunden." }, 404);
  }
  if (one && method === "DELETE") {
    const removed = await env.DB.prepare("DELETE FROM eval_cases WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, one[1]).run();
    return removed.meta.changes ? json({ ok: true }) : json({ error: "Aufgabe nicht gefunden." }, 404);
  }
  if (path === "/api/regression/rounds" && method === "POST") {
    const started = await startRound(env, caller, await body(request));
    return "error" in started ? json({ error: started.error }, started.status) : json(started, 201);
  }
  const close = path.match(/^\/api\/regression\/rounds\/([0-9a-f-]{36})\/close$/);
  if (close && method === "POST") {
    const closed = await closeRound(env, caller, close[1] ?? "");
    return "error" in closed ? json({ error: closed.error }, closed.status) : json(closed);
  }
  return json({ error: "Nicht gefunden" }, 404);
}
