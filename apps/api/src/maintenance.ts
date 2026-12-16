import type { Env } from "./env.ts";
import { proposeDaily } from "./evaluation/retrieval.ts";
import { retryInbox } from "./github/inbox.ts";
import { creditModelOutcomes } from "./models/feedback.ts";
import { refreshModelLists } from "./models/verify.ts";
import { settleWaitingClosings } from "./trace/settle.ts";
import { syncAllProjects } from "./trace/sync.ts";
import { continueSprints, expireApprovals, reapStaleSteps, resumeWaitingSteps } from "./workflow/engine.ts";
import { purgeOldLogs } from "./retention.ts";
import { releaseOrphanTickets } from "./workflow/orphans.ts";
import { wakeQuietRuns } from "./runtime/quiet-runs.ts";
import { pushTick } from "./notify/push.ts";
import { closeAbandonedRuns } from "./usage/ledger.ts";
import { backupDaily } from "./variables/backup.ts";
import { syncChanged } from "./variables/sync.ts";

/**
 * What the host's clock does regularly: a cron trigger on Cloudflare, the sweep on a Node host. Kept small on purpose,
 * every call costs a Worker request and a few database rows.
 */
export async function runMaintenance(env: Env): Promise<{ expiredApprovals: number; staleSteps: number; startedTickets: number; resumedSteps: number; gitSynced: number; gitClosed: number; inboxRetried: number; modelListsRefreshed: number; modelVerdicts: number; retrievalProposals: number; orphansReleased: number; flowsStarted: number; logsPurged: number; autopilotMoves: number; quietRunsWoken: number; abandonedRuns: number }> {
  // One step that throws must not cost the others their turn: it is logged and counts as nothing done.
  const guarded = async (what: string, work: () => Promise<number>): Promise<number> => work().catch((error: unknown) => {
    console.error(`[maintenance] ${what} failed`, error instanceof Error ? error.message : error);
    return 0;
  });
  // Runs whose host died mid-stage and whose own wake-up was lost go on or end with a reason (runtime/quiet-runs.ts).
  const quietRunsWoken = await wakeQuietRuns(env).catch((error: unknown) => {
    console.error("[runtime] quiet runs not checked", error instanceof Error ? error.message : error);
    return 0;
  });
  // First the approvals nobody decided in time: their steps wait no longer and fall under the silence limit below.
  const expiredApprovals = await guarded("expire approvals", () => expireApprovals(env));
  const staleSteps = await guarded("stale steps", () => reapStaleSteps(env));
  // Runs the ledger still calls running a day after their last sign of life (usage/ledger.ts).
  const abandonedRuns = await guarded("abandoned runs", () => closeAbandonedRuns(env));
  // Steps that wait for a machine start when one reports in; this catches what no event announced (ADR 0055).
  const resumedSteps = await guarded("waiting steps", () => resumeWaitingSteps(env));
  // Sprints that waited for a free place or a new day's budget go on here.
  // So do rounds of the regression collection whose tickets waited for room.
  // Loaded here, not at the top: that module starts deliveries itself and would close an import circle.
  const { continueRounds } = await import("./evaluation/regression.ts");
  const startedTickets = (await guarded("sprints", () => continueSprints(env))) + (await guarded("regression rounds", () => continueRounds(env)));
  // The Git mirror catches up and picks up what a lost webhook left out (ADR 0062, N3).
  const gitSynced = await syncAllProjects(env).catch((error: unknown) => {
    console.error("[git] mirror sync failed", error instanceof Error ? error.message : error);
    return 0;
  });
  // Closings whose CI never reported back: GitHub is asked; a repository without CI closes on the merge (N5).
  const gitClosed = await settleWaitingClosings(env).catch((error: unknown) => {
    console.error("[git] waiting closings not settled", error instanceof Error ? error.message : error);
    return 0;
  });
  // GitHub deliveries that failed or whose run stopped are tried again (ADR 0062, H1).
  const inbox = await retryInbox(env).catch((error: unknown) => {
    console.error("[github] inbox retry failed", error instanceof Error ? error.message : error);
    return { retried: 0, purged: 0 };
  });
  // Every key's model list once a day: new models of a provider join the automatic routing by themselves (ADR 0066).
  const modelListsRefreshed = await refreshModelLists(env).catch((error: unknown) => {
    console.error("[models] list refresh failed", error instanceof Error ? error.message : error);
    return 0;
  });
  // What the QA said about an implementation counts for the models that wrote it (ADR 0066, Nachtrag).
  const modelVerdicts = await creditModelOutcomes(env).catch((error: unknown) => {
    console.error("[models] verdicts not credited", error instanceof Error ? error.message : error);
    return 0;
  });
  // Once a day: searches after which an agent still read files become questions for the retrieval collection (W1).
  const retrievalProposals = await guarded("retrieval proposals", () => proposeDaily(env));
  // Once a day: the vault of every tenant that set a recipient goes into the blob store, sealed (ADR 0075).
  await guarded("vault backup", () => backupDaily(env));
  // Once a day: the fine grain of old runs goes; what was said, decided and paid stays (retention.ts, E19).
  const logsPurged = await guarded("log retention", () => purgeOldLogs(env));
  // Projects whose variables the platform keeps in step with Vercel: what changed in the vault is passed on (ADR 0077).
  await guarded("variable sync", () => syncChanged(env));
  // Flows that start by themselves: what a lost event left out, and what is due by the clock (efficiency plan E18).
  const flowsStarted = await guarded("flow starts", async () => (await import("./work/flow-starts.ts")).startAllDueFlows(env));
  // Tickets left in QA by a flow that ended: they looked busy and held back every next step of their project.
  const orphansReleased = await releaseOrphanTickets(env).catch((error: unknown) => {
    console.error("[workflow] orphan tickets not released", error instanceof Error ? error.message : error);
    return 0;
  });
  // The autopilot takes the next step where Ugur switched it on (ADR 0067); last, so it sees what the sweep settled.
  const { runAutopilot } = await import("./work/autopilot.ts");
  const autopilotMoves = (await runAutopilot(env).catch((error: unknown) => {
    console.error("[autopilot] tick failed", error instanceof Error ? error.message : error);
    return [];
  })).filter((result) => result.outcome === "done").length;
  return { expiredApprovals, staleSteps, startedTickets, resumedSteps, gitSynced, gitClosed, inboxRetried: inbox.retried, modelListsRefreshed, modelVerdicts, retrievalProposals, orphansReleased, flowsStarted, logsPurged, autopilotMoves, quietRunsWoken, abandonedRuns };
}

/** Every how many minutes the full maintenance runs; the cron fires more often for the autopilot alone. */
export const MAINTENANCE_EVERY_MINUTES = 15;

/**
 * Between two runs of the maintenance, the clock only lets the autopilot go on (ADR 0067, "Ereignisse statt Takt"):
 * a chain of goal, plan, sprint and ticket took a quarter of an hour per link. A tick without a project that has the
 * autopilot on costs one query; leftover QA tickets are released first, so the autopilot sees the project as it is.
 */
export async function runAutopilotTick(env: Env): Promise<{ orphansReleased: number; autopilotMoves: number }> {
  const orphansReleased = await releaseOrphanTickets(env).catch((error: unknown) => {
    console.error("[workflow] orphan tickets not released", error instanceof Error ? error.message : error);
    return 0;
  });
  const { runAutopilot } = await import("./work/autopilot.ts");
  const autopilotMoves = (await runAutopilot(env).catch((error: unknown) => {
    console.error("[autopilot] tick failed", error instanceof Error ? error.message : error);
    return [];
  })).filter((result) => result.outcome === "done").length;
  return { orphansReleased, autopilotMoves };
}

/** What the clock runs at a minute: the full maintenance on every quarter hour, otherwise the autopilot alone. */
export function clockWork(env: Env, scheduledTime: number): Promise<unknown> {
  const minute = new Date(scheduledTime).getUTCMinutes();
  // Every tick: what waits on Ugur since the last one, and in the morning the daily report (PL6).
  const pushed = pushTick(env, new Date(scheduledTime)).catch((error: unknown) => console.error("[push] tick failed", error instanceof Error ? error.message : error));
  const work: Promise<unknown> = minute % MAINTENANCE_EVERY_MINUTES === 0 ? runMaintenance(env) : runAutopilotTick(env);
  return Promise.all([work, pushed]).then(([result]) => result);
}
