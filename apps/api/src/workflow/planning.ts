import type { StepDefinition } from "./delivery.ts";

/**
 * The planning workflow (ADR 0041, slimmed 29.11.2026 in docs/product/durchstich-plan.md): the Chef takes in Ugur's
 * wish, one planner turns it into requirements, an architecture sketch, a backlog and a proposed sprint; then Ugur
 * approves. Data only; the engine runs it. Each step's full answer is kept as an artifact.
 */
export const PLANNING: StepDefinition[] = [
  {
    id: "intake",
    agentId: "chef",
    label: "Eingang",
    instruction:
      "Verstehe den Wunsch im Zusammenhang des Projekts (AGENTS.md, Wissen, bestehende ADRs). Fasse Ziel, Umfang, Annahmen und Erfolgsmaß zusammen. Fehlt etwas, ohne das keine sinnvolle Planung möglich ist, frage mit ask_owner (höchstens fünf Fragen, je mit Begründung und deinem Vorschlag).",
  },
  {
    id: "plan",
    agentId: "product-owner",
    label: "Planung",
    instruction:
      "Plane das Vorhaben vollständig in einem Zug, als Product Owner, Tech Lead und Scrum Master zugleich. 1. Anforderungen: Ziel, Nicht-Ziele, Nutzer, wichtigste Abläufe, fachliche Regeln, Annahmen, Risiken. 2. Architektur-Skizze passend zum Repository (AGENTS.md, gültige ADRs): Komponenten, Datenmodell, Schnittstellen, Teststrategie, Risiken; nur so tief, wie die Tickets es brauchen. 3. Backlog mit task_create: ein Epic (kind epic) je Teilziel, darunter Stories oder Tasks (parentId = Epic). Jedes Ticket bekommt Ziel und Kontext, Umfang und Nicht-Umfang, betroffene Dateien oder Bereiche, Abnahmekriterien (eine Bedingung je Zeile), Testanforderung, Story Points und Abhängigkeiten (dependsOn). Klassifiziere jedes Ticket bereits mit den Task-Patterns: type, complexity, risk, uncertainty, erforderliche Skills, Modellklasse T0 bis T4, reasoning, executionMode und reviewLevel. Nutze nur einen Intelligence-Override, wenn die Planung einen bewussten menschlich kontrollierten Sonderfall festlegt. Jedes Ticket passt in einen Pull Request; zu große zerlegst du, zu kleine fasst du zusammen. Prüfe mit tasks_list, dass nichts fehlt. 4. Sprint mit sprint_propose: ein Sprintziel und die Tickets in der Reihenfolge ihrer Abhängigkeiten. Frage mit ask_owner nur, was du nicht begründet annehmen kannst (höchstens fünf Fragen, je mit Vorschlag). Schließe mit einer Zusammenfassung für Ugur: Ziel, Architektur in wenigen Sätzen, Tickets, Sprint, Risiken und was er entscheiden sollte.",
  },
];

export const PLANNING_RULE =
  "Arbeite gründlich, aber ohne Fülltext. Schreibe dein Ergebnis vollständig in deine Antwort (es wird als Artefakt gespeichert) und schließe mit „Übergabe:“ in drei bis sechs Stichpunkten. Ändere keinen Code. Jedes Repository braucht ein Prüfskript, das code_verify ausführt (package.json mit „check“ und den dafür nötigen devDependencies). Es gehört immer zum Ticket, das es als Erstes braucht, ebenso Korrekturen, die die Prüfung grün machen; beides ist nie ein Verstoß gegen den Umfang.";

/** The planning review may send the architecture back this often. */
export const MAX_CONCEPT_REWORK = 1;

/** The reviewer answers with JSON ({"verdict": …}); anything else counts as needing Ugur. */
export function conceptVerdict(output: string): { verdict: "pass" | "changes_requested" | "needs_human"; summary: string } {
  const match = output.match(/\{[\s\S]*"verdict"[\s\S]*\}/);
  try {
    const parsed = JSON.parse(match?.[0] ?? "") as { verdict?: string; summary?: string; findings?: string[] };
    const verdict = parsed.verdict === "pass" || parsed.verdict === "changes_requested" ? parsed.verdict : "needs_human";
    return { verdict, summary: [parsed.summary, ...(parsed.findings ?? [])].filter(Boolean).join("\n") };
  } catch {
    return { verdict: "needs_human", summary: "Die Konzeptprüfung hat kein lesbares Urteil geliefert." };
  }
}
