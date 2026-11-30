export type Level = "manual" | "balanced" | "high" | "max";

/** The policy engine (agent API: GET /api/policies, ADR 0040 P2). */
export interface Policies {
  levels: Level[];
  classes: { id: string; label: string; levels: Record<Level, "allow" | "approve">; hard: boolean }[];
  projects: { projectId: string; level: Level; version: number; updatedBy: string | null }[];
}

export const LEVEL: Record<Level, { label: string; hint: string }> = {
  manual: { label: "Manuell", hint: "Jede schreibende Aktion wartet auf dich." },
  balanced: { label: "Ausgewogen", hint: "Routine läuft allein, Pull Requests und dev mit Freigabe." },
  high: { label: "Hoch", hint: "Auch Pull Requests nach dev laufen allein." },
  max: { label: "Maximal", hint: "Alles innerhalb der globalen Grenzen läuft allein." },
};
