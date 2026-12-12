/** The policy engine in the words of the office: one place for the inspector and these settings. */
import type { Mode } from "@/src/lib/mode";
import type { Level } from "@/src/lib/permissions";

export { LEVEL, type Level, type Policies } from "@/src/lib/permissions";

/** The owner's mandate for the Assistent (ADR 0073), as GET /api/mandate returns it. */
export interface Mandate {
  enabled: boolean;
  classes: string[];
  version: number;
  /** What it can cover, in the order of the catalog. */
  available: { id: string; label: string; hard: boolean; hasTool: boolean }[];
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
