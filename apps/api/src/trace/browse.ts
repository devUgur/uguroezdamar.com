import type { Env } from "../env.ts";
import { projectRepositories, type ProjectRepository } from "../projects/repositories.ts";
import { type ChangedFile, trimFiles } from "./commit.ts";
import { encodePath, repoReader, TraceGithubError } from "./github.ts";

/**
 * The code of a project's repositories in the office, read live from GitHub (plan section 7, "Code"): the files of a
 * branch or commit, one file, the history of a branch or a file, and what lies between two states. Nothing of it is
 * stored in the database, and there is no clone (traceability-plan.md, "Kein eigener Git-Server"): GitHub's answers
 * are kept in the key-value store, for 30 days when they name a commit (it never changes), for a minute when they
 * name a branch (it moves).
 *
 * Every attached repository can be read, not only the primary one the mirror follows (ADR 0064, P2 is for the mirror).
 *
 * GET /api/projects/:id/git/repos                                   the project's repositories, primary first
 * GET /api/projects/:id/git/branches?repo=                          branches of a repository
 * GET /api/projects/:id/git/tree?repo=&ref=                         every file and folder of a branch, tag or commit
 * GET /api/projects/:id/git/blob?repo=&ref=&path=                   one file's text, or why it is not shown
 * GET /api/projects/:id/git/history?repo=&ref=&path=&page=          commits of a branch, or of one file, newest first
 * GET /api/projects/:id/git/compare?repo=&base=&head=               commits and changed files between two states
 */

const SHA = /^[0-9a-f]{40}$/;
/** Branch, tag or SHA: what Git allows in a ref name, without ".." and without control characters. */
const REF = /^(?!.*\.\.)[\w./@+-]{1,200}$/u;
const PATH = /^(?!.*(^|\/)\.\.(\/|$))[^\0]{1,1000}$/u;
const SHORT_SECONDS = 60;
const LONG_SECONDS = 30 * 24 * 3600;
/** A file above this is not shown in the office; GitHub shows it. */
export const BLOB_LIMIT = 1_000_000;
/** Entries of one tree; GitHub itself cuts a recursive tree at 100,000 entries or 7 MB. */
const TREE_LIMIT = 50_000;
const HISTORY_PAGE = 40;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/** How long an answer about `ref` holds: a commit never changes, a branch moves. */
const ttlOf = (...refs: string[]) => (refs.every((ref) => SHA.test(ref)) ? LONG_SECONDS : SHORT_SECONDS);

async function cached<T>(env: Env, key: string, seconds: number, read: () => Promise<T | null>): Promise<T | null> {
  const known = await env.CONFIG.get(key);
  if (known) {
    try {
      return JSON.parse(known) as T;
    } catch {
      // A broken entry is read again.
    }
  }
  const fresh = await read();
  // KV keeps an entry for at least 60 seconds.
  if (fresh !== null) await env.CONFIG.put(key, JSON.stringify(fresh), { expirationTtl: Math.max(60, seconds) });
  return fresh;
}

export interface TreeEntry {
  path: string;
  type: "blob" | "tree" | "commit";
  size: number | null;
}

export interface Tree {
  /** The commit the tree belongs to: links into it stay valid when the branch moves on. */
  sha: string;
  entries: TreeEntry[];
  truncated: boolean;
}

export interface Blob {
  path: string;
  sha: string;
  size: number;
  /** The text, or null with a reason: binary, too large, a link. */
  text: string | null;
  note: string | null;
  /** An image the browser can show itself, as a data URL; only below the limit. */
  image: string | null;
  url: string | null;
}

export interface HistoryCommit {
  sha: string;
  subject: string;
  body: string;
  author: string;
  login: string | null;
  at: number;
  parents: string[];
  url: string | null;
}

export interface Comparison {
  base: string;
  head: string;
  status: string;
  ahead: number;
  behind: number;
  commits: HistoryCommit[];
  files: ChangedFile[];
  /** GitHub names at most 250 commits and 300 files of a comparison. */
  truncated: boolean;
  url: string | null;
}

interface GithubCommit {
  sha: string;
  html_url?: string;
  parents?: { sha: string }[];
  author?: { login?: string } | null;
  commit: { message: string; author?: { name?: string; date?: string } | null; committer?: { date?: string } | null };
}

export function historyCommit(commit: GithubCommit): HistoryCommit {
  const message = commit.commit.message ?? "";
  const cut = message.indexOf("\n");
  const date = commit.commit.author?.date ?? commit.commit.committer?.date;
  return {
    sha: commit.sha,
    subject: (cut < 0 ? message : message.slice(0, cut)).trim(),
    body: cut < 0 ? "" : message.slice(cut + 1).trim(),
    author: commit.commit.author?.name ?? commit.author?.login ?? "",
    login: commit.author?.login ?? null,
    at: date ? Math.floor(Date.parse(date) / 1000) : 0,
    parents: (commit.parents ?? []).map((parent) => parent.sha),
    url: commit.html_url ?? null,
  };
}

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ico: "image/x-icon", avif: "image/avif" };

/** GitHub's base64 as text, or null when it is not text: a NUL byte or invalid UTF-8 in it. */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.subarray(0, 8_000).includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

function base64Bytes(content: string): Uint8Array {
  const raw = atob(content.replace(/\s/g, ""));
  const bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

interface GithubContent {
  type: string;
  path: string;
  sha: string;
  size: number;
  encoding?: string;
  content?: string;
  html_url?: string | null;
  target?: string;
}

/** One file as the office shows it. */
export function presentBlob(content: GithubContent): Blob {
  const base = { path: content.path, sha: content.sha, size: content.size, url: content.html_url ?? null, image: null };
  if (content.type === "symlink") return { ...base, text: null, note: `Verweis auf ${content.target ?? "?"}` };
  if (content.type === "submodule") return { ...base, text: null, note: "Submodul: ein eigenes Repository." };
  if (content.size > BLOB_LIMIT || content.encoding !== "base64" || content.content === undefined) {
    return { ...base, text: null, note: `Zu groß für das Office (${Math.round(content.size / 1024)} KB). GitHub zeigt die Datei.` };
  }
  const bytes = base64Bytes(content.content);
  const extension = content.path.split(".").at(-1)?.toLowerCase() ?? "";
  const imageType = IMAGE_TYPES[extension];
  if (imageType) return { ...base, text: null, note: null, image: `data:${imageType};base64,${content.content.replace(/\s/g, "")}` };
  const text = decodeText(bytes);
  return text === null ? { ...base, text: null, note: "Binärdatei: das Office zeigt sie nicht." } : { ...base, text, note: null };
}

/** The repository a request names, if it belongs to the project; without a name the primary one. */
function chosen(repositories: ProjectRepository[], name: string | null): ProjectRepository | null {
  if (!name) return repositories.find((repository) => repository.primary) ?? repositories[0] ?? null;
  return repositories.find((repository) => repository.repo.toLowerCase() === name.toLowerCase()) ?? null;
}

function failure(error: unknown): Response {
  if (error instanceof TraceGithubError) return json({ error: error.message }, error.status === 429 ? 429 : 502);
  throw error;
}

export type BrowseRoute = "repos" | "branches" | "tree" | "blob" | "history" | "compare";
export const BROWSE_ROUTES: readonly BrowseRoute[] = ["repos", "branches", "tree", "blob", "history", "compare"];

export async function handleBrowse(env: Env, tenantId: string, projectId: string, route: BrowseRoute, url: URL): Promise<Response> {
  const repositories = (await projectRepositories(env, tenantId, projectId)).get(projectId) ?? [];
  if (route === "repos") {
    return json({ repositories: repositories.map(({ repo, role, primary, visibility, defaultBranch }) => ({ repo, role, primary, visibility, defaultBranch })) });
  }
  const repository = chosen(repositories, url.searchParams.get("repo"));
  if (!repository) return json({ error: repositories.length ? "Das Repository gehört nicht zu diesem Projekt." : "Das Projekt hat kein Repository." }, repositories.length ? 404 : 409);
  const { repo } = repository;
  const ref = url.searchParams.get("ref") || repository.defaultBranch;
  if (!REF.test(ref)) return json({ error: "Ungültiger Branch oder Commit" }, 400);
  const at = `${tenantId}:${repo.toLowerCase()}`;
  try {
    switch (route) {
      case "branches": {
        const branches = await cached(env, `git-branches:v1:${at}`, SHORT_SECONDS, async () => {
          const reader = await repoReader(env, tenantId, repo, 3);
          const list = (await reader.get<{ name: string; commit: { sha: string }; protected?: boolean }[]>(`/repos/${encodePath(repo)}/branches?per_page=100`)) ?? [];
          return list.map((branch) => ({ name: branch.name, sha: branch.commit.sha, protected: Boolean(branch.protected) }));
        });
        return json({ repo, defaultBranch: repository.defaultBranch, branches: branches ?? [] });
      }
      case "tree": {
        const tree = await cached<Tree>(env, `git-tree:v1:${at}:${ref}`, ttlOf(ref), async () => {
          const reader = await repoReader(env, tenantId, repo, 3);
          // The commit first: the tree of a branch is named by the commit it was read at.
          const commit = SHA.test(ref) ? { sha: ref } : await reader.get<{ sha: string }>(`/repos/${encodePath(repo)}/commits/${encodeURIComponent(ref)}`);
          if (!commit) return null;
          const answer = await reader.get<{ tree: { path: string; type: string; size?: number }[]; truncated?: boolean }>(`/repos/${encodePath(repo)}/git/trees/${commit.sha}?recursive=1`);
          if (!answer) return null;
          const entries = answer.tree
            .filter((entry): entry is { path: string; type: TreeEntry["type"]; size?: number } => entry.type === "blob" || entry.type === "tree" || entry.type === "commit")
            .slice(0, TREE_LIMIT)
            .map((entry) => ({ path: entry.path, type: entry.type, size: entry.size ?? null }));
          return { sha: commit.sha, entries, truncated: Boolean(answer.truncated) || answer.tree.length > TREE_LIMIT };
        });
        return tree ? json({ repo, ref, ...tree }) : json({ error: `Branch oder Commit „${ref}“ gibt es in ${repo} nicht.` }, 404);
      }
      case "blob": {
        const path = url.searchParams.get("path") ?? "";
        if (!PATH.test(path)) return json({ error: "Ungültiger Pfad" }, 400);
        const blob = await cached<Blob>(env, `git-blob:v1:${at}:${ref}:${path}`, ttlOf(ref), async () => {
          const reader = await repoReader(env, tenantId, repo, 2);
          const content = await reader.get<GithubContent | GithubContent[]>(`/repos/${encodePath(repo)}/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`);
          if (!content || Array.isArray(content)) return null;
          return presentBlob(content);
        });
        return blob ? json({ repo, ref, ...blob }) : json({ error: `${path} gibt es in ${ref} nicht.` }, 404);
      }
      case "history": {
        const path = url.searchParams.get("path");
        if (path !== null && !PATH.test(path)) return json({ error: "Ungültiger Pfad" }, 400);
        const page = Math.min(50, Math.max(1, Number(url.searchParams.get("page")) || 1));
        const query = new URLSearchParams({ sha: ref, per_page: String(HISTORY_PAGE), page: String(page), ...(path ? { path } : {}) });
        const commits = await cached(env, `git-history:v1:${at}:${query}`, ttlOf(ref), async () => {
          const reader = await repoReader(env, tenantId, repo, 2);
          const list = await reader.get<GithubCommit[]>(`/repos/${encodePath(repo)}/commits?${query}`);
          return list ? list.map(historyCommit) : null;
        });
        if (!commits) return json({ error: `Branch oder Commit „${ref}“ gibt es in ${repo} nicht.` }, 404);
        return json({ repo, ref, path, page, commits, more: commits.length >= HISTORY_PAGE });
      }
      case "compare": {
        const base = url.searchParams.get("base") ?? "";
        const head = url.searchParams.get("head") ?? "";
        if (!REF.test(base) || !REF.test(head)) return json({ error: "Zwei Stände erwartet: base und head" }, 400);
        const comparison = await cached<Comparison>(env, `git-compare:v1:${at}:${base}...${head}`, ttlOf(base, head), async () => {
          const reader = await repoReader(env, tenantId, repo, 2);
          const answer = await reader.get<{
            status: string;
            ahead_by: number;
            behind_by: number;
            total_commits?: number;
            html_url?: string;
            commits?: GithubCommit[];
            files?: Parameters<typeof trimFiles>[0];
          }>(`/repos/${encodePath(repo)}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}?per_page=250`);
          if (!answer) return null;
          const commits = (answer.commits ?? []).map(historyCommit);
          const files = answer.files ?? [];
          return {
            base,
            head,
            status: answer.status,
            ahead: answer.ahead_by,
            behind: answer.behind_by,
            commits,
            files: trimFiles(files),
            truncated: (answer.total_commits ?? commits.length) > commits.length || files.length >= 300,
            url: answer.html_url ?? null,
          };
        });
        return comparison ? json({ repo, ...comparison }) : json({ error: `Einen der Stände gibt es in ${repo} nicht.` }, 404);
      }
      default:
        return json({ error: "Unbekannter Weg" }, 404);
    }
  } catch (error) {
    return failure(error);
  }
}
