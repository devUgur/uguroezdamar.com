import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { approvePlanning, approveReview, cancelWorkflow, listWorkflows, publishBacklog, retryWorkflow, revisePlanning, skipReview, startPlanning, WorkflowError } from "../workflow/engine.ts";
import { REVIEW_STEP, patchIn } from "../workflow/review.ts";
import { patchLines, patchProblems } from "./plan-patch.ts";
import { PLANNER } from "../workflow/planning.ts";
import { CHANGE_REQUEST, planOf } from "./plan.ts";
import { createTask } from "./tasks.ts";
import { answerOptions, questionKind } from "./questions.ts";

/**
 * Initiatives (ADR 0041): Ugur describes what he wants; the team plans it. An initiative is a task of kind
 * "initiative"; its planning runs as the workflow "planning". These routes start it, answer its questions, show its
 * artifacts and its plan, and let Ugur send the plan back with change requests or approve it.
 */
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export async function createInitiative(env: Env, caller: Caller, input: { projectId: string; title: string; brief: string }): Promise<{ initiativeId: string } | { error: string }> {
  const brief = input.brief.trim();
  if (brief.length < 20) return { error: "Beschreibe das Vorhaben in ein paar Sätzen (mindestens 20 Zeichen)." };
  const created = await createTask(env, caller, { kind: "initiative", projectId: input.projectId, title: input.title, description: brief.slice(0, 10_000), priority: "normal" });
  if ("error" in created) return created;
  try {
    await startPlanning(env, caller, created.task.id);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Die Planung konnte nicht starten." };
  }
  return { initiativeId: created.task.id };
}

export interface ReviewPatchView {
  /** The review's reasons, without the block. */
  reasons: string;
  /** One line per operation; empty when nothing changes or the patch cannot be read. */
  lines: string[];
  /** Why it cannot be applied as it is; empty when it can. */
  problems: string[];
}

async function reviewPatchView(env: Env, tenantId: string, initiativeId: string, content: string): Promise<ReviewPatchView> {
  const found = patchIn(content);
  if (!found.patch) return { reasons: found.text, lines: [], problems: content ? found.problems : [] };
  const plan = await planOf(env, tenantId, initiativeId);
  return { reasons: found.text, lines: patchLines(found.patch, plan), problems: patchProblems(found.patch, plan) };
}

interface InitiativeRow {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  created_by: string | null;
  created_at: number;
}

export async function handleInitiatives(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path === "/api/initiatives" && request.method === "POST") {
    const input = (await request.json().catch(() => ({}))) as { projectId?: unknown; title?: unknown; brief?: unknown };
    if (typeof input.projectId !== "string" || typeof input.title !== "string" || typeof input.brief !== "string") return json({ error: "projectId, title und brief sind nötig." }, 400);
    const result = await createInitiative(env, caller, { projectId: input.projectId, title: input.title, brief: input.brief });
    return "error" in result ? json({ error: result.error }, 400) : json(result, 202);
  }

  if (path === "/api/initiatives" && request.method === "GET") {
    const projectId = new URL(request.url).searchParams.get("project");
    const [initiatives, workflows, reviews, questions, artifacts, counts] = await Promise.all([
      // The goal of a project is no initiative to plan; it has its own place on the project page (projects/goal.ts).
      env.DB.prepare(`SELECT id, project_id, title, description, created_by, created_at FROM tasks t WHERE tenant_id = ? AND kind = 'initiative' AND (? IS NULL OR project_id = ?)
          AND NOT EXISTS (SELECT 1 FROM workflow_runs r WHERE r.tenant_id = t.tenant_id AND r.task_id = t.id AND r.kind = 'onboarding')
        ORDER BY created_at DESC LIMIT 50`)
        .bind(caller.tenantId, projectId, projectId).all<InitiativeRow>(),
      listWorkflows(env, caller.tenantId, "planning"),
      listWorkflows(env, caller.tenantId, "review"),
      env.DB.prepare("SELECT id, initiative_id, question, why, proposal, kind, options, answer, asked_by FROM owner_questions WHERE tenant_id = ? ORDER BY created_at").bind(caller.tenantId).all<Record<string, string | null>>(),
      env.DB.prepare(
        `SELECT a.initiative_id, a.kind, a.version, a.content, a.agent_id, a.created_at FROM planning_artifacts a
          WHERE a.tenant_id = ? AND a.kind <> ? AND a.version = (SELECT MAX(b.version) FROM planning_artifacts b WHERE b.tenant_id = a.tenant_id AND b.initiative_id = a.initiative_id AND b.kind = a.kind)
          ORDER BY a.id`,
      ).bind(caller.tenantId, CHANGE_REQUEST).all<{ initiative_id: string; kind: string; version: number; content: string; agent_id: string | null; created_at: number }>(),
      env.DB.prepare(
        `SELECT root.id AS initiative_id, t.kind, COUNT(*) AS n FROM tasks root
           JOIN tasks e ON e.tenant_id = root.tenant_id AND e.parent_id = root.id
           JOIN tasks t ON t.tenant_id = root.tenant_id AND (t.id = e.id OR t.parent_id = e.id)
          WHERE root.tenant_id = ? AND root.kind = 'initiative' GROUP BY root.id, t.kind`,
      ).bind(caller.tenantId).all<{ initiative_id: string; kind: string; n: number }>(),
    ]);
    // The review waiting for Ugur (ADR 0059, Z4): its patch in his words, checked against the plan as it is now.
    const patches = new Map<string, ReviewPatchView>();
    for (const review of reviews.filter((entry) => entry.status === "awaiting_acceptance" || entry.status === "waiting_owner")) {
      if (patches.has(review.taskId)) continue;
      const content = artifacts.results.find((artifact) => artifact.initiative_id === review.taskId && artifact.kind === REVIEW_STEP)?.content ?? "";
      patches.set(review.taskId, await reviewPatchView(env, caller.tenantId, review.taskId, content));
    }
    return json(initiatives.results.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      title: row.title,
      brief: row.description,
      createdBy: row.created_by,
      createdAt: row.created_at,
      planning: workflows.find((workflow) => workflow.taskId === row.id) ?? null,
      review: reviews.find((workflow) => workflow.taskId === row.id) ?? null,
      patch: patches.get(row.id) ?? null,
      questions: questions.results
        .filter((question) => question.initiative_id === row.id)
        .map((question) => ({
          id: question.id,
          question: question.question,
          why: question.why,
          proposal: question.proposal,
          kind: questionKind(question.kind ?? null),
          options: answerOptions(question.kind ?? null, question.options ?? null),
          answer: question.answer,
          askedBy: question.asked_by,
        })),
      artifacts: artifacts.results
        .filter((artifact) => artifact.initiative_id === row.id)
        .map((artifact) => ({ kind: artifact.kind, version: artifact.version, content: artifact.content, agentId: artifact.agent_id, createdAt: artifact.created_at })),
      backlog: Object.fromEntries(counts.results.filter((count) => count.initiative_id === row.id).map((count) => [count.kind, count.n])),
    })));
  }

  // The plan Ugur reads before he approves: sprints with goal, tickets, criteria and dependencies.
  const plan = path.match(/^\/api\/initiatives\/([0-9a-f-]{36})\/plan$/);
  if (plan && request.method === "GET") {
    const id = plan[1] ?? "";
    const initiative = await env.DB.prepare("SELECT 1 FROM tasks WHERE tenant_id = ? AND id = ? AND kind = 'initiative'").bind(caller.tenantId, id).first();
    return initiative ? json(await planOf(env, caller.tenantId, id)) : json({ error: "Vorhaben nicht gefunden." }, 404);
  }

  // The conversation with the planner about this plan: bound to the initiative, found again on the next visit.
  const talk = path.match(/^\/api\/initiatives\/([0-9a-f-]{36})\/conversation$/);
  if (talk && request.method === "POST") {
    const id = talk[1] ?? "";
    const [initiative, planner, existing] = await Promise.all([
      env.DB.prepare("SELECT project_id, title FROM tasks WHERE tenant_id = ? AND id = ? AND kind = 'initiative'").bind(caller.tenantId, id).first<{ project_id: string; title: string }>(),
      env.DB.prepare("SELECT 1 FROM agents WHERE id = ? AND active = 1").bind(PLANNER).first(),
      // A step of the planning has a thread on the initiative too; the conversation is the one that is no step.
      env.DB.prepare(
        `SELECT h.id FROM threads h WHERE h.tenant_id = ? AND h.task_id = ? AND h.agent_id = ? AND h.archived = 0
            AND NOT EXISTS (SELECT 1 FROM workflow_steps s WHERE s.tenant_id = h.tenant_id AND s.thread_id = h.id)
          ORDER BY h.updated_at DESC LIMIT 1`,
      ).bind(caller.tenantId, id, PLANNER).first<{ id: string }>(),
    ]);
    if (!initiative) return json({ error: "Vorhaben nicht gefunden." }, 404);
    if (existing) return json({ threadId: existing.id, created: false });
    if (!planner) return json({ error: "Der Planer ist pausiert." }, 409);
    const threadId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, task_id, title, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(threadId, caller.tenantId, PLANNER, initiative.project_id, id, `Plan besprechen: ${initiative.title}`.slice(0, 120), caller.actor)
      .run();
    return json({ threadId, created: true }, 201);
  }

  // The review after a sprint (ADR 0059, Z4): apply its patch, or go on without it.
  const review = path.match(/^\/api\/initiatives\/([0-9a-f-]{36})\/review\/(approve|skip)$/);
  if (review && request.method === "POST") {
    try {
      return json(review[2] === "approve" ? await approveReview(env, caller, review[1] ?? "") : await skipReview(env, caller, review[1] ?? ""));
    } catch (error) {
      if (error instanceof WorkflowError) return json({ error: error.message }, error.status);
      throw error;
    }
  }

  const match = path.match(/^\/api\/initiatives\/([0-9a-f-]{36})\/(answers|approve|revise|cancel|publish)$/);
  if (!match || request.method !== "POST") return null;
  const initiativeId = match[1] ?? "";
  try {
    if (match[2] === "revise") {
      const input = (await request.json().catch(() => ({}))) as { changes?: unknown };
      if (typeof input.changes !== "string") return json({ error: "changes ist nötig: was sich am Plan ändern soll." }, 400);
      return json(await revisePlanning(env, caller, initiativeId, input.changes), 202);
    }
    if (match[2] === "answers") {
      const input = (await request.json().catch(() => ({}))) as { answers?: { id?: unknown; answer?: unknown }[] };
      const answers = (input.answers ?? []).filter((entry) => typeof entry.id === "string" && typeof entry.answer === "string" && entry.answer.trim());
      if (!answers.length) return json({ error: "Keine Antworten." }, 400);
      await env.DB.batch(
        answers.map((entry) =>
          env.DB.prepare("UPDATE owner_questions SET answer = ?, answered_at = unixepoch() WHERE tenant_id = ? AND id = ? AND initiative_id = ?")
            .bind(String(entry.answer).trim().slice(0, 4_000), caller.tenantId, entry.id, initiativeId),
        ),
      );
      const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM owner_questions WHERE tenant_id = ? AND initiative_id = ? AND answer IS NULL").bind(caller.tenantId, initiativeId).first<{ n: number }>();
      // All answered: the step that asked runs again with the answers in its prompt.
      if (!open?.n) await retryWorkflow(env, caller, initiativeId, "Ugur hat deine Rückfragen beantwortet (siehe „Ugurs Antworten“). Arbeite den Schritt damit vollständig aus.").catch((error) => {
        if (!(error instanceof WorkflowError)) throw error;
      });
      return json({ ok: true, open: open?.n ?? 0 });
    }
    if (match[2] === "approve") return json(await approvePlanning(env, caller, initiativeId));
    // Tickets still without an issue get one, e.g. after GitHub refused the first time (durchstich D2).
    if (match[2] === "publish") {
      if (!caller.scopes.includes("github:write")) return json({ error: "Nur der Owner darf Tickets nach GitHub übertragen." }, 403);
      return json(await publishBacklog(env, caller, initiativeId));
    }
    await cancelWorkflow(env, caller, initiativeId);
    return json({ ok: true });
  } catch (error) {
    if (error instanceof WorkflowError) return json({ error: error.message }, error.status);
    throw error;
  }
}
