import type { AutonomyLevel } from "../../types";

export const LEVEL_LABEL: Record<AutonomyLevel, string> = { manual: "Manuell", balanced: "Ausgewogen", high: "Hoch", max: "Maximal" };

export const LEVEL_HINT: Record<AutonomyLevel, string> = {
  manual: "Jede schreibende Aktion wartet auf dich.",
  balanced: "Routine läuft allein, Pull Requests und dev mit Freigabe.",
  high: "Auch Pull Requests nach dev laufen allein.",
  max: "Alles innerhalb der globalen Grenzen läuft allein.",
};
