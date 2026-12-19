/**
 * What an agent does with a tool, in a few words of German: "liest CHANGELOG.md" instead of
 * "repo_read_file · CHANGELOG.md". The tools of the platform (apps/api) and those of a coder on a node (Read, Edit, Bash …)
 * both have a phrase; any other tool is named by its name.
 */

type Args = Record<string, unknown> | null;

function record(args: unknown): Args {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      return null;
    }
  }
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

/** One line of at most `length` characters. */
function short(value: unknown, length: number): string {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}

function text(args: Args, ...keys: string[]): string {
  for (const key of keys) {
    const value = args?.[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

/** The file of a path, with its folder when the name alone says little (index.ts, page.tsx). */
export function fileOf(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const name = parts.at(-1) ?? "";
  const folder = parts.at(-2);
  return short(folder && /^(index|page|layout|route|README)\./i.test(name) ? `${folder}/${name}` : name, 40);
}

function host(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return short(url, 32);
  }
}

const quoted = (value: string) => (value ? ` „${short(value, 32)}“` : "");
const onFile = (verb: string) => (args: Args) => {
  const path = text(args, "file_path", "path", "file", "notebook_path");
  return path ? `${verb} ${fileOf(path)}` : verb;
};
const plainly = (phrase: string) => () => phrase;
const withTitle = (verb: string) => (args: Args) => {
  const title = text(args, "title", "name");
  return title ? `${verb}: ${short(title, 40)}` : verb;
};

const PHRASES: Record<string, (args: Args) => string> = {
  // On a node: the coder's own tools.
  Read: onFile("liest"),
  Edit: onFile("ändert"),
  MultiEdit: onFile("ändert"),
  Write: onFile("schreibt"),
  NotebookEdit: onFile("ändert"),
  Glob: (args) => `sucht Dateien${quoted(text(args, "pattern"))}`,
  Grep: (args) => `sucht${quoted(text(args, "pattern")) || " im Code"}`,
  LS: plainly("sieht sich Dateien an"),
  Bash: (args) => `führt aus: ${short(text(args, "description", "command"), 40) || "Befehl"}`,
  WebFetch: (args) => `liest ${host(text(args, "url")) || "eine Webseite"}`,
  WebSearch: (args) => `sucht im Web${quoted(text(args, "query"))}`,
  TodoWrite: plainly("plant die nächsten Schritte"),
  Task: withTitle("gibt eine Teilaufgabe ab"),
  Agent: withTitle("gibt eine Teilaufgabe ab"),
  // The platform's tools.
  repo_read_file: onFile("liest"),
  repo_list_files: (args) => (text(args, "path") ? `sieht sich ${fileOf(text(args, "path"))}/ an` : "sieht sich Dateien an"),
  repo_search_code: (args) => `sucht${quoted(text(args, "query", "pattern")) || " im Code"}`,
  repo_commit_files: (args) => {
    const files = Array.isArray(args?.files) ? args.files.length : 0;
    return files ? `committet ${files} ${files === 1 ? "Datei" : "Dateien"}` : "committet";
  },
  repo_open_pull_request: withTitle("öffnet Pull Request"),
  repo_read_pull_request: plainly("liest einen Pull Request"),
  repo_list_pull_requests: plainly("sieht Pull Requests durch"),
  repo_check_status: plainly("prüft den Stand im Repository"),
  repo_create: withTitle("legt ein Repository an"),
  github_repositories_list: plainly("sieht Repositories durch"),
  sandbox_run: (args) => `führt aus: ${short(text(args, "command", "script"), 40) || "Befehl"}`,
  code_verify: plainly("prüft den Code"),
  preview_deploy: plainly("baut eine Vorschau"),
  knowledge_search: (args) => `sucht im Wissen${quoted(text(args, "query"))}`,
  graph_neighbors: plainly("folgt Verknüpfungen"),
  task_create: withTitle("legt Ticket an"),
  task_refine: plainly("schärft ein Ticket"),
  tasks_list: plainly("sieht Tickets durch"),
  sprint_propose: plainly("schlägt einen Sprint vor"),
  plan_get: plainly("liest den Plan"),
  plan_submit: plainly("reicht den Plan ein"),
  plan_revise: plainly("überarbeitet den Plan"),
  initiative_start: withTitle("startet ein Vorhaben"),
  initiatives_status: plainly("prüft Vorhaben"),
  projects_list: plainly("sieht Projekte durch"),
  project_profile: plainly("liest das Projektprofil"),
  project_register: withTitle("legt ein Projekt an"),
  memory_save: plainly("merkt sich etwas"),
  memory_update: plainly("merkt sich etwas"),
  skill_get: (args) => (text(args, "name", "skill") ? `liest Skill ${short(text(args, "name", "skill"), 30)}` : "liest einen Skill"),
  questions_answer: plainly("beantwortet Fragen"),
  upload: plainly("lädt eine Datei hoch"),
};

/** The name of a tool nobody gave a phrase: "mcp__github__create_issue" as "create issue". */
function nameOf(tool: string): string {
  return short(tool.split("__").at(-1)?.replace(/[_-]+/g, " ") ?? tool, 32);
}

/** What the tool `tool` does with `args`, in a few words. */
export function actionLine(tool: unknown, args: unknown, hint = ""): string {
  const name = typeof tool === "string" ? tool : "";
  const phrase = PHRASES[name];
  if (phrase) return phrase(record(args));
  if (!name) return "nutzt ein Werkzeug";
  return hint ? `nutzt ${nameOf(name)} · ${hint}` : `nutzt ${nameOf(name)}`;
}
