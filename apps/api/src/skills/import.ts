import type { Env } from "../env.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import type { SkillRef } from "./resolve.ts";

/**
 * Reads one skill from a public GitHub repository at one commit (ADR 0068, O7a): which commit the branch points to, the
 * tree SHA of the skill's directory and its files. Only what may stay is fetched: `scripts/` (E3), hidden files and
 * binaries are listed as removed and never downloaded. Files come from raw.githubusercontent.com at the commit, so a
 * later push cannot change what was read. 3 API calls plus one per file, a few at a time; Workers Paid allows far more
 * subrequests than that (ADR 0053), the Node host has no such limit.
 */

/** Text files of a skill after removal, at most this many (ADR 0068, raised on 04.12.2026 from 40 for Workers Paid). */
export const MAX_FILES = 200;
/** One file, and the whole skill. */
export const MAX_FILE_BYTES = 128 * 1024;
export const MAX_SKILL_BYTES = 2 * 1024 * 1024;
/** Files fetched at the same time from raw.githubusercontent.com. */
const PARALLEL = 8;
/** The reason given for every file under scripts/ (E3); checks.ts looks for references to them. */
export const SCRIPTS_REMOVED = "Skripte werden nicht übernommen";

const TEXT = /\.(md|mdx|markdown|txt|json|jsonc|ya?ml|toml|csv|tsv|xml|html?|css|scss|svg|js|mjs|cjs|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|sh|bash|zsh|ps1|sql|graphql|ini|cfg|conf|env\.example)$/i;
const TEXT_NAMES = /^(LICENSE|LICENCE|NOTICE|README|COPYING|AUTHORS)(\.[a-z]+)?$/i;

export class SkillImportError extends Error {
  constructor(
    message: string,
    readonly status = 422,
  ) {
    super(message);
  }
}

export interface SkillFile {
  /** Relative to the skill's directory, with forward slashes. */
  path: string;
  content: string;
}

export interface RemovedFile {
  path: string;
  reason: string;
}

export interface SkillChoice {
  name: string;
  path: string;
}

export interface ImportedSkill {
  owner: string;
  repo: string;
  /** The branch it was read from (default branch unless the URL named one). */
  ref: string;
  path: string;
  commit: string;
  treeSha: string;
  license: string | null;
  files: SkillFile[];
  removed: RemovedFile[];
}

export type ImportResult = { kind: "skill"; skill: ImportedSkill } | { kind: "choose"; owner: string; repo: string; ref: string; commit: string; choices: SkillChoice[] };

interface TreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
}

/** The owner's read token raises GitHub's limit from 60 to 5,000 calls an hour; public repositories need none. */
function headers(env: Env, tenantId: string): Record<string, string> {
  const token = tenantId === OWNER_TENANT ? env.AGENT_GITHUB_TOKEN : undefined;
  return {
    accept: "application/vnd.github+json",
    "user-agent": "uguroezdamar-api",
    "x-github-api-version": "2022-11-28",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
}

async function github<T>(env: Env, tenantId: string, path: string, missing: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, { headers: headers(env, tenantId) });
  if (response.status === 404) throw new SkillImportError(missing, 404);
  if (response.status === 403 || response.status === 429) throw new SkillImportError("GitHub lässt gerade keine weiteren Abfragen zu. Bitte später noch einmal.", 503);
  if (!response.ok) throw new SkillImportError(`GitHub antwortet mit ${response.status}.`, 502);
  return (await response.json()) as T;
}

/** Code-point order: the same on every host, so the bundle and its hash are too. */
export const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const encodePath = (path: string) => path.split("/").map(encodeURIComponent).join("/");
const dirOf = (skillFile: string) => (skillFile === "SKILL.md" ? "" : skillFile.slice(0, -"/SKILL.md".length));
const baseName = (dir: string) => dir.split("/").at(-1) ?? "";
const within = (dir: string, path: string) => (dir ? path.startsWith(`${dir}/`) : true);

/** Which skill directory the input means; a list when it leaves the choice open. */
function choose(ref: SkillRef, dirs: string[]): string | SkillChoice[] {
  if (!dirs.length) throw new SkillImportError("In diesem Repository liegt keine SKILL.md.", 404);
  let pool = dirs;
  if (ref.path !== null) {
    if (dirs.includes(ref.path)) return ref.path;
    pool = dirs.filter((dir) => within(ref.path ?? "", dir));
    if (!pool.length) throw new SkillImportError(`Unter „${ref.path}“ liegt keine SKILL.md.`, 404);
  }
  if (ref.skill) {
    const wanted = ref.skill.toLowerCase();
    const named = pool.filter((dir) => baseName(dir).toLowerCase() === wanted);
    // The same skill under .claude/skills and skills/ is common; the shortest path is the source, the rest are copies.
    if (named.length) return [...named].sort((a, b) => a.length - b.length || byPath(a, b))[0] ?? "";
    const names = pool.map((dir) => baseName(dir) || dir).slice(0, 12).join(", ");
    throw new SkillImportError(`Einen Skill „${ref.skill}“ gibt es dort nicht. Vorhanden: ${names || "keiner"}.`, 404);
  }
  if (pool.length === 1) return pool[0] ?? "";
  return pool.slice(0, 50).map((dir) => ({ name: baseName(dir) || ref.repo, path: dir }));
}

/** Why a file of the skill's directory is not taken over; null when it is fetched. */
function removal(relative: string, size: number): string | null {
  const segments = relative.split("/");
  if (segments[0] === "scripts") return SCRIPTS_REMOVED;
  if (segments.some((segment) => segment.startsWith("."))) return "Versteckte Datei";
  const name = segments.at(-1) ?? "";
  if (!TEXT.test(name) && !TEXT_NAMES.test(name)) return "Keine Textdatei";
  if (size > MAX_FILE_BYTES) return `Größer als ${MAX_FILE_BYTES / 1024} KB`;
  return null;
}

/**
 * Reads a skill. Without `commit` the branch's head is taken (preview); with it, exactly that commit (install), so
 * what Ugur saw is what gets installed.
 */
export async function importSkill(env: Env, tenantId: string, ref: SkillRef, commit?: string): Promise<ImportResult> {
  const place = `/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}`;
  const repo = await github<{ private: boolean; default_branch: string; license?: { spdx_id?: string | null } | null }>(env, tenantId, place, `Das Repository ${ref.owner}/${ref.repo} gibt es nicht oder es ist nicht öffentlich.`);
  if (repo.private) throw new SkillImportError("Skills kommen nur aus öffentlichen Repositories.", 403);
  const branch = ref.ref ?? repo.default_branch;
  const head = await github<{ sha: string; commit: { tree: { sha: string } } }>(env, tenantId, `${place}/commits/${encodeURIComponent(commit ?? branch)}`, `Den Stand „${commit ?? branch}“ gibt es dort nicht.`);
  const tree = await github<{ sha: string; tree: TreeEntry[]; truncated?: boolean }>(env, tenantId, `${place}/git/trees/${head.commit.tree.sha}?recursive=1`, "Der Dateibaum ist nicht lesbar.");
  const entries = tree.tree ?? [];

  const dirs = entries.filter((entry) => entry.type === "blob" && (entry.path === "SKILL.md" || entry.path.endsWith("/SKILL.md"))).map((entry) => dirOf(entry.path));
  if (tree.truncated && !dirs.length) throw new SkillImportError("Das Repository ist zu groß, um es ganz zu lesen. Bitte die Adresse des Skill-Ordners einfügen.", 422);
  const chosen = choose(ref, dirs);
  if (typeof chosen !== "string") return { kind: "choose", owner: ref.owner, repo: ref.repo, ref: branch, commit: head.sha, choices: chosen };

  const treeSha = chosen ? entries.find((entry) => entry.type === "tree" && entry.path === chosen)?.sha : tree.sha;
  if (!treeSha) throw new SkillImportError("Der Ordner des Skills ist nicht lesbar.", 502);
  // Other skills below this one are theirs, not part of it.
  const nested = dirs.filter((dir) => dir !== chosen && within(chosen, dir));
  const files = entries.filter((entry) => entry.type === "blob" && within(chosen, entry.path) && !nested.some((dir) => within(dir, entry.path)));

  const removed: RemovedFile[] = [];
  const wanted: TreeEntry[] = [];
  for (const entry of files) {
    const relative = chosen ? entry.path.slice(chosen.length + 1) : entry.path;
    const reason = removal(relative, entry.size ?? 0);
    if (reason) removed.push({ path: relative, reason });
    else wanted.push(entry);
  }
  if (wanted.length > MAX_FILES) throw new SkillImportError(`Der Skill hat ${wanted.length} Textdateien; übernommen werden höchstens ${MAX_FILES}.`, 422);
  const total = wanted.reduce((sum, entry) => sum + (entry.size ?? 0), 0);
  if (total > MAX_SKILL_BYTES) throw new SkillImportError(`Der Skill ist ${Math.ceil(total / 1024)} KB groß; erlaubt sind ${MAX_SKILL_BYTES / 1024} KB.`, 422);

  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false });
  const read: SkillFile[] = [];
  const fetchOne = async (entry: TreeEntry) => {
    const relative = chosen ? entry.path.slice(chosen.length + 1) : entry.path;
    const response = await fetch(`https://raw.githubusercontent.com/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/${head.sha}/${encodePath(entry.path)}`, { headers: { "user-agent": "uguroezdamar-api" } });
    if (!response.ok) throw new SkillImportError(`${relative} ist nicht lesbar (${response.status}).`, 502);
    try {
      read.push({ path: relative, content: decoder.decode(await response.arrayBuffer()) });
    } catch {
      removed.push({ path: relative, reason: "Keine Textdatei" });
    }
  };
  // A few at a time: a skill with a hundred files would otherwise take a hundred round trips, twice (preview, install).
  for (let start = 0; start < wanted.length; start += PARALLEL) await Promise.all(wanted.slice(start, start + PARALLEL).map(fetchOne));
  if (!read.some((file) => file.path === "SKILL.md")) throw new SkillImportError("Die SKILL.md des Skills ist nicht lesbar.", 422);
  read.sort((a, b) => byPath(a.path, b.path));
  removed.sort((a, b) => byPath(a.path, b.path));
  return {
    kind: "skill",
    skill: { owner: ref.owner, repo: ref.repo, ref: branch, path: chosen, commit: head.sha, treeSha, license: repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? repo.license.spdx_id : null, files: read, removed },
  };
}
