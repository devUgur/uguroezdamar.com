/** Limits of an agent run. One place, read by the runtime and by the configuration view. */

/** Steps per task across all stages; the loop stops there and asks Ugur. */
export const MAX_STEPS = 24;
/**
 * What one run may read and cost (efficiency plan E11), checked before every step. At either limit the run gets one
 * last round without tools and delivers what it has. A successful developer run reads about 270,000 tokens; the runs
 * above a million all failed (12.12.2026).
 */
export const RUN_INPUT_TOKENS = 1_500_000;
export const RUN_COST_USD = 5;

/** Why a run with this spend ends now; null while it is within both limits. */
export function runLimitReason(spent: { tokensIn: number; costUsd: number }): string | null {
  if (spent.tokensIn >= RUN_INPUT_TOKENS) return `Dieser Lauf hat ${Math.round(spent.tokensIn / 1_000).toLocaleString("de-DE")} Tsd. Tokens gelesen; die Grenze je Lauf liegt bei ${(RUN_INPUT_TOKENS / 1_000).toLocaleString("de-DE")} Tsd.`;
  if (spent.costUsd >= RUN_COST_USD) return `Dieser Lauf hat ${spent.costUsd.toFixed(2)} $ gekostet; die Grenze je Lauf liegt bei ${RUN_COST_USD} $.`;
  return null;
}

/** Messages of the conversation sent to the model with each step. */
export const HISTORY_LIMIT = 60;
/** A run without progress for this long is treated as dead (e.g. after a deploy). */
export const STALE_RUN_MS = 15 * 60_000;
/** A running stage says it is alive this often, also while it waits for a model or a tool (thread-runtime.ts). */
export const HEARTBEAT_MS = 45_000;
/**
 * A stage without any sign of life for this long was cut off: a deploy or an eviction ended its host while it ran, and
 * nothing would ever end it (07.12.2026: the DevOps agent stood at "denkt" for an hour). Its run then takes up where it
 * stopped. Several heartbeats long, so a slow model or tool never counts as cut off.
 */
export const STALL_MS = 4 * 60_000;
/** So often one stage is taken up again after being cut off; then the run ends with the reason. */
export const MAX_RESUMES = 3;
/** Live answer text is sent to browsers in batches, not per token. */
export const DELTA_FLUSH_MS = 1_000;
