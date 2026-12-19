import { defineScorer, runScorers, type Scorer } from "../core/scorer.ts";
import type { SqlPort } from "../platform/ports.ts";
import type { DeliveryFacts } from "./facts.ts";
import { producedBy } from "./flows.ts";

/** What a scorer of a finished workflow step sees (ADR 0056, E1). Everything was read before; scorers make no calls. */
export interface StepScoreInput {
  kind: string;
  step: string;
  attempt: number;
  output: string;
  /** The platform's facts of a ticket's implementation; null for every other step. */
  facts: DeliveryFacts | null;
  /** The QA's stored result; null for every other step. */
  review: { verdict: string | null; evidence: string[] } | null;
}

/** The step wrote the handoff the next role reads (HANDOFF_RULE). The QA answers in JSON and a report has no next role: neither has one. */
const handoff = defineScorer<StepScoreInput>({
  id: "handoff",
  description: "Übergabe für die nächste Rolle vorhanden",
  score: ({ kind, step, output }) => (["verdict", "report"].includes(producedBy(kind, step) ?? "") ? null : /Übergabe:/i.test(output) ? { score: 1, reason: null } : { score: 0, reason: "Keine Übergabe geschrieben." }),
});

/**
 * A step that needed several passes cost more than one that got it right the first time. Not the QA: it runs again
 * after every rework, which is the work's second pass, not its own.
 */
const firstTry = defineScorer<StepScoreInput>({
  id: "first_try",
  description: "Im ersten Durchgang erledigt",
  score: ({ kind, step, attempt }) => (producedBy(kind, step) === "verdict" ? null : { score: 1 / Math.max(1, attempt), reason: `Durchgang ${attempt}.` }),
});

/** Code is done when a pull request, a commit and a green verification exist. */
const deliveryEvidence = defineScorer<StepScoreInput>({
  id: "delivery_evidence",
  description: "Pull Request, Commit und grüne Prüfung aufgezeichnet",
  score: ({ kind, step, facts }) => {
    if (producedBy(kind, step) !== "code" || !facts) return null;
    const missing = [
      facts.pullRequest ? null : "kein Pull Request",
      facts.commit ? null : "kein Commit",
      facts.verify?.state === "passed" ? null : facts.verify ? `Prüfung ${facts.verify.state}` : "keine Prüfung",
    ].filter((entry): entry is string => entry !== null);
    return { score: (3 - missing.length) / 3, reason: missing.join(", ") };
  },
});

/** The QA decided and named its evidence; a verdict for Ugur or none at all is half or nothing. */
const qaDecided = defineScorer<StepScoreInput>({
  id: "qa_decided",
  description: "QA hat mit Belegen entschieden",
  score: ({ kind, step, review }) => {
    if (producedBy(kind, step) !== "verdict") return null;
    if (!review?.verdict) return { score: 0, reason: "Kein lesbares Prüfergebnis." };
    if (review.verdict === "needs_human") return { score: 0.5, reason: "Entscheidung an Ugur übergeben." };
    return review.evidence.length ? { score: 1, reason: null } : { score: 0.5, reason: "Ergebnis ohne Belege." };
  },
});

export const STEP_SCORERS: readonly Scorer<StepScoreInput>[] = [handoff, firstTry, deliveryEvidence, qaDecided];

/** The QA's latest result for a ticket, as the scorers need it. */
export async function latestReview(db: SqlPort, taskId: string): Promise<StepScoreInput["review"]> {
  const row = await db.prepare("/* tenant:parent */ SELECT verdict, evidence FROM task_reviews WHERE task_id = ? ORDER BY created_at DESC, id DESC LIMIT 1")
    .bind(taskId)
    .first<{ verdict: string | null; evidence: string | null }>();
  if (!row) return null;
  let evidence: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.evidence ?? "[]");
    if (Array.isArray(parsed)) evidence = parsed.filter((entry): entry is string => typeof entry === "string");
  } catch {
    // No evidence.
  }
  return { verdict: row.verdict, evidence };
}

/** Rates a finished step and keeps the scores; a failure is logged and never stops the workflow. */
export async function scoreStep(
  db: SqlPort,
  step: { tenantId: string; stepId: string; runId: string; agentId: string },
  input: StepScoreInput,
): Promise<{ scorer: string; score: number; reason: string | null }[]> {
  const scores = runScorers(STEP_SCORERS, input);
  if (!scores.length) return scores;
  try {
    await db.batch(scores.map((entry) =>
      db.prepare(
        `INSERT INTO step_scores (tenant_id, step_id, run_id, step, agent_id, scorer, score, reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, step_id, scorer) DO UPDATE SET score = excluded.score, reason = excluded.reason`,
      ).bind(step.tenantId, step.stepId, step.runId, input.step, step.agentId, entry.scorer, entry.score, entry.reason)));
  } catch (error) {
    console.error("step scores not stored", error instanceof Error ? error.message : error);
  }
  return scores;
}

/** Mean score per agent and scorer over the last days: how well each role does its steps. */
export async function scoreSummary(db: SqlPort, tenantId: string, days = 30): Promise<{ agentId: string; scorer: string; mean: number; steps: number }[]> {
  const { results } = await db.prepare(
    `SELECT agent_id, scorer, AVG(score) AS mean, COUNT(*) AS steps FROM step_scores
      WHERE tenant_id = ? AND created_at > unixepoch() - ? * 86400 GROUP BY agent_id, scorer ORDER BY agent_id, scorer`,
  ).bind(tenantId, days).all<{ agent_id: string; scorer: string; mean: number; steps: number }>();
  return results.map((row) => ({ agentId: row.agent_id, scorer: row.scorer, mean: Math.round(Number(row.mean) * 100) / 100, steps: Number(row.steps) }));
}
