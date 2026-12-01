/**
 * One contract for every scorer (ADR 0056, E1; the pattern of Mastra's createScorer). A scorer rates one piece of
 * work from 0 to 1 and says why. It decides itself whether it applies; one that does not returns null. Scorers here
 * are rules over what the platform recorded; a scorer that asks a model would cost tokens on every step and comes only
 * when a rule cannot see what matters.
 */
export interface Score {
  score: number;
  /** What was missing, in the words the office shows; null for a full score. */
  reason: string | null;
}

export interface Scorer<Input> {
  id: string;
  description: string;
  score(input: Input): Score | null;
}

export function defineScorer<Input>(definition: Scorer<Input>): Scorer<Input> {
  return {
    ...definition,
    score(input) {
      const result = definition.score(input);
      if (!result) return null;
      // A score outside 0..1 is a bug of the scorer, not a value to keep.
      const score = Number.isFinite(result.score) ? Math.min(1, Math.max(0, result.score)) : 0;
      return { score: Math.round(score * 100) / 100, reason: score >= 1 ? null : result.reason };
    },
  };
}

/** Runs every scorer on one input; one that throws is left out, so a scorer never stops the work it rates. */
export function runScorers<Input>(scorers: readonly Scorer<Input>[], input: Input): { scorer: string; score: number; reason: string | null }[] {
  const results: { scorer: string; score: number; reason: string | null }[] = [];
  for (const scorer of scorers) {
    try {
      const result = scorer.score(input);
      if (result) results.push({ scorer: scorer.id, ...result });
    } catch (error) {
      console.error(`scorer ${scorer.id} failed`, error instanceof Error ? error.message : error);
    }
  }
  return results;
}
