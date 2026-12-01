/**
 * The delivery workflow (plan stage 4, slimmed 29.11.2026 in docs/product/durchstich-plan.md): the developer turns one
 * ticket into a pull request, the reviewer checks it independently, Ugur accepts. The ticket already carries goal and
 * acceptance criteria from the planning. Data only; the engine (engine.ts) runs it.
 */
export type DeliveryStep = "implement" | "qa";

export interface StepDefinition {
  id: string;
  agentId: string;
  label: string;
  /** What the role does in this step; the engine adds the task, earlier handoffs and the handoff rule. */
  instruction: string;
  /** Every pass of this step writes the plan anew: what an earlier pass drafted is thrown away first (work/plan.ts). */
  redrafts?: boolean;
}

export const DELIVERY: StepDefinition[] = [
  {
    id: "implement",
    agentId: "developer",
    label: "Umsetzung",
    instruction:
      "Setze das Ticket um. Lies zuerst AGENTS.md und die betroffenen Stellen und plane kurz: Dateien, Tests, Reihenfolge. Arbeite auf einem Branch agent/<kurzer-name>, committe die vollständigen Dateien, prüfe mit code_verify und behebe Fehler, bis die Prüfung grün ist. Öffne danach mit repo_open_pull_request einen Pull Request (das Werkzeug wählt den Zielbranch des Projekts: dev oder den Standardbranch) und nenne Branch, Commit und PR-Nummer. Gibt es für das Ticket schon einen PR, arbeite auf dessen Branch weiter statt einen zweiten zu öffnen. Fertig bist du erst, wenn code_verify auf dem letzten Commit „passed“ meldet. Meldet es no_check, fehlt ein Prüfskript: lege es in diesem Ticket an (package.json mit „check“), verschiebe es nicht. Erfülle jedes Abnahmekriterium und sag bei jedem, wie es erfüllt ist.",
  },
  {
    id: "qa",
    agentId: "reviewer",
    label: "QA",
    instruction: "Unabhängige Prüfung gegen die Abnahmekriterien.",
  },
];

/** A platform rule for every role (local-developer-plan.md): only a real, green run makes work checkable. */
export const VERIFY_CONVENTION =
  "Jedes Repository braucht ein Prüfskript, das code_verify ausführt (package.json mit „check“ und den dafür nötigen devDependencies). Es gehört immer zum Ticket, das es als Erstes braucht, ebenso Korrekturen, die die Prüfung grün machen; beides ist nie ein Verstoß gegen den Umfang.";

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
