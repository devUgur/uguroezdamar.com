import type { Env } from "../env.ts";

/**
 * How well the agents work, measured on the work they really did (audit of 02.12.2026, step 1). Nothing is judged by a
 * model here: an implementation counts by what happened to it next. The QA passed it, sent it back, handed it to the
 * owner, or it never got that far. Grouped by who did it with which model and where, so a change of model, prompt or
 * skill shows up as a number instead of an impression.
 */
export type Outcome = "accepted" | "rework" | "owner" | "failed" | "open";

/** One finished workflow step, as the tables have it. */
export interface StepRow {
  stepId: string;
  runId: string;
  kind: string;
  step: string;
  agentId: string;
  threadId: string;
  attempt: number;
  status: string;
  summary: string | null;
  startedAt: number;
  finishedAt: number | null;
  taskId: string | null;
  title: string | null;
  projectId: string | null;
  provider: string | null;
  model: string | null;
  seatId: string | null;
  costUsd: number;
  /** The QA's verdict, on a QA step. */
  verdict: string | null;
}

export interface ScoreGroup {
  agentId: string;
  /** "provider/model", or "unbekannt" when no model call was recorded for the step. */
  model: string;
  place: "cloud" | "machine";
  steps: number;
  accepted: number;
  rework: number;
  owner: number;
  failed: number;
  open: number;
  /** accepted / decided; null while nothing is decided. */
  firstPass: number | null;
  costUsd: number;
  /** Per accepted step; null without one. */
  costPerAccepted: number | null;
  meanMinutes: number | null;
}

export interface Miss {
  stepId: string;
  threadId: string;
  taskId: string | null;
  title: string | null;
  projectId: string | null;
  agentId: string;
  model: string;
  outcome: Exclude<Outcome, "accepted" | "open">;
  attempt: number;
  reason: string;
  at: number;
}

export interface Scorecard {
  days: number;
  /** Implementations: what the QA did with them. */
  implementations: ScoreGroup[];
  /** The QA itself: how it decided, by model. */
  reviews: { model: string; steps: number; pass: number; changes: number; human: number; none: number }[];
  /** What did not pass, newest first: the raw material of a regression collection. */
  misses: Miss[];
}

const MISSES = 30;

/** What became of an implementation: the verdict of the QA step that followed it in the same run, or its own end. */
export function outcomeOf(step: Pick<StepRow, "status">, next: Pick<StepRow, "status" | "verdict"> | undefined): Outcome {
  if (step.status === "failed") return "failed";
  if (!next) return "open";
  if (next.verdict === "pass") return "accepted";
  if (next.verdict === "changes_requested") return "rework";
  return next.status === "running" ? "open" : "owner";
}

const modelOf = (row: StepRow) => (row.model ? `${row.provider ?? "?"}/${row.model}` : "unbekannt");

export function scorecard(rows: readonly StepRow[], days: number): Scorecard {
  const byRun = new Map<string, StepRow[]>();
  for (const row of [...rows].sort((left, right) => left.startedAt - right.startedAt)) byRun.set(row.runId, [...(byRun.get(row.runId) ?? []), row]);

  const groups = new Map<string, ScoreGroup & { minutes: number; timed: number }>();
  const reviews = new Map<string, Scorecard["reviews"][number]>();
  const misses: Miss[] = [];
  for (const steps of byRun.values()) {
    steps.forEach((step, index) => {
      if (step.kind !== "delivery") return;
      const model = modelOf(step);
      if (step.step === "qa") {
        const entry = reviews.get(model) ?? { model, steps: 0, pass: 0, changes: 0, human: 0, none: 0 };
        entry.steps += 1;
        if (step.verdict === "pass") entry.pass += 1;
        else if (step.verdict === "changes_requested") entry.changes += 1;
        else if (step.verdict === "needs_human") entry.human += 1;
        else entry.none += 1;
        reviews.set(model, entry);
        return;
      }
      if (step.step !== "implement") return;
      const outcome = outcomeOf(step, steps.slice(index + 1).find((later) => later.step === "qa"));
      const place = step.seatId?.startsWith("node:") ? "machine" : "cloud";
      const key = `${step.agentId}|${model}|${place}`;
      const group = groups.get(key) ?? { agentId: step.agentId, model, place, steps: 0, accepted: 0, rework: 0, owner: 0, failed: 0, open: 0, firstPass: null, costUsd: 0, costPerAccepted: null, meanMinutes: null, minutes: 0, timed: 0 };
      group.steps += 1;
      group[outcome] += 1;
      group.costUsd += step.costUsd;
      if (step.finishedAt) {
        group.minutes += (step.finishedAt - step.startedAt) / 60;
        group.timed += 1;
      }
      groups.set(key, group);
      if (outcome !== "accepted" && outcome !== "open") {
        const following = steps.slice(index + 1).find((later) => later.step === "qa");
        misses.push({ stepId: step.stepId, threadId: step.threadId, taskId: step.taskId, title: step.title, projectId: step.projectId, agentId: step.agentId, model, outcome, attempt: step.attempt, reason: ((outcome === "failed" ? step.summary : following?.summary) ?? "").slice(0, 300), at: step.startedAt });
      }
    });
  }

  const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
  return {
    days,
    implementations: [...groups.values()]
      .map(({ minutes, timed, ...group }) => {
        const decided = group.accepted + group.rework + group.owner + group.failed;
        return { ...group, costUsd: round(group.costUsd, 4), firstPass: decided ? round(group.accepted / decided, 2) : null, costPerAccepted: group.accepted ? round(group.costUsd / group.accepted, 4) : null, meanMinutes: timed ? round(minutes / timed, 1) : null };
      })
      .sort((left, right) => right.steps - left.steps),
    reviews: [...reviews.values()].sort((left, right) => right.steps - left.steps),
    misses: misses.sort((left, right) => right.at - left.at).slice(0, MISSES),
  };
}

interface Row {
  id: string;
  run_id: string;
  kind: string;
  step: string;
  agent_id: string;
  thread_id: string;
  attempt: number;
  status: string;
  summary: string | null;
  started_at: number;
  finished_at: number | null;
  task_id: string | null;
  title: string | null;
  project_id: string | null;
  provider: string | null;
  model: string | null;
  seat_id: string | null;
  cost_usd: number | null;
  verdict: string | null;
}

/**
 * The finished and failed steps of the last days, each with the model that wrote last in its conversation. Real work
 * only: rounds of the regression collection have their own view (evaluation/regression.ts).
 */
export async function loadScorecard(env: Env, tenantId: string, days = 30): Promise<Scorecard> {
  const span = Math.min(Math.max(Math.round(days) || 30, 1), 365);
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.run_id, r.kind, s.step, s.agent_id, s.thread_id, s.attempt, s.status, s.summary, s.started_at, s.finished_at,
            r.task_id, t.title, r.project_id, tr.verdict,
            (SELECT mc.provider FROM model_calls mc WHERE mc.tenant_id = s.tenant_id AND mc.thread_id = s.thread_id AND mc.status = 'ok' ORDER BY mc.id DESC LIMIT 1) AS provider,
            (SELECT mc.model FROM model_calls mc WHERE mc.tenant_id = s.tenant_id AND mc.thread_id = s.thread_id AND mc.status = 'ok' ORDER BY mc.id DESC LIMIT 1) AS model,
            (SELECT ru.seat_id FROM runs ru WHERE ru.tenant_id = s.tenant_id AND ru.thread_id = s.thread_id ORDER BY ru.started_at DESC LIMIT 1) AS seat_id,
            (SELECT COALESCE(SUM(ru.cost_usd), 0) FROM runs ru WHERE ru.tenant_id = s.tenant_id AND ru.thread_id = s.thread_id) AS cost_usd
       FROM workflow_steps s
       JOIN workflow_runs r ON r.tenant_id = s.tenant_id AND r.id = s.run_id
       LEFT JOIN tasks t ON t.tenant_id = s.tenant_id AND t.id = r.task_id
       LEFT JOIN task_reviews tr ON tr.tenant_id = s.tenant_id AND tr.thread_id = s.thread_id
      WHERE s.tenant_id = ? AND s.started_at > unixepoch() - ? * 86400 AND s.status IN ('done', 'failed', 'running') AND t.eval_round_id IS NULL
      ORDER BY s.started_at LIMIT 2000`,
  ).bind(tenantId, span).all<Row>();
  return scorecard(
    results.map((row) => ({
      stepId: row.id, runId: row.run_id, kind: row.kind, step: row.step, agentId: row.agent_id, threadId: row.thread_id, attempt: Number(row.attempt), status: row.status, summary: row.summary,
      startedAt: Number(row.started_at), finishedAt: row.finished_at === null ? null : Number(row.finished_at), taskId: row.task_id, title: row.title, projectId: row.project_id,
      provider: row.provider, model: row.model, seatId: row.seat_id, costUsd: Number(row.cost_usd ?? 0), verdict: row.verdict,
    })),
    span,
  );
}
