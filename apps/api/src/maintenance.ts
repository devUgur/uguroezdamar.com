import type { Env } from "./env.ts";
import { continueSprints, reapStaleSteps, resumeWaitingSteps } from "./workflow/engine.ts";

/**
 * What the host's clock does regularly: a cron trigger on Cloudflare, the sweep on a Node host. Kept small on purpose,
 * every call costs a Worker request and a few database rows.
 */
export async function runMaintenance(env: Env): Promise<{ staleSteps: number; startedTickets: number; resumedSteps: number }> {
  const staleSteps = await reapStaleSteps(env);
  // Steps that wait for a machine start when one reports in; this catches what no event announced (ADR 0055).
  const resumedSteps = await resumeWaitingSteps(env);
  // Sprints that waited for a free place or a new day's budget go on here.
  // So do rounds of the regression collection whose tickets waited for room.
  // Loaded here, not at the top: that module starts deliveries itself and would close an import circle.
  const { continueRounds } = await import("./evaluation/regression.ts");
  const startedTickets = (await continueSprints(env)) + (await continueRounds(env));
  return { staleSteps, startedTickets, resumedSteps };
}
