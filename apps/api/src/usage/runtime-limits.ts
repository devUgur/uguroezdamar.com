import { EXTERNAL_SUBREQUESTS_PER_STAGE } from "../runtime/budget.ts";
import { HISTORY_LIMIT, MAX_STEPS, STALE_RUN_MS } from "../runtime/limits.ts";
import { TOOL_RESULT_CHARS } from "../runtime/loop.ts";

/** Limits fixed in the code of the runtime, with what they do; the settings list them next to the owner's own. */
export interface RuntimeLimit {
  key: string;
  label: string;
  value: number;
  unit: string;
  effect: string;
}

export function runtimeLimits(): RuntimeLimit[] {
  return [
    { key: "maxSteps", label: "Schritte je Lauf", value: MAX_STEPS, unit: "Schritte", effect: "Danach hält der Mitarbeiter an und fragt dich. Je Mitarbeiter änderbar." },
    { key: "subrequests", label: "Externe Aufrufe je Etappe", value: EXTERNAL_SUBREQUESTS_PER_STAGE, unit: "Aufrufe", effect: "Danach geht der Lauf in einer neuen Etappe weiter, ohne etwas zu verlieren." },
    { key: "history", label: "Nachrichten im Kontext", value: HISTORY_LIMIT, unit: "Nachrichten", effect: "Ältere werden zusammengefasst, das spart Tokens." },
    { key: "toolResult", label: "Länge eines Werkzeugergebnisses", value: TOOL_RESULT_CHARS, unit: "Zeichen", effect: "Längere Ergebnisse werden gekürzt." },
    { key: "stale", label: "Lauf ohne Fortschritt", value: STALE_RUN_MS / 60_000, unit: "Minuten", effect: "Danach gilt der Lauf als abgebrochen." },
  ];
}
