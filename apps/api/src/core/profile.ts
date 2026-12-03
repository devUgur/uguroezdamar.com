/**
 * What kind of project a repository is, and how far along (ADR 0058, B1). A profile is data, like a role: the planner,
 * the developer and QA read only the part that concerns their step, so the rules of a game never reach the prompt of a
 * library. Nothing here calls a model or the database.
 */
export const PROJECT_STAGES = ["idea", "mvp", "v1", "maintenance"] as const;
export type ProjectStage = (typeof PROJECT_STAGES)[number];

export const VERSIONINGS = ["semver", "continuous"] as const;
export type Versioning = (typeof VERSIONINGS)[number];

/**
 * Who reads the profile: intake clears the brief with it (ADR 0058, B2), the planner plans with it, the developer
 * builds to it, QA checks against it.
 */
export type ProfileAudience = "intake" | "plan" | "implement" | "qa";

export interface ProfileDefinition {
  id: string;
  label: string;
  /** One sentence: what this kind of project is. */
  summary: string;
  /** What the planner must know before it can plan this kind of project; asked when the wish does not say it. */
  questions: readonly string[];
  /** The first epic per stage: the smallest thing that shows the stage is reached. */
  firstEpic: Record<ProjectStage, string>;
  /** Added to the shared Definition of Ready. */
  ready: readonly string[];
  /** Added to the shared Definition of Done. */
  done: readonly string[];
  defaultVersioning: Versioning;
  /** Has a user interface: its initiatives are designed before they are planned (orchestration plan O4). */
  design: boolean;
}

export function defineProfile(profile: ProfileDefinition): Readonly<ProfileDefinition> {
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(profile.id)) throw new Error(`Profil-ID "${profile.id}" ist ungültig.`);
  return Object.freeze(profile);
}

export const STAGE_LABELS: Record<ProjectStage, string> = { idea: "Idee", mvp: "MVP", v1: "Version 1", maintenance: "Pflege" };

/** What a sprint has to deliver in each stage. Short on purpose: it goes into every planning prompt. */
export const STAGE_RULES: Record<ProjectStage, string> = {
  idea: "Erst klären, dann bauen: ein kurzer Sprint mit Prototyp oder Spike, der die größte Unsicherheit beantwortet. Kein Feinschliff.",
  mvp: "Der kleinste durchgehende Ablauf, der echten Nutzen zeigt, zuerst; alles andere bleibt im Backlog. Das erste Release ist 0.1.0.",
  v1: "Vollständig und belastbar: Fehlerfälle, Tests, Doku, Barrierefreiheit und Betrieb. Das Release ist 1.0.0.",
  maintenance: "Fehler, Sicherheit, Abhängigkeiten und kleine Verbesserungen. Kein neues Architekturkapitel; Patch- oder Minor-Release.",
};

export const VERSIONING_RULES: Record<Versioning, string> = {
  semver: "SemVer: Jedes Release endet mit einem Release-Ticket (Version anheben, CHANGELOG.md ergänzen). Den Tag vX.Y.Z setzt Ugur mit dem Merge nach main.",
  continuous: "Fortlaufend: Jeder Merge ist ausgeliefert; keine Versionsnummern, CHANGELOG.md nur bei sichtbaren Änderungen.",
};

/** Every ticket, whatever the project (ADR 0058): what makes it startable and what makes it finished. */
export const SHARED_READY: readonly string[] = [
  "Ziel in einem Satz und betroffene Bereiche (Pfade) genannt",
  "Abnahmekriterien prüfbar, eine je Zeile",
  "höchstens 5 Story Points, passt in einen Pull Request",
  "Abhängigkeiten angelegt",
];
export const SHARED_DONE: readonly string[] = [
  "jedes Abnahmekriterium erfüllt und benannt",
  "code_verify auf dem letzten Commit grün",
  "Pull Request mit was, warum und wie prüfen",
];
