/** The policy engine in the words of the office: one place for the inspector and these settings. */
import type { Mode } from "@/src/lib/mode";
import type { Level } from "@/src/lib/permissions";

export { LEVEL, type Level, type Policies } from "@/src/lib/permissions";

/** The owner's mandate for the Assistent (ADR 0073), as GET /api/mandate returns it. */
export interface Mandate {
  enabled: boolean;
  classes: string[];
  /** A ticket the Assistent starts on the owner's word runs by itself up to its merge; missing from an API before it. */
  inherit?: boolean;
  /** Every action on his word is checked against his own messages first; missing from an API before it. */
  verify?: boolean;
  version: number;
  /** What it can cover, in the order of the catalog. */
  available: { id: string; label: string; hard: boolean; hasTool: boolean }[];
  /** What the Assistent last did on the owner's word, newest first; missing from an API before the log. */
  recent?: { tool: string; class: string; detail: string; projectId: string | null; at: number }[];
}

/** A flow that starts by itself in one project (ADR 0081), as GET /api/flow-starts returns it. */
export interface FlowStart {
  flow: string;
  label: string;
  event: "check_failed" | "schedule";
  everyDays: number | null;
  maxPerDay: number;
  /** Who decides while the owner chose nothing: the project's mode, or off. */
  default: "autopilot" | "off";
  choice: boolean | null;
  enabled: boolean;
  last: { at: number; taskId: string | null; title: string | null; status: string | null; report: string | null; tickets: number } | null;
}

export interface FlowStartProject {
  projectId: string;
  name: string;
  flows: FlowStart[];
}

/** The autopilot of a project (ADR 0067), as GET /api/autopilot returns it. */
export interface AutopilotProject {
  projectId: string;
  name: string;
  /** The mode and the level behind it; missing from an API before the structure plan's S1. */
  mode?: Mode;
  autonomy?: Level;
  enabled: boolean;
  graceMinutes: number;
  pausedReason: string | null;
  lastNote: string | null;
  lastTickAt: number | null;
  log: { move: string; outcome: "done" | "failed"; detail: string | null; at: number }[];
}
