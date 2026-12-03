/**
 * Project keys and ticket keys (ADR 0062, N1). A project has a short key (UGR), a ticket a number within its project,
 * and together they read UGR-42: in the office, in issue titles, and later in branches, commits and pull requests.
 *
 * The key is derived from the project's name without a model and may be changed by the owner. An old key stays an
 * alias of its project, so a reference written before the change still finds its ticket; an alias is never given to
 * another project.
 */
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { PROVIDERS_WRITE } from "../models/routes.ts";

export const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;

/** Words that turn up in commit messages with a number behind them; as a key every UTF-8 would become a reference. */
export const BLOCKED_KEYS: ReadonlySet<string> = new Set([
  "ADR", "AES", "API", "CI", "CD", "CVE", "CWE", "DE", "EN", "GPT", "HTTP", "HTTPS", "ID", "ISO", "MD", "PR", "RFC",
  "SHA", "SSL", "TLS", "UTF", "UUID", "WCAG", "X",
]);

const TICKET_KEY = /^([A-Za-z][A-Za-z0-9]{1,5})-(\d{1,7})$/;
const TLD = /\.(?:com|io|de|app|dev|net|org|ai|co|eu)$/i;
const VOWELS = new Set(["A", "E", "I", "O", "U"]);

/** Why a key cannot be used, or null. Expects the normalised (upper-case) form. */
export function keyProblem(key: string): string | null {
  if (!KEY_PATTERN.test(key)) return "Das Kürzel hat 2 bis 6 Zeichen, beginnt mit einem Buchstaben und enthält nur A–Z und 0–9.";
  if (BLOCKED_KEYS.has(key)) return `„${key}“ steht oft in Texten mit einer Zahl dahinter (wie ${key}-8) und ist deshalb gesperrt.`;
  return null;
}

/** The display key of a ticket, or null when its project has no key yet or the ticket no number. */
export function taskKey(projectKey: string | null | undefined, number: number | null | undefined): string | null {
  return projectKey && typeof number === "number" && number > 0 ? `${projectKey}-${number}` : null;
}

/** "ugr-42" → { key: "UGR", number: 42 }; anything else → null. */
export function parseTaskKey(value: string): { key: string; number: number } | null {
  const match = TICKET_KEY.exec(value.trim());
  if (!match) return null;
  const number = Number(match[2]);
  return number > 0 ? { key: (match[1] ?? "").toUpperCase(), number } : null;
}

const ISSUE_TITLE_KEY = /^[A-Z][A-Z0-9]{1,5}-\d{1,7}:\s*/;

/** The title of a ticket's GitHub issue: "UGR-42: Titel", so GitHub's search finds a ticket by its key. */
export function issueTitle(key: string | null, title: string): string {
  return (key ? `${key}: ${title}` : title).slice(0, 256);
}

/** The ticket title in an issue title: without the key in front, so mirroring an issue back never doubles it. */
export function titleFromIssue(title: string): string {
  return title.replace(ISSUE_TITLE_KEY, "");
}

function words(name: string): string[] {
  const ascii = name
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/^.*\//, "")
    .replace(TLD, "");
  return ascii
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toUpperCase());
}

/** A first key from the name: the initials of several words (ViralSync → VS), else first letter and consonants (uguroezdamar → UGR). */
function baseKey(name: string): string {
  const parts = words(name).filter((word) => /[A-Z]/.test(word));
  let key: string;
  if (parts.length > 1) {
    key = parts.slice(0, 4).map((word) => word.replace(/^[0-9]+/, "")[0] ?? "").join("");
  } else {
    const word = (parts[0] ?? "").replace(/^[0-9]+/, "");
    key = word[0] ?? "";
    for (const char of word.slice(1)) {
      if (key.length >= 3) break;
      if (/[A-Z]/.test(char) && !VOWELS.has(char)) key += char;
    }
    for (const char of word.slice(1)) {
      if (key.length >= 2) break;
      key += char;
    }
  }
  key = key.replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]/.test(key)) key = `P${key}`;
  return key.padEnd(2, "P").slice(0, 6);
}

/** A free key for a project of this name; `taken` holds every key and alias of the tenant. */
export function suggestKey(name: string, taken: ReadonlySet<string>): string {
  const base = baseKey(name);
  const free = (key: string) => !taken.has(key) && keyProblem(key) === null;
  if (free(base)) return base;
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const digits = String(suffix);
    const key = `${base.slice(0, 6 - digits.length)}${digits}`;
    if (free(key)) return key;
  }
  throw new Error("Kein freies Projektkürzel gefunden.");
}

async function takenKeys(env: Env, tenantId: string): Promise<Set<string>> {
  const [keys, aliases] = await Promise.all([
    env.DB.prepare("SELECT key FROM projects WHERE tenant_id = ? AND key IS NOT NULL").bind(tenantId).all<{ key: string }>(),
    env.DB.prepare("SELECT key FROM project_key_aliases WHERE tenant_id = ?").bind(tenantId).all<{ key: string }>(),
  ]);
  return new Set([...keys.results, ...aliases.results].map((row) => row.key));
}

/** Gives every project of the tenant without a key one from its name. Idempotent; called before projects are listed. */
export async function ensureProjectKeys(env: Env, tenantId: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT id, name, repo FROM projects WHERE tenant_id = ? AND key IS NULL ORDER BY created_at, id")
    .bind(tenantId)
    .all<{ id: string; name: string | null; repo: string | null }>();
  if (!results.length) return;
  const taken = await takenKeys(env, tenantId);
  for (const project of results) {
    const key = suggestKey(project.name || project.repo || project.id, taken);
    try {
      await env.DB.prepare("UPDATE projects SET key = ? WHERE tenant_id = ? AND id = ? AND key IS NULL").bind(key, tenantId, project.id).run();
      taken.add(key);
    } catch (error) {
      // Another request gave this key to another project a moment ago (unique index); the next call tries again.
      console.warn("[keys] Kürzel nicht gesetzt", project.id, error instanceof Error ? error.message : String(error));
    }
  }
}

export type KeyChange = { ok: true; key: string; previous: string | null } | { error: string; status: number };

/** Sets a project's key; the old one stays an alias of this project. */
export async function setProjectKey(env: Env, tenantId: string, projectId: string, value: unknown): Promise<KeyChange> {
  const key = typeof value === "string" ? value.trim().toUpperCase() : "";
  const problem = keyProblem(key);
  if (problem) return { error: problem, status: 400 };
  const project = await env.DB.prepare("SELECT key FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ key: string | null }>();
  if (!project) return { error: "Projekt nicht gefunden", status: 404 };
  if (project.key === key) return { ok: true, key, previous: key };
  const [other, alias] = await Promise.all([
    env.DB.prepare("SELECT id FROM projects WHERE tenant_id = ? AND key = ? AND id <> ?").bind(tenantId, key, projectId).first<{ id: string }>(),
    env.DB.prepare("SELECT project_id FROM project_key_aliases WHERE tenant_id = ? AND key = ?").bind(tenantId, key).first<{ project_id: string }>(),
  ]);
  if (other) return { error: `Das Kürzel ${key} hat schon das Projekt „${other.id}“.`, status: 409 };
  if (alias && alias.project_id !== projectId) return { error: `${key} war früher das Kürzel des Projekts „${alias.project_id}“ und bleibt dort, damit alte Verweise stimmen.`, status: 409 };
  await env.DB.batch([
    // Taking back an own former key: it is the key again, no longer an alias.
    ...(alias ? [env.DB.prepare("DELETE FROM project_key_aliases WHERE tenant_id = ? AND key = ?").bind(tenantId, key)] : []),
    ...(project.key ? [env.DB.prepare("INSERT OR IGNORE INTO project_key_aliases (tenant_id, key, project_id) VALUES (?, ?, ?)").bind(tenantId, project.key, projectId)] : []),
    env.DB.prepare("UPDATE projects SET key = ? WHERE tenant_id = ? AND id = ?").bind(key, tenantId, projectId),
  ]);
  return { ok: true, key, previous: project.key };
}

/** The id of the ticket a key names, also through an old key of its project; null when there is none. */
export async function findTaskIdByKey(env: Env, tenantId: string, value: string): Promise<string | null> {
  const parsed = parseTaskKey(value);
  if (!parsed) return null;
  const project = await env.DB.prepare(
    `SELECT id FROM projects WHERE tenant_id = ? AND key = ?
     UNION SELECT project_id AS id FROM project_key_aliases WHERE tenant_id = ? AND key = ?`,
  )
    .bind(tenantId, parsed.key, tenantId, parsed.key)
    .first<{ id: string }>();
  if (!project) return null;
  const task = await env.DB.prepare("SELECT id FROM tasks WHERE tenant_id = ? AND project_id = ? AND number = ?")
    .bind(tenantId, project.id, parsed.number)
    .first<{ id: string }>();
  return task?.id ?? null;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/** PUT /api/projects/:id/key: only the owner names projects. */
export async function handleKeys(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const match = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/key$/);
  if (!match || request.method !== "PUT") return null;
  if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner darf das Kürzel eines Projekts ändern." }, 403);
  let body: { key?: unknown } = {};
  try {
    body = (await request.json()) as { key?: unknown };
  } catch {
    return json({ error: "Ungültiger JSON-Body." }, 400);
  }
  const projectId = match[1] ?? "";
  const change = await setProjectKey(env, caller.tenantId, projectId, body.key);
  if ("error" in change) return json({ error: change.error }, change.status);
  if (change.previous !== change.key) {
    await emit(env, { tenantId: caller.tenantId, projectId, type: "project_key_changed", data: { key: change.key, previous: change.previous, by: caller.actor } });
  }
  return json({ key: change.key, previous: change.previous });
}
