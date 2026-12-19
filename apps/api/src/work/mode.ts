import { callerName, type Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import type { AutonomyLevel } from "../policy/catalog.ts";
import { loadProjectPolicy, saveProjectPolicy } from "../policy/engine.ts";
import { type Mode, MODE_LABEL, MODE_LEVEL } from "../policy/mode.ts";
import { completeWaiting } from "../workflow/engine.ts";
import { type AutopilotSettings, saveAutopilot } from "./autopilot.ts";

export interface ModeChange {
  mode: Mode;
  autopilot: AutopilotSettings;
  autonomy: AutonomyLevel;
  /** Tickets that waited for the merge and were merged right away, and those that still wait (with their reason on the ticket). */
  merged: number;
  waiting: number;
}

/**
 * Sets the mode of a project (policy/mode.ts): the level first, then the switch, so that the autopilot never runs a
 * tick at the old level. Null when the level was changed by someone else in between.
 */
export async function setMode(env: Env, caller: Caller, projectId: string, mode: Mode): Promise<ModeChange | null> {
  const level = MODE_LEVEL[mode];
  if (level) {
    const policy = await loadProjectPolicy(env.DB, caller.tenantId, projectId);
    if (policy.level !== level) {
      const saved = await saveProjectPolicy(env.DB, caller.tenantId, projectId, level, policy.version, caller.actor);
      if (!saved) return null;
      await emit(env, { tenantId: caller.tenantId, projectId, type: "project_policy_changed", data: { autonomy: saved.level, version: saved.version, by: caller.actor } });
    }
  }
  const autopilot = await saveAutopilot(env, caller.tenantId, projectId, { enabled: mode !== "off" }, caller.actor);
  await emit(env, { tenantId: caller.tenantId, projectId, type: "autopilot", data: { move: "mode", outcome: "done", detail: `Betriebsart „${MODE_LABEL[mode]}“, von ${callerName(caller)}` } });
  // What passed QA while Ugur still merged himself would wait for his click forever: it gets its chance now.
  const done = mode === "autonomous" ? await completeWaiting(env, caller.tenantId, projectId) : { merged: 0, waiting: 0 };
  return { mode, autopilot, autonomy: (await loadProjectPolicy(env.DB, caller.tenantId, projectId)).level, ...done };
}
