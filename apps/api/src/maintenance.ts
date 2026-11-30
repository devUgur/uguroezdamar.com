import type { Env } from "./env.ts";
import { continueSprints, reapStaleSteps } from "./workflow/engine.ts";

/**
 * What the host's clock does regularly: a cron trigger on Cloudflare, the sweep on a Node host. Kept small on purpose,
 * every call costs a Worker request and a few database rows.
 */
export async function runMaintenance(env: Env): Promise<{ staleSteps: number; startedTickets: number }> {
  const staleSteps = await reapStaleSteps(env);
  // Sprints that waited for a free place or a new day's budget go on here.
  const startedTickets = await continueSprints(env);
  return { staleSteps, startedTickets };
}
