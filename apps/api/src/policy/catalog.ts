import { PROTECTED_PATHS } from "../approvals.ts";

/**
 * The action catalog of the policy engine (ADR 0040, phase P2). Every tool call is one action of a risk class;
 * the project's autonomy level decides per class whether it runs, waits for Ugur or is refused.
 */
export const AUTONOMY_LEVELS = ["manual", "balanced", "high", "max"] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];

/**
 * Until the owner chooses a level for a project, it works as before P2: every write waits for approval.
 * ADR 0040, O4 recommends "balanced"; that is the owner's call per project.
 */
export const DEFAULT_AUTONOMY: AutonomyLevel = "manual";

export type ActionClass =
  | "read"
  | "work"
  | "branch"
  | "preview"
  | "pr"
  | "deps"
  | "pipeline"
  | "release"
  | "merge"
  | "project"
  | "rules"
  | "publish"
  | "secrets"
  | "spend"
  | "infra";

export type Verdict = "allow" | "approve";

interface ClassRule {
  label: string;
  /** What happens at manual, balanced, high and max. */
  levels: Record<AutonomyLevel, Verdict>;
  /** Never automatic, whatever the project says: the global limit of ADR 0040. */
  hard?: boolean;
  /** For a hard class: what the owner can approve once in place of every single action. */
  frame?: string;
  /** Whether that frame exists: until then the class only says what is planned. */
  framed?: boolean;
}

export const CLASSES: Record<ActionClass, ClassRule> = {
  read: { label: "Lesen, Wissen, Prüfen", levels: { manual: "allow", balanced: "allow", high: "allow", max: "allow" } },
  work: { label: "Aufgaben im Backlog anlegen", levels: { manual: "allow", balanced: "allow", high: "allow", max: "allow" } },
  branch: { label: "Commit auf einen Arbeitszweig (agent/…)", levels: { manual: "approve", balanced: "allow", high: "allow", max: "allow" } },
  preview: { label: "Preview-Deploy", levels: { manual: "approve", balanced: "allow", high: "allow", max: "allow" } },
  pr: { label: "Pull Request öffnen", levels: { manual: "approve", balanced: "approve", high: "allow", max: "allow" } },
  deps: { label: "Abhängigkeiten ändern", levels: { manual: "approve", balanced: "approve", high: "approve", max: "allow" } },
  pipeline: { label: "CI/CD, Deploy-Konfiguration, Anmeldung, Freigaberegeln", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true },
  release: { label: "Release-PR nach main", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true },
  // ADR 0073: accepting a ticket is its merge. The platform does it by itself from "max" on (AUTOMATIONS.merge,
  // workflow/complete.ts, with all of its checks); the Assistent does it on the owner's word (ticket_control).
  merge: { label: "Ticket abnehmen: Pull Request mergen", levels: { manual: "approve", balanced: "approve", high: "approve", max: "allow" } },
  project: { label: "Projekte und Repositories anlegen, verbinden oder entfernen", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true },
  // ADR 0073: the rules themselves. Only the Assistent has a tool for it, and it runs only on the owner's word.
  rules: { label: "Betriebsart eines Projekts und Einstellungen der Mitarbeiter ändern", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true },
  // Platform masterplan, P8 (G2, G3): what reaches beyond the platform stays with the owner at every level. No tool
  // falls into these yet; a plugin's capability names its class (plugins/capabilities.ts), so the rule is in place
  // before the first plugin publishes, spends or creates something.
  publish: { label: "Nach außen veröffentlichen (Beitrag, Video, Paket)", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true, frame: "Ein Redaktionsplan, den du je Kanal freigibst, kann die einzelne Freigabe ersetzen." },
  secrets: { label: "Variablen und Secrets setzen oder ändern", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true },
  spend: { label: "Ein einzelner bezahlter Auftrag (Bild, Stimme, Rendern)", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true, frame: "Ein Geldrahmen, den du je Projekt freigibst, kann die einzelne Freigabe ersetzen." },
  infra: { label: "Eine Ressource bei einem Anbieter anlegen oder löschen", levels: { manual: "approve", balanced: "approve", high: "approve", max: "approve" }, hard: true, frame: "Die Freigabe am Anfang der Projektfabrik nennt, was entsteht, und gilt für genau das.", framed: true },
};

const rank = (level: AutonomyLevel) => AUTONOMY_LEVELS.indexOf(level);

/** The stricter of two levels. */
export function stricter(a: AutonomyLevel, b: AutonomyLevel): AutonomyLevel {
  return rank(a) <= rank(b) ? a : b;
}

/** Whether a level is at least `from`. */
export function reaches(level: AutonomyLevel, from: AutonomyLevel): boolean {
  return rank(level) >= rank(from);
}

/**
 * What the platform itself does from a level on. No agent calls these as a tool, so they are not action classes; they
 * hang on the same level and are shown beside them, so that no rule of the autonomy is hidden in the code.
 */
export const AUTOMATIONS = {
  local: {
    label: "Tickets auf deinen Rechnern umsetzen, mit dem Coding-CLI deines Abos",
    // From the level at which a commit to the ticket's branch runs alone (owner, 01.12.2026, E12): what the machine
    // built is committed and checked; the pull request then follows the level like every other one.
    from: "balanced",
    below: "Darunter setzt der Entwickler in der Cloud um, mit einem API-Modell, und fragt vor jedem Commit.",
    never: null,
  },
  merge: {
    label: "Pull Request nach bestandener Prüfung mergen",
    from: "max",
    below: "Darunter mergst du selbst.",
    never: "Nie bei geschützten Dateien und nie im Repository der Plattform.",
  },
} as const satisfies Record<string, { label: string; from: AutonomyLevel; below: string; never: string | null }>;

/** The classes the calls of a tool can fall into (classify); a tool that is not listed only reads. */
const TOOL_CLASSES: Record<string, ActionClass[]> = {
  task_create: ["work"],
  task_refine: ["work"],
  ask_owner: ["work"],
  sprint_propose: ["work"],
  project_profile: ["work"],
  plan_submit: ["work"],
  initiative_start: ["work"],
  plan_revise: ["work"],
  work_amend: ["work"],
  repo_commit_files: ["branch", "deps", "pipeline"],
  repo_open_pull_request: ["pr", "release"],
  preview_deploy: ["preview"],
  project_register: ["project"],
  repo_create: ["project"],
  project_manage: ["release", "project", "rules"],
  ticket_control: ["work", "merge"],
  team_settings: ["rules"],
};

/** Whether every call of a tool only reads; a report step gets no other (workflow/report.ts). */
export const onlyReads = (tool: string): boolean => !TOOL_CLASSES[tool];

/** What an agent with these tools can do at all, in the order of the catalog. Everybody reads. */
export function classesOf(tools: readonly string[]): ActionClass[] {
  const reachable = new Set<ActionClass>(["read", ...tools.flatMap((tool) => TOOL_CLASSES[tool] ?? [])]);
  return (Object.keys(CLASSES) as ActionClass[]).filter((id) => reachable.has(id));
}

/** project_manage's actions in the words of the log and the approval card. */
const PROJECT_ACTS: Record<string, string> = {
  register: "Projekt registrieren",
  create: "Repository anlegen",
  archive: "Projekt aus der Liste nehmen",
  rename: "Projekt umbenennen oder beschreiben",
  attach: "Repository verbinden",
  detach: "Repository lösen",
};

const DEPENDENCY_FILES = /(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|package-lock\.json|yarn\.lock|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|go\.mod|go\.sum|Cargo\.(toml|lock))$/;

export interface ClassifiedAction {
  class: ActionClass;
  /** Short and concrete, for the decision log and the approval card. */
  detail: string;
}

function commitPaths(args: Record<string, unknown>): string[] {
  const files = Array.isArray(args.files) ? (args.files as { path?: unknown }[]) : [];
  return files.map((file) => (typeof file.path === "string" ? file.path.replace(/^\/+/, "") : "?"));
}

/**
 * Which class a call belongs to. Tools that change nothing outside the platform are "read"; the classes of writing
 * tools depend on their arguments: a commit is judged by its branch and the paths it touches, the riskiest wins.
 */
export function classify(tool: string, args: Record<string, unknown>, writeMode: "pr-only" | "dev-first" = "pr-only"): ClassifiedAction {
  switch (tool) {
    case "task_create":
      return { class: "work", detail: `Aufgabe „${String(args.title ?? "")}“` };
    case "task_refine":
      return { class: "work", detail: "Ziel und Abnahmekriterien der Aufgabe" };
    case "ask_owner":
      return { class: "work", detail: "Rückfragen an Ugur" };
    case "sprint_propose":
      return { class: "work", detail: `Sprint vorschlagen: ${String(args.name ?? "")}` };
    case "plan_submit":
      return { class: "work", detail: `Plan anlegen: ${Array.isArray(args.epics) ? args.epics.length : 0} Epics, ${Array.isArray(args.sprints) ? args.sprints.length : 0} Sprints` };
    case "project_profile":
      return { class: "work", detail: `Projektprofil: ${[args.profile, args.stage, args.versioning].filter(Boolean).join(", ")}` };
    case "initiative_start":
      return { class: "work", detail: `Vorhaben planen: ${String(args.title ?? "")}` };
    case "plan_revise":
      return { class: "work", detail: "Plan mit Änderungswünschen zurück in die Planung" };
    case "work_amend":
      return { class: "work", detail: `Nachtrag zu ${String(args.target ?? "")}` };
    case "repo_commit_files": {
      const paths = commitPaths(args);
      const branch = typeof args.branch === "string" && args.branch ? args.branch : "?";
      const guarded = paths.filter((path) => PROTECTED_PATHS.some((entry) => entry.pattern.test(path)));
      if (guarded.length) return { class: "pipeline", detail: `Commit auf ${branch}: ${guarded.join(", ")}` };
      const dependencies = paths.filter((path) => DEPENDENCY_FILES.test(path));
      if (dependencies.length) return { class: "deps", detail: `Commit auf ${branch}: ${dependencies.join(", ")}` };
      if (branch.startsWith("agent/")) return { class: "branch", detail: `Commit auf ${branch}: ${paths.length} Datei(en)` };
      // Any other branch is refused by the tool itself (dev and main since 03.12.2026); still never automatic.
      return { class: "release", detail: `Commit auf ${branch}` };
    }
    case "repo_open_pull_request": {
      const branch = String(args.branch ?? "?");
      if (branch === "dev") return { class: "release", detail: "Pull Request dev → main" };
      return { class: "pr", detail: `Pull Request ${branch} → ${writeMode === "dev-first" ? "dev" : "Standardbranch"}` };
    }
    case "preview_deploy":
      return { class: "preview", detail: `Preview von ${String(args.ref ?? args.pullRequest ?? "?")}` };
    case "project_register":
      return { class: "project", detail: `Projekt registrieren: ${String(args.repo ?? "?")}` };
    case "repo_create":
      return { class: "project", detail: `Repository anlegen: ${String(args.name ?? "?")}` };
    case "project_manage": {
      const action = String(args.action ?? "?");
      const subject = [args.project, args.repo, args.name].filter((part) => typeof part === "string" && part).join(", ");
      if (action === "release") return { class: "release", detail: `Pull Request dev → main: ${subject}` };
      if (action === "mode") return { class: "rules", detail: `Betriebsart „${String(args.mode ?? "?")}“: ${subject}` };
      return { class: "project", detail: `${PROJECT_ACTS[action] ?? `Projekt ${action}`}: ${subject}` };
    }
    case "ticket_control": {
      const action = String(args.action ?? "?");
      if (action === "accept") return { class: "merge", detail: `Ticket abnehmen: ${String(args.ticket ?? "?")}` };
      return { class: "work", detail: `Ticket ${action}: ${String(args.ticket ?? "?")}` };
    }
    case "team_settings":
      // Reading them changes nothing.
      if (args.action !== "set") return { class: "read", detail: tool };
      // With the values: the card and the log say what changes, not only which field.
      return { class: "rules", detail: `Mitarbeiter einstellen: ${String(args.agent ?? "?")} (${args.default === true ? "alles auf Vorgabe" : ["model", "effort", "maxSteps", "dailyBudgetUsd"].filter((key) => args[key] !== undefined).map((key) => `${key}=${String(args[key]).slice(0, 80)}`).join(", ")})` };
    default:
      return { class: "read", detail: tool };
  }
}
