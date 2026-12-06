import type { Env } from "../env.ts";
import { outcomeOf } from "../evaluation/scorecard.ts";
import { DEFAULT_MODEL_CONFIG } from "./config.ts";
import { emptyStats, loadModelStats, observeVerdict, saveVerdicts, statsKey, type ModelStats, type Verdict } from "./health.ts";

/**
 * Feeds the QA's verdicts back into the routing (ADR 0066, Nachtrag). An implementation the QA accepted counts for
 * the models that wrote it, one sent back for rework counts against them. Each model gets its share of the step's
 * output tokens, so a step that fell back from one model to another credits both by what each wrote.
 *
 * Runs in the maintenance sweep. A step is credited once: model_feedback holds a row per step and model, a step
 * without a cloud model call (a machine's CLI) gets a marker row with an empty provider. Two sweeps at the same moment
 * could credit a step twice; the cron does not overlap, and the effect would decay with the counts.
 */

/** Verdicts older than this are not credited any more: their weight would have halved twice already. */
export const FEEDBACK_WINDOW_DAYS = 28;
/** Steps per sweep: a few queries each, well inside one call's budget. */
const PER_SWEEP = 40;
/** Calls a moment before the step's start or after its end still belong to it (clocks of row writers). */
const SLACK_MS = 5_000;
const MARKER = "";

interface DecidedStep {
  tenant_id: string;
  id: string;
  thread_id: string;
  status: string;
  started_at: number;
  finished_at: number | null;
  qa_status: string | null;
  qa_verdict: string | null;
}

export interface Credit {
  provider: string;
  model: string;
  share: number;
}

/**
 * Shares of a step by output tokens. A model that answered with no tokens counted still gets an equal part when
 * nobody's tokens were counted.
 */
export function sharesOf(rows: readonly { provider: string; model: string; tokens: number }[]): Credit[] {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.tokens), 0);
  return rows.map((row) => ({ provider: row.provider, model: row.model, share: total > 0 ? Math.max(0, row.tokens) / total : 1 / rows.length }));
}

export async function creditModelOutcomes(env: Env, now = Date.now()): Promise<number> {
  const since = Math.floor(now / 1000) - FEEDBACK_WINDOW_DAYS * 86_400;
  // Implementation steps whose fate is known: failed, or the QA after them decided (or finished without a verdict:
  // then the owner had to step in). The first QA step started after the implementation is the one that judged it.
  const { results } = await env.DB.prepare(
    `SELECT x.tenant_id, x.id, x.thread_id, x.status, x.started_at, x.finished_at, q.status AS qa_status, tr.verdict AS qa_verdict
       FROM (
         SELECT s.tenant_id, s.id, s.thread_id, s.status, s.started_at, s.finished_at,
                (SELECT n.id FROM workflow_steps n
                  WHERE n.tenant_id = s.tenant_id AND n.run_id = s.run_id AND n.step = 'qa' AND n.started_at >= s.started_at
                  ORDER BY n.started_at, n.id LIMIT 1) AS qa_id
           FROM workflow_steps s
           JOIN workflow_runs r ON r.tenant_id = s.tenant_id AND r.id = s.run_id
          WHERE r.kind = 'delivery' AND s.step = 'implement' AND s.status IN ('done', 'failed') AND s.started_at > ?
            AND NOT EXISTS (SELECT 1 FROM model_feedback f WHERE f.tenant_id = s.tenant_id AND f.step_id = s.id)
       ) x
       LEFT JOIN workflow_steps q ON q.tenant_id = x.tenant_id AND q.id = x.qa_id
       LEFT JOIN task_reviews tr ON tr.tenant_id = q.tenant_id AND tr.thread_id = q.thread_id
      WHERE x.status = 'failed' OR (q.id IS NOT NULL AND (tr.verdict IN ('pass', 'changes_requested') OR q.status <> 'running'))
      ORDER BY x.started_at LIMIT ?`,
  )
    .bind(since, PER_SWEEP)
    .all<DecidedStep>();
  if (!results.length) return 0;

  const byTenant = new Map<string, { step: DecidedStep; verdict: Verdict }[]>();
  for (const step of results) {
    const outcome = outcomeOf({ status: step.status }, step.qa_status === null ? undefined : { status: step.qa_status, verdict: step.qa_verdict });
    if (outcome === "open") continue;
    byTenant.set(step.tenant_id, [...(byTenant.get(step.tenant_id) ?? []), { step, verdict: outcome }]);
  }

  let credited = 0;
  for (const [tenantId, steps] of byTenant) {
    const stats = await loadModelStats(env, tenantId);
    const changed = new Map<string, ModelStats>();
    const feedback: { stepId: string; provider: string; model: string; outcome: Verdict; share: number }[] = [];
    for (const { step, verdict } of steps) {
      const credits = await creditsOf(env, tenantId, step, now);
      if (!credits.length) {
        feedback.push({ stepId: step.id, provider: MARKER, model: MARKER, outcome: verdict, share: 0 });
        continue;
      }
      for (const credit of credits) {
        const key = statsKey(credit.provider, credit.model);
        const previous = changed.get(key) ?? stats.get(key) ?? emptyStats(credit.provider, credit.model, now);
        changed.set(key, observeVerdict(previous, verdict, credit.share, now));
        feedback.push({ stepId: step.id, ...credit, outcome: verdict, share: credit.share });
      }
      credited += 1;
    }
    // The feedback rows first: should the stats write fail, the step is not credited again with a doubled weight.
    await env.DB.batch(
      feedback.map((row) =>
        env.DB.prepare(
          `INSERT INTO model_feedback (tenant_id, step_id, provider_id, model, outcome, share, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, step_id, provider_id, model) DO NOTHING`,
        ).bind(tenantId, row.stepId, row.provider, row.model, row.outcome, row.share, Math.floor(now / 1000)),
      ),
    );
    await saveVerdicts(env, tenantId, [...changed.values()]);
  }
  return credited;
}

/** The cloud models that answered in the step's thread while it ran, by output tokens. */
async function creditsOf(env: Env, tenantId: string, step: DecidedStep, now: number): Promise<Credit[]> {
  const from = Number(step.started_at) * 1000 - SLACK_MS;
  const to = (step.finished_at === null ? now : Number(step.finished_at) * 1000) + SLACK_MS;
  const { results } = await env.DB.prepare(
    `SELECT provider, model, SUM(tokens_out) AS tokens FROM model_calls
      WHERE tenant_id = ? AND thread_id = ? AND status = 'ok' AND ts >= ? AND ts <= ?
      GROUP BY provider, model`,
  )
    .bind(tenantId, step.thread_id, from, to)
    .all<{ provider: string; model: string; tokens: number | null }>();
  // Only providers the routing knows: a machine's CLI or a test double has nothing to learn here.
  const known = results.filter((row) => row.provider in DEFAULT_MODEL_CONFIG.providers && row.model);
  return sharesOf(known.map((row) => ({ provider: row.provider, model: row.model, tokens: Number(row.tokens ?? 0) })));
}
