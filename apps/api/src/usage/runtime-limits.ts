import { EXTERNAL_SUBREQUESTS_PER_STAGE } from "../runtime/budget.ts";
import { HISTORY_LIMIT, MAX_RESUMES, MAX_STEPS, RUN_COST_USD, RUN_INPUT_TOKENS, STALE_RUN_MS, STALL_MS } from "../runtime/limits.ts";
import { LIVE_TOOL_RESULTS } from "../runtime/context.ts";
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
    { key: "runTokens", label: "Gelesene Tokens je Lauf", value: RUN_INPUT_TOKENS, unit: "Tokens", effect: "Danach liefert der Lauf in einer letzten Runde, was er hat, und nennt, was offen ist." },
    { key: "runCost", label: "Kosten je Lauf", value: RUN_COST_USD, unit: "$", effect: "Wie bei den Tokens: eine letzte Runde, dann endet der Lauf." },
    { key: "liveResults", label: "Vollständige Werkzeugergebnisse im Lauf", value: LIVE_TOOL_RESULTS, unit: "Ergebnisse", effect: "Ältere schrumpfen auf ihren Anfang; der Mitarbeiter liest bei Bedarf erneut." },
    { key: "toolResult", label: "Länge eines Werkzeugergebnisses", value: TOOL_RESULT_CHARS, unit: "Zeichen", effect: "Längere Ergebnisse werden gekürzt." },
    { key: "stall", label: "Etappe ohne Lebenszeichen", value: STALL_MS / 60_000, unit: "Minuten", effect: `Danach gilt die Etappe als unterbrochen (z. B. durch einen Neustart) und macht dort weiter, wo sie stand; höchstens ${MAX_RESUMES}-mal hintereinander.` },
    { key: "stale", label: "Rechnerlauf ohne Fortschritt", value: STALE_RUN_MS / 60_000, unit: "Minuten", effect: "Danach gilt ein Lauf auf einem Rechner als abgebrochen." },
  ];
}
