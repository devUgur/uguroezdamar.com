/**
 * What a tool call is in the owner's words. The live view and the transcript showed the tool's technical name and its
 * arguments as JSON; on a phone that is a line nobody reads. Here each tool gets a short German phrase, and of its
 * arguments the one that tells what it is about. A tool without an entry keeps its name, so new tools still show.
 */
const WORDS: Record<string, string> = {
  repo_read_file: "liest Datei",
  repo_list_files: "sieht Ordner durch",
  repo_search_code: "sucht im Code",
  repo_check_status: "prüft die Checks",
  repo_diff: "liest den Diff",
  ci_logs: "liest die CI-Logs",
  repo_commit_files: "schreibt Commit",
  repo_open_pull_request: "öffnet Pull Request",
  repo_read_pull_request: "liest Pull Request",
  repo_list_pull_requests: "listet Pull Requests",
  repo_create: "legt Repository an",
  github_repositories_list: "listet Repositories",
  code_verify: "prüft den Code",
  sandbox_run: "führt im Sandkasten aus",
  preview_deploy: "stellt Vorschau bereit",
  knowledge_search: "sucht im Wissen",
  graph_neighbors: "folgt Zusammenhängen",
  skill_read: "liest Skill",
  memory_save: "merkt sich etwas",
  memory_update: "aktualisiert Notizen",
  tasks_list: "sieht Tickets durch",
  task_create: "legt Ticket an",
  task_refine: "schärft Ticket",
  work_amend: "ergänzt den Auftrag",
  plan_submit: "legt Plan vor",
  plan_revise: "überarbeitet Plan",
  sprint_propose: "schlägt Sprint vor",
  initiative_start: "startet Vorhaben",
  projects_list: "listet Projekte",
  project_profile: "liest Projektprofil",
  project_register: "nimmt Projekt auf",
  situation: "verschafft sich Überblick",
  team_status: "fragt das Team ab",
  delegate: "gibt Arbeit weiter",
  ask_owner: "fragt dich",
  offer_choices: "bietet Auswahl an",
};

/** The arguments that say what a call is about, the most telling first. */
const TELLING = ["path", "query", "title", "question", "task", "key", "name", "repo", "number", "command", "to", "agent", "message"];
const DETAIL_CHARS = 120;

export interface ToolWords {
  label: string;
  /** The telling argument in plain text; empty when the call has none. */
  detail: string;
}

function tellingOf(args: string): string {
  if (!args) return "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(args);
  } catch {
    // Arguments cut off mid-way, or plain text: shown as they are, shortened.
    return args.slice(0, DETAIL_CHARS);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return typeof parsed === "string" ? parsed.slice(0, DETAIL_CHARS) : "";
  const record = parsed as Record<string, unknown>;
  for (const name of TELLING) {
    const value = record[name];
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, DETAIL_CHARS);
    if (typeof value === "number") return name === "number" ? `#${value}` : String(value);
  }
  // A list of files or questions: how many, and the first by its path or text.
  for (const value of Object.values(record)) {
    if (!Array.isArray(value) || !value.length) continue;
    const first = value[0] as unknown;
    const named = typeof first === "string" ? first : first && typeof first === "object" ? tellingOf(JSON.stringify(first)) : "";
    return value.length > 1 ? `${named} und ${value.length - 1} weitere`.trim() : named;
  }
  return "";
}

export function toolWords(tool: string, args = ""): ToolWords {
  const label = WORDS[tool];
  return label ? { label, detail: tellingOf(args) } : { label: tool, detail: args };
}
