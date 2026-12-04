/** The policy engine in the words of the office: one place for the inspector and these settings. */
export { LEVEL, type Level, type Policies } from "@/src/lib/permissions";

/** The autopilot of a project (ADR 0067), as GET /api/autopilot returns it. */
export interface AutopilotProject {
  projectId: string;
  name: string;
  enabled: boolean;
  graceMinutes: number;
  pausedReason: string | null;
  lastNote: string | null;
  lastTickAt: number | null;
  log: { move: string; outcome: "done" | "failed"; detail: string | null; at: number }[];
}
