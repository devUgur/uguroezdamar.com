import type { Env } from "../env.ts";
import { GithubAccessError } from "../github/app.ts";
import { githubToken } from "../github/credentials.ts";

/**
 * GitHub's REST API for the Git mirror (ADR 0062, N3): read only, one token per repository owner, and a budget of
 * requests per call so a webhook or a cron tick never runs into the Worker's subrequest limit.
 */
const API = "https://api.github.com";
/** One request may take this long; a webhook's run and a cron tick must end in any case. */
export const GITHUB_TIMEOUT_MS = 15_000;

export class TraceGithubError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

/** A commit as GET /repos/{r}/commits and /pulls/{n}/commits return it. */
export interface GithubCommit {
  sha: string;
  parents?: { sha: string }[];
  commit: {
    message: string;
    author?: { name?: string; email?: string; date?: string } | null;
    committer?: { name?: string; email?: string; date?: string } | null;
  };
  author?: { login?: string } | null;
  committer?: { login?: string } | null;
}

export interface GithubPull {
  number: number;
  title: string;
  body?: string | null;
  state: "open" | "closed";
  draft?: boolean;
  merged?: boolean;
  merged_at?: string | null;
  closed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  merge_commit_sha?: string | null;
  html_url?: string;
  user?: { login?: string } | null;
  merged_by?: { login?: string } | null;
  head?: { ref?: string; sha?: string };
  base?: { ref?: string };
}

export interface RepoReader {
  /** GET a path of the REST API; null on 404. Throws TraceGithubError on other failures or when the budget is spent. */
  get<T>(path: string): Promise<T | null>;
  /** Requests left of the budget. */
  left(): number;
}

/** A fetch that does not answer, a broken connection or an unreadable body: GitHub is out of reach, as with a 5xx. */
export function unreachable(error: unknown, path: string): TraceGithubError {
  const timeout = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  const reason = timeout ? `keine Antwort nach ${GITHUB_TIMEOUT_MS / 1000} s` : error instanceof Error ? error.message : String(error);
  return new TraceGithubError(`GitHub nicht erreichbar auf ${path.split("?")[0]}: ${reason}.`.slice(0, 300), 502);
}

/** A reader for one repository's owner, or a TraceGithubError when there is no access. */
export async function repoReader(env: Env, tenantId: string, repo: string, budget: number): Promise<RepoReader> {
  let left = budget;
  let token: string;
  try {
    token = await githubToken(env, tenantId, repo.split("/")[0] ?? "", () => {
      left -= 1;
    });
  } catch (error) {
    if (error instanceof GithubAccessError) throw new TraceGithubError(error.message, error.status);
    throw error;
  }
  return {
    left: () => left,
    async get<T>(path: string): Promise<T | null> {
      if (left <= 0) throw new TraceGithubError("Anfragebudget für GitHub erschöpft.", 429);
      left -= 1;
      let response: Response;
      try {
        response = await fetch(`${API}${path}`, {
          headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28" },
          signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
        });
      } catch (error) {
        throw unreachable(error, path);
      }
      if (response.status === 404) return null;
      if (!response.ok) {
        // A 403 is a limit when GitHub says so (no requests left, or a wait); otherwise the answer is final: the token
        // may not read this, or the plan of the repository's owner lacks the feature.
        const limited = response.status === 429 || (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")));
        throw new TraceGithubError(`GitHub antwortet ${response.status} auf ${path.split("?")[0]}.`, limited ? 429 : response.status === 403 ? 403 : 502);
      }
      try {
        return (await response.json()) as T;
      } catch (error) {
        throw unreachable(error, path);
      }
    },
  };
}

export const encodePath = (value: string) => value.split("/").map(encodeURIComponent).join("/");
