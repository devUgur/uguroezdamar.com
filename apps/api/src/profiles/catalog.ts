import {
  defineProfile,
  PROJECT_STAGES,
  type ProfileAudience,
  type ProfileDefinition,
  type ProjectStage,
  SHARED_DONE,
  SHARED_READY,
  STAGE_LABELS,
  STAGE_RULES,
  VERSIONINGS,
  type Versioning,
  VERSIONING_RULES,
} from "../core/profile.ts";

/**
 * The kinds of projects the team plans for (ADR 0058, B1). A new kind is an entry here; nothing else changes.
 * Questions and epics are what a lead of that kind of project asks and builds first, kept to a few lines each.
 */
export const PROFILES = {
  "web-app": defineProfile({
    id: "web-app",
    label: "Web-App",
    summary: "Anwendung im Browser mit Anmeldung, Daten und Abläufen.",
    questions: ["Wer nutzt sie, mit welchem Hauptablauf?", "Welche Daten, und wem gehören sie?", "Anmeldung nötig, mit welchen Rollen?", "Wo läuft sie (Hosting, Datenbank)?"],
    firstEpic: { idea: "Klickbarer Prototyp des Hauptablaufs", mvp: "Hauptablauf vom Einstieg bis zum Ergebnis, mit echten Daten", v1: "Fehlerfälle, Rechte und Barrierefreiheit des Hauptablaufs", maintenance: "Gemeldete Fehler und Abhängigkeiten" },
    ready: ["betroffene Seiten oder Endpunkte genannt"],
    done: ["Oberfläche auf schmalem und breitem Bildschirm geprüft", "keine Secrets im Code"],
    defaultVersioning: "continuous",
    design: true,
  }),
  "mobile-app": defineProfile({
    id: "mobile-app",
    label: "Mobile-App",
    summary: "App für iOS oder Android, nativ oder plattformübergreifend.",
    questions: ["iOS, Android oder beides; welches Framework?", "Hauptablauf und Zielgruppe?", "Offline nötig, Push-Nachrichten?", "Verteilung: Store, TestFlight, intern?"],
    firstEpic: { idea: "Prototyp des Hauptbildschirms", mvp: "Hauptablauf auf einem Gerät, intern verteilbar", v1: "Store-Reife: Berechtigungen, Fehlerfälle, Datenschutzangaben", maintenance: "Absturzberichte und Betriebssystem-Updates" },
    ready: ["betroffene Bildschirme genannt"],
    done: ["auf dem kleinsten unterstützten Bildschirm geprüft"],
    defaultVersioning: "semver",
    design: true,
  }),
  game: defineProfile({
    id: "game",
    label: "Spiel",
    summary: "Spiel mit Kernschleife, Steuerung und Inhalten.",
    questions: ["Kernschleife in einem Satz: was tut der Spieler immer wieder?", "Plattform und Engine?", "Steuerung (Tastatur, Touch, Controller)?", "Grafikstil und Umfang (Level, Dauer)?"],
    firstEpic: { idea: "Spielbarer Prototyp der Kernschleife ohne Grafik", mvp: "Vertical Slice: ein Level mit Kernschleife, Ziel, Sieg und Niederlage", v1: "Inhalte, Menüs, Speichern, Einstellungen, Leistung", maintenance: "Balancing, Fehler und Leistung" },
    ready: ["betroffene Szene oder Mechanik genannt"],
    done: ["im Spiel ausprobiert, mit Schritten zum Nachspielen im PR", "Bildrate auf dem Zielgerät nicht schlechter"],
    defaultVersioning: "semver",
    design: true,
  }),
  library: defineProfile({
    id: "library",
    label: "Bibliothek",
    summary: "Paket, das andere Projekte einbinden.",
    questions: ["Wer bindet sie ein, in welcher Sprache und Laufzeit?", "Welche öffentliche Schnittstelle zuerst?", "Wo wird veröffentlicht (npm, PyPI, privat)?"],
    firstEpic: { idea: "Entwurf der öffentlichen Schnittstelle mit Beispielen", mvp: "Kernfunktion mit Tests und Beispiel in der README", v1: "Stabile Schnittstelle, Doku, Typen, Veröffentlichung", maintenance: "Fehler, Abhängigkeiten, Kompatibilität" },
    ready: ["Änderung der öffentlichen Schnittstelle benannt oder ausgeschlossen"],
    done: ["öffentliche Schnittstelle getestet und dokumentiert", "Bruch der Schnittstelle nur mit Major-Version"],
    defaultVersioning: "semver",
    design: false,
  }),
  service: defineProfile({
    id: "service",
    label: "Service / API",
    summary: "Dienst ohne eigene Oberfläche: API, Worker, Hintergrundaufträge.",
    questions: ["Wer ruft ihn auf, und wie wird er angemeldet?", "Welche Endpunkte oder Aufträge zuerst?", "Daten, Speicher und Laufzeit?", "Wie wird er überwacht?"],
    firstEpic: { idea: "Ein Endpunkt als Durchstich", mvp: "Haupt-Endpunkte mit Anmeldung, Validierung und Tests", v1: "Limits, Fehlerbilder, Logs, Betriebsdoku", maintenance: "Fehler, Sicherheit, Abhängigkeiten" },
    ready: ["Vertrag des Endpunkts (Ein- und Ausgabe) genannt"],
    done: ["Eingaben validiert, Fehler mit Ursache geloggt", "Vertragsänderung dokumentiert"],
    defaultVersioning: "continuous",
    design: false,
  }),
  website: defineProfile({
    id: "website",
    label: "Website",
    summary: "Inhaltsseiten wie Portfolio, Landingpage oder Blog.",
    questions: ["Für wen, mit welchem Ziel (Kontakt, Verkauf, Lesen)?", "Welche Seiten und Inhalte gibt es schon?", "Sprachen, Domain und Hosting?"],
    firstEpic: { idea: "Seitenstruktur und Startseite als Entwurf", mvp: "Startseite und wichtigste Unterseite mit echten Inhalten", v1: "SEO, Barrierefreiheit, Leistung, Rechtstexte", maintenance: "Inhalte, Fehler und Abhängigkeiten" },
    ready: ["betroffene Seiten und Inhalte genannt"],
    done: ["keine erfundenen Inhalte", "Seite auf schmalem und breitem Bildschirm geprüft"],
    defaultVersioning: "continuous",
    design: true,
  }),
} as const satisfies Record<string, ProfileDefinition>;

export type ProfileId = keyof typeof PROFILES;
export const PROFILE_IDS = Object.keys(PROFILES) as ProfileId[];

export function isProfileId(value: unknown): value is ProfileId {
  return typeof value === "string" && value in PROFILES;
}
export function isStage(value: unknown): value is ProjectStage {
  return PROJECT_STAGES.includes(value as ProjectStage);
}
export function isVersioning(value: unknown): value is Versioning {
  return VERSIONINGS.includes(value as Versioning);
}

/** A project's choice as stored; any field may be missing. */
export interface ProjectProfile {
  profile: string | null;
  stage: string | null;
  versioning: string | null;
}

/** What a step is told about the project. Each audience gets only its part, so the prompt stays small. */
export function profileBrief(project: ProjectProfile, audience: ProfileAudience): string {
  const profile = isProfileId(project.profile) ? PROFILES[project.profile] : null;
  const stage = isStage(project.stage) ? project.stage : null;
  if (audience === "intake") return intakeBrief(profile, stage);
  if (!profile && audience !== "plan") {
    return `Definition of Done: ${SHARED_DONE.join("; ")}.`;
  }
  if (!profile) {
    return [
      `Projektprofil: noch nicht festgelegt. Leite Typ (${PROFILE_IDS.join(", ")}), Phase (${PROJECT_STAGES.join(", ")}) und Versionierung aus Repository und Wunsch ab, setze sie mit project_profile und nenne sie in der Zusammenfassung. Ist das nicht begründet möglich, frage mit ask_owner.`,
      `Definition of Ready je Ticket: ${SHARED_READY.join("; ")}.`,
    ].join("\n");
  }
  const versioning = isVersioning(project.versioning) ? project.versioning : profile.defaultVersioning;
  const done = [...SHARED_DONE, ...profile.done];
  if (audience !== "plan") return `Projekt: ${profile.label}${stage ? `, Phase ${STAGE_LABELS[stage]}` : ""}. Definition of Done: ${done.join("; ")}.`;
  return [
    `Projektprofil: ${profile.label} (${profile.summary})${stage ? ` Phase: ${STAGE_LABELS[stage]}.` : " Phase: nicht festgelegt, leite sie ab und setze sie mit project_profile."}`,
    stage ? `Was ein Sprint in dieser Phase liefert: ${STAGE_RULES[stage]} Erstes Epic, falls es fehlt: ${profile.firstEpic[stage]}.` : "",
    `Versionierung: ${VERSIONING_RULES[versioning]}`,
    `Vor dem Planen geklärt (sonst ask_owner): ${profile.questions.join(" ")}`,
    `Definition of Ready je Ticket: ${[...SHARED_READY, ...profile.ready].join("; ")}.`,
    `Definition of Done je Ticket: ${done.join("; ")}.`,
  ].filter(Boolean).join("\n");
}

/**
 * The brief of an initiative (ADR 0058, B2): the questions of the project's kind are the fields intake has to clear.
 * Asked is only what neither the wish, the repository nor an earlier answer settles; every answer is stored at once
 * (owner_questions) and the step runs again with it, so a conversation can pause for days and go on where it stopped.
 */
function intakeBrief(profile: ProfileDefinition | null, stage: ProjectStage | null): string {
  if (!profile) {
    return `Projektprofil: noch nicht festgelegt. Nenne in deiner Zusammenfassung Typ (${PROFILE_IDS.join(", ")}), Phase (${PROJECT_STAGES.join(", ")}) und Versionierung, wie du sie aus Repository und Wunsch ableitest; der Planer setzt sie. Ist der Typ nicht ableitbar, frage danach.`;
  }
  return [
    `Projektprofil: ${profile.label}${stage ? `, Phase ${STAGE_LABELS[stage]}` : ""}.`,
    `Pflichtfelder des Briefs: ${profile.questions.join(" ")}`,
    "Beantworte jedes Feld in deiner Zusammenfassung mit Quelle (Wunsch, Repository, Ugurs Antwort). Frage mit ask_owner nur nach Feldern, die keine Quelle beantwortet, wo möglich als Ja/Nein oder Auswahl mit deiner Empfehlung.",
  ].join("\n");
}
