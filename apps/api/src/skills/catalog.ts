import { defineSkill, type SkillDefinition, type SkillScope, skillSection } from "../core/skill.ts";

/**
 * The platform's skills (ADR 0058, B6). A new rule for a kind of work is a skill here, bound to the roles, steps and
 * profiles it concerns; no prompt changes. Rules every role always needs stay in agents/registry.ts.
 */
export const SKILLS: readonly SkillDefinition[] = [
  defineSkill({
    id: "architecture-sketch",
    description: "Architektur-Skizze in der Planung: was ein Tech Lead vor dem Backlog klärt. Für den Planer im Schritt plan.",
    roles: ["product-owner"],
    steps: ["plan"],
    rules: [
      "Erst lesen: AGENTS.md, gültige ADRs und die Stellen, die sich ändern; graph_neighbors zeigt billig, was an einer Datei hängt.",
      "Jede Technikentscheidung mit einer verworfenen Alternative und dem Grund; was dauerhaft gilt, wird ein Ticket für eine ADR.",
      "Paketgrenzen und Datenmodell zuerst festlegen, dann die Tickets schneiden; eine Schemaänderung ist ein eigenes, frühes Ticket.",
      "Zu jedem Risiko ein Ticket oder eine Frage an Ugur, nie nur ein Satz in der Zusammenfassung.",
    ],
  }),
  defineSkill({
    id: "backlog-slicing",
    description: "Backlog schneiden und Sprints bilden: was ein Scrum Master prüft. Für den Planer im Schritt plan.",
    roles: ["product-owner"],
    steps: ["plan"],
    rules: [
      "Vertikal schneiden: jedes Ticket liefert etwas Prüfbares von der Oberfläche bis zu den Daten, keine reinen Schicht-Tickets, außer Schema und Grundgerüst.",
      "Ein Ticket ist fertig beschreibbar, wenn ein Entwickler ohne Rückfrage beginnen kann; sonst ist es zu groß oder unklar.",
      "Was viele Tickets brauchen (Schema, Prüfskript, gemeinsame Bausteine), kommt in den ersten Sprint.",
      "Bereiche eng fassen (Ordner oder Datei), damit Tickets nebeneinander laufen können.",
    ],
  }),
  defineSkill({
    id: "game-planning",
    description: "Spiele planen: Kernschleife zuerst, Inhalte zuletzt. Für den Planer, wenn das Projekt ein Spiel ist.",
    roles: ["product-owner"],
    steps: ["plan"],
    profiles: ["game"],
    rules: [
      "Erst die Kernschleife spielbar machen, mit Platzhaltergrafik; Grafik, Ton und Menüs folgen in späteren Sprints.",
      "Jeder Sprint endet mit einem Stand, den Ugur spielen kann, und nennt im Ziel, was er ausprobieren soll.",
      "Zahlen für das Balancing in eine Datei auslagern, damit Anpassungen eigene kleine Tickets sind.",
    ],
  }),
  defineSkill({
    id: "release-tickets",
    description: "Releases planen, wenn das Projekt nach SemVer versioniert. Für den Planer im Schritt plan.",
    roles: ["product-owner"],
    steps: ["plan"],
    profiles: ["mobile-app", "game", "library"],
    rules: [
      "Jedes Release endet mit einem Ticket: Version anheben, CHANGELOG.md nach Keep a Changelog ergänzen; das Taggen bleibt Ugur.",
      "Ein Bruch der öffentlichen Schnittstelle steht im Ticket und im CHANGELOG unter „Breaking“.",
    ],
  }),
  defineSkill({
    id: "git-workflow",
    description: "Branches, Commits und Pull Requests der Agenten. Für jede Rolle, die committet, in der Umsetzung.",
    roles: ["developer", "chef"],
    steps: ["implement"],
    rules: [
      "Ein Branch je Ticket: agent/<kurzer-name>; nie auf main, nie auf einen fremden Branch.",
      "Kleine Commits mit Nachricht im Imperativ, die sagt, was und warum; keine Formatierungsänderungen an fremden Stellen.",
      "Gibt es für das Ticket schon einen Pull Request, auf dessen Branch weiterarbeiten.",
      "Im Pull Request: was, warum, wie prüfen, und jedes Abnahmekriterium mit seinem Nachweis.",
    ],
  }),
  defineSkill({
    id: "review-checklist",
    description: "Worauf die QA außer den Abnahmekriterien achtet. Für den Reviewer in der QA.",
    roles: ["reviewer"],
    steps: ["qa"],
    rules: [
      "Sicherheit: Eingaben validiert, keine Secrets im Diff, Berechtigungen serverseitig geprüft.",
      "Umfang: Änderungen außerhalb der Bereiche des Tickets sind ein Befund, außer Prüfskript und Korrekturen, die die Prüfung grün machen.",
      "Tests: Neue Logik hat einen Test, der ohne die Änderung fehlschlagen würde.",
    ],
  }),
];

/** The skills section of a step's prompt (ADR 0058, B6). */
export function skillsFor(scope: SkillScope): string {
  return skillSection(SKILLS, scope);
}
