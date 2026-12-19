/**
 * Rules of the delivery workflow (plan stage 4): the developer turns one ticket into a pull request, the reviewer
 * checks it independently, Ugur accepts. Its steps are `definitions/flows/delivery/` (orchestration plan O1).
 */
/** A platform rule for every role (local-developer-plan.md): only a real, green run makes work checkable. */
export const VERIFY_CONVENTION =
  "Jedes Repository braucht ein Prüfskript, das code_verify ausführt (package.json mit „check“ und den dafür nötigen devDependencies). Fehlt es, legt die Plattform es aus einer Vorlage auf den Branch des Tickets, wo sie eine passende hat; sonst gehört es zum Ticket, das es als Erstes braucht. Korrekturen, die die Prüfung grün machen, sind nie ein Verstoß gegen den Umfang.";

/**
 * Opens the note of a ticket whose rounds of implementation are spent without a checkable result (Planungs-Pipeline,
 * PL2). With the autopilot on, such a ticket goes to the planner at once: no grace period, no last round, because a
 * further round of the same work would only repeat it.
 */
export const ROUNDS_SPENT = "Rundenbudget verbraucht:";

/** QA may send the work back this often; then Ugur decides. */
export const MAX_REWORK = 2;

export const HANDOFF_RULE =
  "Schließe mit einem Abschnitt „Übergabe:“ in drei bis sechs Stichpunkten für die nächste Rolle: Ergebnis, Entscheidungen, offene Punkte. Markiere die Aufgabe nicht selbst als erledigt.";

/** The handoff part of a step's answer, or its end when the agent wrote none. */
export function handoffOf(output: string, max = 2_000): string {
  const marker = output.search(/Übergabe:/i);
  const text = marker >= 0 ? output.slice(marker) : output;
  return text.trim().slice(-max);
}
