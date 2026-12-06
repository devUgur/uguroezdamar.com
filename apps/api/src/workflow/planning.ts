/**
 * The planning workflow (ADR 0041, slimmed 29.11.2026 in docs/product/durchstich-plan.md): the Chef takes in Ugur's
 * wish, one planner turns it into requirements, an architecture sketch, a backlog and a proposed sprint; then Ugur
 * approves. Its steps are `definitions/flows/planning/` (orchestration plan O1); each step's full answer is kept as an
 * artifact.
 */
/** The agent that writes the plan, and that Ugur talks to about it (work/initiatives.ts). */
export const PLANNER = "product-owner";

/** A change request is a few sentences, not a new brief. */
export const CHANGE_REQUEST_LENGTH = { min: 10, max: 4_000 } as const;

export const PLANNING_RULE =
  "Arbeite gründlich, aber ohne Fülltext. Schreibe dein Ergebnis vollständig in deine Antwort (es wird als Artefakt gespeichert) und schließe mit „Übergabe:“ in drei bis sechs Stichpunkten. Ändere keinen Code. Jedes Repository braucht ein Prüfskript, das code_verify ausführt (package.json mit „check“ und den dafür nötigen devDependencies). Es gehört immer zum Ticket, das es als Erstes braucht, ebenso Korrekturen, die die Prüfung grün machen; beides ist nie ein Verstoß gegen den Umfang.";

