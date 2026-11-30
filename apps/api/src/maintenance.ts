import type { Env } from "./env.ts";
import { reapStaleSteps } from "./workflow/engine.ts";

/**
 * What the host's clock does regularly: a cron trigger on Cloudflare, the sweep on a Node host. Kept small on purpose,
 * every call costs a Worker request and a few database rows.
 */
export async function runMaintenance(env: Env): Promise<{ staleSteps: number }> {
  return { staleSteps: await reapStaleSteps(env) };
}
