import { REPO_ROOT, run } from "../lib/exec.ts";
import { accessHint, secretValues } from "../lib/infisical.ts";
import type { Stage } from "../lib/stages.ts";

/**
 * Tickets in Git for people (ADR 0062, N4; plan 5.3): `pnpm ugur ticket UGR-42` remembers the ticket of this
 * checkout, the prepare-commit-msg hook (tooling/git-hooks) adds it to commits, and `pnpm ugur github autolinks`
 * makes every key on GitHub a link into the office. Agents need none of this: the platform writes their keys itself.
 */
const HOOKS_PATH = "tooling/git-hooks";
const KEY = /^[A-Za-z][A-Za-z0-9]{1,5}-[1-9]\d{0,6}$/;
const OFFICE: Record<Stage, string> = { dev: "https://office-dev.uguroezdamar.com", prod: "https://office.uguroezdamar.com" };

const git = (args: string[]) => run("git", args, { cwd: REPO_ROOT, capture: true });

/** GET on the agent API of a stage with the portal's service token; null with a message when that is not possible. */
async function agentApi<T>(stage: Stage, path: string): Promise<{ status: number; body: T } | null> {
  const secrets = secretValues(stage, ["API_URL", "API_SERVICE_TOKEN"]);
  if (!secrets?.API_URL || !secrets.API_SERVICE_TOKEN) {
    console.error(secrets ? `API_URL oder API_SERVICE_TOKEN fehlt in Infisical (${stage}).` : accessHint());
    return null;
  }
  const response = await fetch(`${secrets.API_URL.replace(/\/+$/, "")}${path}`, {
    headers: { authorization: `Bearer ${secrets.API_SERVICE_TOKEN}`, "x-portal-actor": "cli" },
  });
  return { status: response.status, body: (await response.json().catch(() => ({}))) as T };
}

export function hooksEnabled(): boolean {
  return git(["config", "--get", "core.hooksPath"]).stdout.trim() === HOOKS_PATH;
}

/** `pnpm ugur hooks on|off`: the hook of this repository, through core.hooksPath. Another hooks path stays unless --replace. */
export function hooks(action: string | undefined, replace: boolean): number {
  const current = git(["config", "--get", "core.hooksPath"]).stdout.trim();
  if (action === "off") {
    if (current === HOOKS_PATH) git(["config", "--unset", "core.hooksPath"]);
    console.log("Git-Hooks dieses Repositories sind aus.");
    return 0;
  }
  if (action !== "on") {
    console.log(current === HOOKS_PATH ? `An: core.hooksPath=${HOOKS_PATH}` : current ? `Aus: core.hooksPath zeigt auf ${current}` : "Aus.");
    return 0;
  }
  if (current && current !== HOOKS_PATH && !replace) {
    console.error(`core.hooksPath zeigt schon auf ${current}. Mit --replace auf ${HOOKS_PATH} umstellen.`);
    return 1;
  }
  const result = git(["config", "core.hooksPath", HOOKS_PATH]);
  console.log(result.code === 0 ? `An: Commits ohne Ticketschlüssel bekommen „Refs: …“ (${HOOKS_PATH}/prepare-commit-msg).` : "core.hooksPath ließ sich nicht setzen.");
  return result.code;
}

/** `pnpm ugur ticket [UGR-42 | clear]`: shows or sets the ticket this checkout works on. */
export async function ticket(value: string | undefined, stage: Stage): Promise<number> {
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim();
  if (!value) {
    const current = git(["config", "--get", "ugur.ticket"]).stdout.trim();
    console.log(current ? `Ticket dieses Checkouts: ${current}` : `Kein Ticket gesetzt; der Hook nimmt den Schlüssel aus dem Branch (${branch}), falls er einen hat.`);
    if (!hooksEnabled()) console.log("Der Hook ist aus: pnpm ugur hooks on");
    return 0;
  }
  if (value === "clear" || value === "--clear") {
    git(["config", "--unset", "ugur.ticket"]);
    console.log("Ticket vergessen.");
    return 0;
  }
  if (!KEY.test(value)) {
    console.error("Schlüssel wie UGR-42 erwartet.");
    return 1;
  }
  const key = value.toUpperCase();
  const found = await agentApi<{ key?: string; title?: string; status?: string; error?: string }>(stage, `/api/tasks/by-key/${key}`).catch((error: unknown) => {
    console.error(`Agenten-API nicht erreichbar: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  if (found?.status === 404) {
    console.error(`${key} gibt es nicht (${stage}).`);
    return 1;
  }
  if (found && found.status === 200) console.log(`${found.body.key ?? key}  ${found.body.title ?? ""}  [${found.body.status ?? "?"}]\n${OFFICE[stage]}/t/${key}`);
  else console.log(`${key} gemerkt, ohne Prüfung gegen die Agenten-API.`);
  git(["config", "ugur.ticket", key]);
  console.log(`Commits in diesem Checkout bekommen „Refs: ${key}“.${hooksEnabled() ? "" : " Dazu den Hook einschalten: pnpm ugur hooks on"}`);
  return 0;
}

interface Autolink {
  id: number;
  key_prefix: string;
  url_template: string;
}

/**
 * `pnpm ugur github autolinks [--apply]`: on every repository of a project with a key, `UGR-<num>` becomes a link to
 * the ticket in the office of the stage (NV4). Uses the owner's GitHub sign-in (gh); a dry run until --apply.
 */
export async function githubAutolinks(stage: Stage, apply: boolean): Promise<number> {
  if (run("gh", ["auth", "status"], { capture: true }).code !== 0) {
    console.error("GitHub CLI ist nicht angemeldet: gh auth login");
    return 1;
  }
  const projects = await agentApi<{ id: string; key: string | null; repo: string | null }[]>(stage, "/api/projects");
  if (!projects || projects.status !== 200 || !Array.isArray(projects.body)) {
    if (projects) console.error(`Projekte nicht gelesen (HTTP ${projects.status}).`);
    return 1;
  }
  let failed = 0;
  for (const project of projects.body) {
    if (!project.key || !project.repo) continue;
    const prefix = `${project.key}-`;
    const template = `${OFFICE[stage]}/t/${project.key}-<num>`;
    const listed = run("gh", ["api", `repos/${project.repo}/autolinks`], { capture: true });
    if (listed.code !== 0) {
      console.error(`✗ ${project.repo}: Autolinks nicht lesbar (Adminrechte nötig).`);
      failed += 1;
      continue;
    }
    const existing = (JSON.parse(listed.stdout || "[]") as Autolink[]).find((link) => link.key_prefix.toUpperCase() === prefix);
    if (existing?.url_template === template) {
      console.log(`✓ ${project.repo}: ${prefix}<num> → ${template}`);
      continue;
    }
    console.log(`${apply ? "→" : "(Probelauf)"} ${project.repo}: ${prefix}<num> → ${template}${existing ? ` (ersetzt ${existing.url_template})` : ""}`);
    if (!apply) continue;
    if (existing && run("gh", ["api", "-X", "DELETE", `repos/${project.repo}/autolinks/${existing.id}`], { capture: true }).code !== 0) {
      failed += 1;
      continue;
    }
    const created = run("gh", ["api", "-X", "POST", `repos/${project.repo}/autolinks`, "-f", `key_prefix=${prefix}`, "-f", `url_template=${template}`, "-F", "is_alphanumeric=false"], { capture: true });
    if (created.code !== 0) {
      console.error(`✗ ${project.repo}: ${created.stderr.trim().split("\n")[0] ?? "Anlegen gescheitert"}`);
      failed += 1;
    }
  }
  if (!apply) console.log("\nNichts geändert. Mit --apply anlegen.");
  return failed ? 1 : 0;
}
