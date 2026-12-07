/** Limits of an agent run. One place, read by the runtime and by the configuration view. */

/** Steps per task across all stages; the loop stops there and asks Ugur. */
export const MAX_STEPS = 24;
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
