import type { Env } from "../env.ts";
import type { TickResult } from "./autopilot.ts";

/**
 * The wake-up call (platform masterplan, R2; ADR 0067, "Ereignisse statt Takt"): when a flow ends, a goal, plan or
 * review is finished, a webhook closes a ticket or Ugur picks a mode, the project's autopilot looks at once instead of
 * with the next tick of the clock. From an approved goal to the first running ticket that is minutes, not hours.
 *
 * Two halves, so the autopilot never sees a half-finished change: whoever changes a flow only asks for the call
 * (`requestWake`, from the engine's `changed`); the call itself runs where the event is over (`wakeAutopilot`: after a
 * finished step, after a request that changed something, after a GitHub delivery). The request is a note in this
 * process and nothing more: one that gets lost costs at most the five minutes until the clock's tick, the safety net.
 */
const pending = new Map<string, Set<string>>();
let draining = false;
let held = false;

/** Steps one call takes in a row for a project: approving a goal and planning the next initiative are two. */
export const WAKE_MOVES = 3;
/** Projects one call serves; more than these wait for the clock. */
const WAKE_PROJECTS = 10;

/** Ask for the autopilot of this project to look once the current event is over. Costs nothing and never fails. */
export function requestWake(tenantId: string, projectId: string | null | undefined): void {
  if (!projectId || held) return;
  const projects = pending.get(tenantId) ?? new Set<string>();
  projects.add(projectId);
  pending.set(tenantId, projects);
}

/** For tests that drive the ticks themselves: while held, nothing is asked for and nothing runs. */
export function holdWakes(on: boolean): void {
  held = on;
  pending.clear();
}

function take(): { tenantId: string; projectId: string } | null {
  for (const [tenantId, projects] of pending) {
    for (const projectId of projects) {
      projects.delete(projectId);
      if (!projects.size) pending.delete(tenantId);
      return { tenantId, projectId };
    }
    pending.delete(tenantId);
  }
  return null;
}

/**
 * Runs the autopilot of every project that asked for it, a few steps in a row while each one did something. The same
 * tick as the clock's: its lease, its ledger and its circuit breakers hold, and a project without the autopilot costs
 * one query. Never throws. Returns what the ticks did.
 */
export async function wakeAutopilot(env: Env): Promise<TickResult[]> {
  // A step the autopilot takes ends flows itself; those requests are served by the loop below, not by a second call.
  if (draining || !pending.size) return [];
  draining = true;
  const out: TickResult[] = [];
  try {
    const { runAutopilot } = await import("./autopilot.ts");
    for (let served = 0; served < WAKE_PROJECTS; served += 1) {
      const next = take();
      if (!next) break;
      for (let move = 0; move < WAKE_MOVES; move += 1) {
        const results = await runAutopilot(env, next);
        out.push(...results);
        if (results[0]?.outcome !== "done") break;
      }
      // What this project's own steps asked for is served by the steps above.
      pending.get(next.tenantId)?.delete(next.projectId);
    }
  } catch (error) {
    console.error("[autopilot] wake-up failed", error instanceof Error ? error.message : error);
  } finally {
    draining = false;
  }
  return out;
}
