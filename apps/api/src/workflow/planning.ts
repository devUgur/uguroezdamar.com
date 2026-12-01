import type { StepDefinition } from "./delivery.ts";

/**
 * The planning workflow (ADR 0041, slimmed 29.11.2026 in docs/product/durchstich-plan.md): the Chef takes in Ugur's
 * wish, one planner turns it into requirements, an architecture sketch, a backlog and a proposed sprint; then Ugur
 * approves. Data only; the engine runs it. Each step's full answer is kept as an artifact.
 */
/** The agent that writes the plan, and that Ugur talks to about it (work/initiatives.ts). */
export const PLANNER = "product-owner";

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
    agentId: PLANNER,
    label: "Planung",
    redrafts: true,
    instruction: [
      "Plane das Vorhaben vollständig in einem Zug, als Product Owner, Tech Lead und Scrum Master zugleich.",
      "1. Anforderungen: Ziel, Nicht-Ziele, Nutzer, wichtigste Abläufe, fachliche Regeln, Annahmen, Risiken.",
      "2. Architektur-Skizze passend zum Repository (AGENTS.md, gültige ADRs): Komponenten, Datenmodell, Schnittstellen, Teststrategie, Risiken; nur so tief, wie die Tickets es brauchen.",
      "3. Backlog und Sprints mit genau einem Aufruf von plan_submit (ADR 0058): Epics je Teilziel, darunter Stories oder Tasks mit eigenem Schlüssel, Beschreibung (Ziel, Kontext, Umfang und Nicht-Umfang, Testanforderung), Abnahmekriterien (eine je Eintrag), Story Points (höchstens 5; Größeres zerlegst du), Abhängigkeiten als Schlüssel und Bereiche (Pfade, die das Ticket ändert). Danach die Sprints in Reihenfolge, je mit einem Satz als Ziel, das Ugur danach prüfen kann.",
      // The plan carries no classification: the platform derives it per ticket (intelligence/task-intelligence.ts).
      "Modellklasse und Prüftiefe leitet die Plattform aus Titel, Beschreibung und Kriterien ab; schreib deshalb in die Beschreibung, was ein Ticket schwierig oder riskant macht.",
      "Ein Ticket passt in einen Pull Request. Was voneinander abhängt, liegt im selben oder in einem früheren Sprint. Was nebeneinander laufen kann, weil es einander nicht braucht und andere Bereiche ändert, steht im selben Sprint. Lieber mehrere kleine Sprints als ein großer; die Größe richtet sich nach der Definition of Ready und der Phase des Projekts.",
      "Meldet plan_submit Probleme, ist nichts angelegt: behebe sie und sende den ganzen Plan erneut.",
      "Frage mit ask_owner nur, was du nicht begründet annehmen kannst (höchstens fünf Fragen, je mit Vorschlag).",
      "Schließe mit einer Zusammenfassung für Ugur: Ziel, Architektur in wenigen Sätzen, die Sprints mit Ziel und Tickets, Risiken und was er entscheiden sollte.",
    ].join(" "),
  },
];

/** What the planner is told when Ugur sends the plan back; his words are in the context as his change requests. */
export const REVISION_NOTE =
  "Ugur hat den Plan gelesen und verlangt Änderungen (siehe „Ugurs Änderungswünsche zum Plan“). Dein voriger Plan steht oben als Artefakt. Plane vollständig neu: Übernimm, was er nicht beanstandet hat, und ändere, was er verlangt. Beginne deine Zusammenfassung damit, was sich gegenüber dem vorigen Plan geändert hat.";

/** A change request is a few sentences, not a new brief. */
export const CHANGE_REQUEST_LENGTH = { min: 10, max: 4_000 } as const;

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
