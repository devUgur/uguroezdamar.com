import { STAGE_LABELS } from "../core/profile.ts";
import { isProfileId, isStage, PROFILES, type ProjectProfile } from "../profiles/catalog.ts";
import type { StepDefinition } from "./delivery.ts";
import { PLANNER } from "./planning.ts";

/**
 * The goal of a project (ADR 0059, Z3): one step reads the repository once and writes both the assessment and a draft of
 * PRODUCT.md, the file in the project's repository that every later plan is measured against. The owner approves the
 * draft or asks for changes; on approval the platform commits it on a branch of its own and opens a pull request
 * (projects/goal.ts). Assessment and draft in one step, because each of them would read the same repository.
 */
export const GOAL_STEP = "goal";
export const PRODUCT_FILE = "PRODUCT.md";
/** A draft longer than this is no longer a goal but a specification. */
export const PRODUCT_CHARS = 12_000;

/** The headings a PRODUCT.md needs; the platform reads success criteria and milestones from them later (Z4, Z5). */
export const PRODUCT_SECTIONS = ["Zweck", "Nutzer", "Erfolgskriterien", "Nicht-Ziele", "Leitplanken", "Technik", "Meilensteine"] as const;

export const ONBOARDING: StepDefinition[] = [
  {
    id: GOAL_STEP,
    agentId: PLANNER,
    label: "Ziel und Bestandsaufnahme",
    instruction: [
      "Erarbeite das Ziel des Projekts als PRODUCT.md, als Product Owner, der das Repository zum ersten Mal gründlich liest.",
      "1. Bestandsaufnahme aus dem Repository (README, AGENTS.md, gültige ADRs, Manifeste, Tests, CI): was es heute kann, Technik und Versionen, Tests und CI, Abhängigkeiten mit erkennbarem Rückstand, Risiken, Abstand zum Profil. Nur, was du nachgelesen hast; nenne Dateien mit Pfad.",
      `2. Entwurf der ${PRODUCT_FILE} nach der Vorlage unten. Gibt es die Datei schon, ist sie die Grundlage: übernimm, was stimmt, und schlage Änderungen vor. Erfolgskriterien sind messbar, Meilensteine haben Ergebnis, Abnahmekriterien und Appetit (wie viel Aufwand es höchstens wert ist).`,
      "Was du nicht begründet annehmen kannst, schreibst du unter „Offene Fragen“ in den Entwurf, je mit deinem Vorschlag; Ugur beantwortet sie mit seinen Änderungswünschen. ask_owner nur, wenn ohne Antwort gar kein Entwurf möglich ist.",
      `Ändere keinen Code und lege keine Tickets oder Pläne an (kein plan_submit, kein task_create). Die Plattform legt die Datei nach Ugurs Freigabe per Pull Request an.`,
      `Antwort: zuerst die Bestandsaufnahme (höchstens 4.000 Zeichen), dann „Übergabe:“ in drei bis sechs Stichpunkten, am Ende genau ein Block \`\`\`product mit dem vollständigen Inhalt der ${PRODUCT_FILE} (höchstens ${PRODUCT_CHARS.toLocaleString("de-DE")} Zeichen), danach nichts mehr.`,
    ].join("\n"),
  },
];

/** What the planner is told when Ugur sends the draft back. */
export const GOAL_REVISION_NOTE =
  "Ugur hat den Entwurf der PRODUCT.md gelesen und verlangt Änderungen oder beantwortet offene Fragen (siehe „Ugurs Änderungswünsche“). Dein voriger Entwurf steht oben als Artefakt. Schreibe die Datei vollständig neu: Übernimm, was er nicht beanstandet hat, und ändere, was er verlangt. Die Bestandsaufnahme wiederholst du nur, wo sich etwas geändert hat. Beginne mit dem, was sich gegenüber dem vorigen Entwurf geändert hat.";

/**
 * The skeleton of a PRODUCT.md for this kind of project: the profile's open questions are the hints of the sections
 * they belong to, and the first milestone is the first epic of the profile in its stage.
 */
export function productTemplate(project: ProjectProfile & { name: string }): string {
  const profile = isProfileId(project.profile) ? PROFILES[project.profile] : null;
  const stage = isStage(project.stage) ? project.stage : "mvp";
  const first = profile ? `${STAGE_LABELS[stage]}: ${profile.firstEpic[stage]}` : "der kleinste Stand, der echten Nutzen zeigt";
  return [
    `# ${project.name}`,
    "",
    "## Zweck",
    "Ein Satz: wem das Projekt was ermöglicht.",
    "",
    "## Nutzer",
    "Wer es nutzt, mit welchem Hauptablauf.",
    "",
    "## Erfolgskriterien",
    "- messbar, mit Zahl oder prüfbarer Bedingung",
    "",
    "## Nicht-Ziele",
    "- was bewusst nicht gebaut wird",
    "",
    "## Leitplanken",
    "- Immer: …",
    "- Erst fragen: …",
    "- Nie: …",
    "",
    "## Technik",
    "Grundsätze: Plattform, Sprache, Daten, Hosting, Tests.",
    "",
    "## Meilensteine",
    `### M1: ${first}`,
    "- Ergebnis: …",
    "- Abnahmekriterien: …",
    "- Appetit: z. B. zwei Sprints",
    "",
    "## Offene Fragen",
    "- Frage – Vorschlag",
    ...(profile ? ["", `<!-- Für ${profile.label} zu klären: ${profile.questions.join(" ")} -->`] : []),
  ].join("\n");
}

/**
 * What a coding CLI on a machine is told on top of the step's prompt: it has no tools of the platform, so a question it
 * cannot settle goes into the draft, not to ask_owner.
 */
export function machineGoalRules(machine: string): string {
  return [
    `Du arbeitest auf dem Rechner „${machine}“ in einem frischen Checkout des Projekts. Lies das Repository selbst; ändere keine Dateien, was du änderst, wird verworfen.`,
    "Du hast hier keine Werkzeuge der Plattform (kein ask_owner, kein plan_submit). Offene Fragen gehören in den Abschnitt „Offene Fragen“ des Entwurfs.",
    `Antwort samt Block höchstens 18.000 Zeichen. Der Block \`\`\`product steht am Ende und enthält die ganze ${PRODUCT_FILE}.`,
  ].join("\n");
}

const PRODUCT_BLOCK = /```product\s*\n([\s\S]*?)\n?```\s*$/;

export interface GoalDraft {
  /** The answer without the block: assessment and handoff. */
  text: string;
  product: string | null;
  problems: string[];
}

/** The PRODUCT.md a step ended its answer with, checked for the sections the platform relies on. */
export function goalIn(answer: string): GoalDraft {
  const match = PRODUCT_BLOCK.exec(answer.trimEnd());
  if (!match) return { text: answer.trim(), product: null, problems: [`Kein Block \`\`\`product mit der ${PRODUCT_FILE} am Ende der Antwort.`] };
  const text = answer.slice(0, match.index).trim();
  const product = `${(match[1] ?? "").trim()}\n`;
  const problems = productProblems(product);
  return { text, product: problems.length ? null : product, problems };
}

export function productProblems(product: string): string[] {
  const problems: string[] = [];
  if (product.length > PRODUCT_CHARS) problems.push(`Die ${PRODUCT_FILE} ist länger als ${PRODUCT_CHARS.toLocaleString("de-DE")} Zeichen.`);
  if (!/^# \S/m.test(product)) problems.push("Die Überschrift mit dem Projektnamen fehlt.");
  const headings = new Set([...product.matchAll(/^## +(.+?)\s*$/gm)].map((found) => (found[1] ?? "").trim()));
  const missing = PRODUCT_SECTIONS.filter((section) => !headings.has(section));
  if (missing.length) problems.push(`Abschnitte fehlen: ${missing.join(", ")}.`);
  if (!/^### +\S/m.test(product.split(/^## +Meilensteine\s*$/m)[1] ?? "")) problems.push("Unter „Meilensteine“ steht kein Meilenstein (### …).");
  return problems;
}

/** The fingerprint of an approved PRODUCT.md (projects.goal_sha): sha-256 of its text, hex. */
export async function goalHash(product: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(product)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
