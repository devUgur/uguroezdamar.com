import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { loadProjectPolicy } from "../policy/engine.ts";
import { ticketLevel } from "../policy/mandate.ts";
import { SubrequestBudget } from "../runtime/budget.ts";
import type { ToolContext } from "../tools/port.ts";
import { toolByName } from "../tools/registry.ts";
import { pullRequestBranch } from "./branch.ts";
import type { WorkflowRunRow } from "./steps.ts";

/**
 * Checkable first (Planungs-Pipeline PL3). code_verify runs the repository's script "check" from package.json; without
 * it nothing can be checked, and the developer was told to write one. On dev (07.12.2026) that was the work that never
 * got done: models wrote `echo "Check"`, checks that failed on their own configuration, or nothing, for up to 13 rounds.
 * Now the platform writes it from a template the moment a check misses it, on the ticket's branch, without a model:
 * the first ticket that merges brings it to the integration branch for every ticket after it.
 *
 * Templates only for what the machines can run (Node in a container): the repository's own scripts, HTML, Markdown.
 * A repository in Go or Python keeps the old way; its CI decides where it has one (tools/verify.ts).
 */

export interface CheckTemplate {
  files: { path: string; content: string }[];
  /** What was set up, in Ugur's and the developer's words. */
  summary: string;
}

/** The script npm writes into a new package.json: no test at all. */
const NPM_DEFAULT_TEST = /no test specified/i;
/** The repository's own scripts a check runs, in this order, when they exist. */
const OWN_SCRIPTS = ["lint", "typecheck", "type-check", "test"] as const;
const IGNORED = /(?:^|\/)(?:node_modules|vendor|dist|build|\.next|coverage)\//;
const CODE = /\.(?:[cm]?[jt]sx?|go|py|rs|java|kt|swift|rb|php|cs)$/i;

export const HTML_CHECK = 'npx --yes htmlhint@1 "**/*.html"';
export const MARKDOWN_CHECK = 'npx --yes markdownlint-cli2@0 "**/*.md" "#node_modules"';
export const MARKDOWN_CONFIG = ".markdownlint-cli2.jsonc";
/** Rules that judge style, not correctness: line length, inline HTML, a heading in the first line. */
const MARKDOWN_RULES = `{\n  // Von der Plattform angelegt (Prüfung einrichten): Regeln für Fehler, nicht für Stil.\n  "config": { "default": true, "MD013": false, "MD033": false, "MD041": false }\n}\n`;

type PackageJson = { scripts?: Record<string, unknown>; [key: string]: unknown };

function parse(text: string): PackageJson | null {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? (value as PackageJson) : null;
  } catch {
    return null;
  }
}

/** Indentation of the existing file, so the diff shows only the new line. */
const indentOf = (text: string) => /\n([ \t]+)"/.exec(text)?.[1] ?? "  ";

/**
 * The check a repository gets, from its root package.json and its file list; null when it has one already or no
 * template fits. Pure.
 */
export function checkTemplate(input: { packageJson: string | null; files: readonly string[]; name?: string }): CheckTemplate | null {
  const existing = input.packageJson === null ? null : parse(input.packageJson);
  if (input.packageJson !== null && !existing) return null;
  const scripts = (existing?.scripts && typeof existing.scripts === "object" ? existing.scripts : {}) as Record<string, unknown>;
  if (typeof scripts.check === "string" && scripts.check.trim()) return null;

  const files = input.files.filter((path) => !IGNORED.test(path));
  const write = (check: string, summary: string, extra: CheckTemplate["files"] = []): CheckTemplate => {
    const base: PackageJson = existing ?? { name: input.name ?? "projekt", private: true };
    const pkg = { ...base, scripts: { ...scripts, check } };
    const indent = input.packageJson ? indentOf(input.packageJson) : "  ";
    return { files: [{ path: "package.json", content: `${JSON.stringify(pkg, null, indent)}\n` }, ...extra], summary };
  };

  const own = OWN_SCRIPTS.filter((name) => typeof scripts[name] === "string" && !NPM_DEFAULT_TEST.test(String(scripts[name])));
  if (own.length) return write(own.map((name) => `npm run ${name}`).join(" && "), `das Skript „check“ aus den vorhandenen Skripten (${own.join(", ")})`);

  // Code in a language the machines cannot run: no guess. A Node project without scripts gets none either.
  if (files.some((path) => CODE.test(path))) return null;
  if (files.some((path) => /\.html?$/i.test(path))) return write(HTML_CHECK, "das Skript „check“ mit HTMLHint für alle HTML-Dateien");
  if (files.some((path) => /\.md$/i.test(path))) {
    const config = files.some((path) => /^\.markdownlint/i.test(path)) ? [] : [{ path: MARKDOWN_CONFIG, content: MARKDOWN_RULES }];
    return write(MARKDOWN_CHECK, `das Skript „check“ mit markdownlint für alle Markdown-Dateien${config.length ? ` und ${MARKDOWN_CONFIG}` : ""}`, config);
  }
  return null;
}

/**
 * After a check found no script: writes the template onto the ticket's branch and says so, or returns null when it
 * cannot (no branch yet, no template, autonomy "manual", where every commit is Ugur's, or GitHub refused).
 */
export async function setUpCheck(env: Env, run: WorkflowRunRow): Promise<string | null> {
  if (!run.project_id) return null;
  const [branch, project, policy] = await Promise.all([
    pullRequestBranch(env, run),
    env.DB.prepare("SELECT repo FROM projects WHERE tenant_id = ? AND id = ?").bind(run.tenant_id, run.project_id).first<{ repo: string | null }>(),
    loadProjectPolicy(env.DB, run.tenant_id, run.project_id),
  ]);
  if (!branch || !project?.repo || (await ticketLevel(env.DB, run.tenant_id, run.task_id, policy.level)) === "manual") return null;
  const context: ToolContext = {
    env, tenantId: run.tenant_id, agentId: "developer", threadId: run.task_id, projectId: run.project_id, taskId: run.task_id, repo: project.repo, budget: new SubrequestBudget(),
  };
  try {
    const listing = (await toolByName("repo_list_files")!.run({ ref: branch, recursive: true }, context)) as { files?: string[] };
    const files = listing.files ?? [];
    const packageJson = files.includes("package.json")
      ? ((await toolByName("repo_read_file")!.run({ path: "package.json", ref: branch }, context)) as { content?: string }).content ?? null
      : null;
    const template = checkTemplate({ packageJson, files, name: project.repo.split("/").pop() });
    if (!template) return null;
    await toolByName("repo_commit_files")!.run({ branch, message: "Prüfung einrichten: Skript check aus der Vorlage der Plattform", files: template.files }, context);
    await emit(env, { tenantId: run.tenant_id, taskId: run.task_id, projectId: run.project_id, type: "task_updated", data: { change: "check_set_up", branch, files: template.files.map((file) => file.path), summary: template.summary } });
    return `Die Plattform hat auf ${branch} ${template.summary} angelegt (Prüfung einrichten). Rufe code_verify erneut auf. Ist es rot, behebe die Befunde in diesem Ticket; das Prüfskript selbst änderst du nur, wenn es nicht ausführbar ist.`;
  } catch (error) {
    console.error("[verify-bootstrap] check not set up", error instanceof Error ? error.message : error);
    return null;
  }
}
