import type { Env } from "../env.ts";
import { outcomeOf } from "../evaluation/scorecard.ts";
import { DEFAULT_MODEL_CONFIG } from "./config.ts";
import { emptyStats, loadModelStats, observeVerdict, QUALITY_HALF_LIFE_MS, saveVerdicts, statsKey, VERDICT_WEIGHTS, type ModelStats, type Verdict } from "./health.ts";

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
/**
 * How a run ends when no model could answer its next call (runtime/loop.ts): every model of the step was busy, out of
 * quota or below the floor. The models that answered before did not fail; the routing did. Such a step is no verdict on
 * them (07.12.2026: 29 of 30 failed steps on dev ended so, and their "failed" pushed Kimi K3.1 Pro from 0.85 to 0.66,
 * below the floor of the developer, so fewer models were left and more steps ended so).
 */
export const NO_ANSWER = "Das Modell hat nicht geantwortet:";

/** Whether a failed step ended because no model could answer, not because of the work of the ones that did. */
export function cutOffByRouting(summary: string | null): boolean {
  return Boolean(summary?.includes(NO_ANSWER));
}

/**
 * A round of implementation that ended without a checkable result: the next step of its run is another round, not
 * the QA (Planungs-Pipeline PL1). It counts like a failed step. Before, such rounds were never judged, so a model that
 * never got a ticket to the QA kept the estimate from its name, and the routing preferred it (07.12.2026 on dev:
 * 70 rounds of free models, none accepted, their quality unchanged at 0.75 to 0.85, while DeepSeek V4 Pro, the only
 * model with accepted work, stood at 0.37 from its judged rounds alone).
 */
export function unverifiedRound(step: { status: string; summary: string | null; next_step: string | null }): boolean {
  return step.status === "done" && step.next_step === "implement" && !cutOffByRouting(step.summary);
}

interface DecidedStep {
  tenant_id: string;
  id: string;
  thread_id: string;
  status: string;
  summary: string | null;
  started_at: number;
  finished_at: number | null;
  next_step: string | null;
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
  await forgiveCutOffSteps(env, now);
  const since = Math.floor(now / 1000) - FEEDBACK_WINDOW_DAYS * 86_400;
  // Implementation steps whose fate is known: failed, followed by another round instead of the QA (unverifiedRound),
  // or the QA after them decided (or finished without a verdict: then the owner had to step in). The first QA step
  // started after the implementation is the one that judged it.
  const { results } = await env.DB.prepare(
    `SELECT x.tenant_id, x.id, x.thread_id, x.status, x.summary, x.started_at, x.finished_at, x.next_step, q.status AS qa_status, tr.verdict AS qa_verdict
       FROM (
         SELECT s.tenant_id, s.id, s.thread_id, s.status, s.summary, s.started_at, s.finished_at,
                (SELECT n.step FROM workflow_steps n
                  WHERE n.tenant_id = s.tenant_id AND n.run_id = s.run_id AND n.started_at > s.started_at
                  ORDER BY n.started_at, n.id LIMIT 1) AS next_step,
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
      WHERE x.status = 'failed' OR x.next_step = 'implement' OR (q.id IS NOT NULL AND (tr.verdict IN ('pass', 'changes_requested') OR q.status <> 'running'))
      ORDER BY x.started_at LIMIT ?`,
  )
    .bind(since, PER_SWEEP)
    .all<DecidedStep>();
  if (!results.length) return 0;

  const byTenant = new Map<string, { step: DecidedStep; verdict: Verdict }[]>();
  for (const step of results) {
    const outcome = unverifiedRound(step) ? "failed" : outcomeOf({ status: step.status }, step.qa_status === null ? undefined : { status: step.qa_status, verdict: step.qa_verdict });
    if (outcome === "open") continue;
    byTenant.set(step.tenant_id, [...(byTenant.get(step.tenant_id) ?? []), { step, verdict: outcome }]);
  }

  let credited = 0;
  for (const [tenantId, steps] of byTenant) {
    const stats = await loadModelStats(env, tenantId);
    const changed = new Map<string, ModelStats>();
    const feedback: { stepId: string; provider: string; model: string; outcome: Verdict; share: number }[] = [];
    for (const { step, verdict } of steps) {
      // Seen, but nothing to credit: a machine's CLI, or a step the routing ended (cutOffByRouting).
      const credits = verdict === "failed" && cutOffByRouting(step.summary) ? [] : await creditsOf(env, tenantId, step, now);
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

/**
 * Takes back what steps the routing ended counted against their models before cutOffByRouting existed: the part of
 * "failed" each such row added, decayed like the verdict itself, comes off the model's bad count, and the row keeps
 * share 0, so it is taken back once. Bounded like the sweep; with nothing left to take back it is one cheap query.
 */
export async function forgiveCutOffSteps(env: Env, now = Date.now()): Promise<number> {
  const since = Math.floor(now / 1000) - FEEDBACK_WINDOW_DAYS * 86_400;
  const { results } = await env.DB.prepare(
    `SELECT f.tenant_id, f.step_id, f.provider_id, f.model, f.share, f.created_at FROM model_feedback f
       JOIN workflow_steps s ON s.tenant_id = f.tenant_id AND s.id = f.step_id
      WHERE f.outcome = 'failed' AND f.provider_id <> '' AND f.share > 0 AND f.created_at > ? AND s.summary LIKE ?
      LIMIT ?`,
  )
    .bind(since, `%${NO_ANSWER}%`, PER_SWEEP * 4)
    .all<{ tenant_id: string; step_id: string; provider_id: string; model: string; share: number; created_at: number }>();
  if (!results.length) return 0;
  const byTenant = new Map<string, typeof results>();
  for (const row of results) byTenant.set(row.tenant_id, [...(byTenant.get(row.tenant_id) ?? []), row]);
  for (const [tenantId, rows] of byTenant) {
    const stats = await loadModelStats(env, tenantId);
    const changed = new Map<string, ModelStats>();
    for (const row of rows) {
      const key = statsKey(row.provider_id, row.model);
      const previous = changed.get(key) ?? stats.get(key);
      if (!previous) continue;
      // The stored count stands as of its last verdict; the row's part had decayed until then.
      const decay = 0.5 ** (Math.max(0, (previous.judgedAt ?? now) - Number(row.created_at) * 1000) / QUALITY_HALF_LIFE_MS);
      changed.set(key, { ...previous, bad: Math.max(0, previous.bad - VERDICT_WEIGHTS.failed.bad * Number(row.share) * decay) });
    }
    await env.DB.batch(
      rows.map((row) =>
        env.DB.prepare("UPDATE model_feedback SET share = 0 WHERE tenant_id = ? AND step_id = ? AND provider_id = ? AND model = ?").bind(tenantId, row.step_id, row.provider_id, row.model),
      ),
    );
    await saveVerdicts(env, tenantId, [...changed.values()]);
  }
  return results.length;
}
