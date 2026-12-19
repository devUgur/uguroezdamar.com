import type { Env } from "../env.ts";
import { githubToken } from "../github/credentials.ts";
import { isLockFile, latestRuns } from "../tools/github.ts";

/**
 * What the platform itself knows about the pull request a QA just passed (hardening after the report of 14.12.2026:
 * "Ein automatisches Bestehen ist nicht ausreichend belegt" was the most frequent reason a finished ticket waited).
 *
 * Until now the proof of a pass was read out of the reviewer's own tool results: it had to call
 * repo_read_pull_request and repo_check_status, on the right commit, and the stored preview of each had to be whole
 * JSON. A reviewer that looked at the diff with another tool, asked the checks of a branch, or whose result was
 * longer than the stored preview, lost a pass that was in fact backed. The facts are GitHub's, not the model's: the
 * platform reads head, changed files and check runs itself. What stays the reviewer's is the judgement, the
 * acceptance criteria, its own evidence, and that it read the diff at all (runtime/task-outcome.ts).
 *
 * Only for an open pull request of the platform's own branch (agent/…) that the project's mirror ties to the ticket.
 * It never fails its caller: without an answer from GitHub the old proof from the tool results decides.
 */
export interface PlatformEvidence {
  /** The pull request's head commit, in full. */
  head: string;
  /** The whole diff fits into what repo_read_pull_request can show: a reviewer that read it saw all of it. */
  diffFits: boolean;
  /** The latest run of every check on the head. */
  checks: { name: string; status: string; conclusion: string | null }[];
}

/** The bounds of repo_read_pull_request (tools/github.ts, boundedPatches): 20 files, 30,000 characters of patches. */
export const DIFF_FILES = 20;
export const DIFF_CHARS = 30_000;

/** Whether a reviewer that read the pull request with repo_read_pull_request saw every changed line. Lock files are not shown and do not count. */
export function diffFits(files: readonly { filename: string; patch?: string }[]): boolean {
  if (!files.length || files.length > DIFF_FILES) return false;
  let chars = 0;
  for (const file of files) {
    if (isLockFile(file.filename)) continue;
    // GitHub leaves the patch out for binary files and for diffs it finds too large.
    if (typeof file.patch !== "string") return false;
    chars += file.patch.length;
  }
  return chars <= DIFF_CHARS;
}

export async function platformEvidence(env: Env, tenantId: string, taskId: string): Promise<PlatformEvidence | null> {
  try {
    const pull = await env.DB.prepare(
      `SELECT p.number, pr.repo FROM work_links l
         JOIN pull_requests p ON p.tenant_id = l.tenant_id AND p.project_id = l.project_id AND p.number = CAST(l.ref AS INTEGER)
         JOIN projects pr ON pr.tenant_id = l.tenant_id AND pr.id = l.project_id
        WHERE l.tenant_id = ? AND l.task_id = ? AND l.kind = 'pull_request' AND l.state <> 'rejected' AND p.state = 'open' AND p.head_ref LIKE 'agent/%' AND pr.repo IS NOT NULL
        ORDER BY p.number DESC LIMIT 1`,
    ).bind(tenantId, taskId).first<{ number: number; repo: string }>();
    if (!pull) return null;
    const token = await githubToken(env, tenantId, pull.repo.split("/")[0] ?? "");
    const read = async <T>(path: string): Promise<T | null> => {
      const response = await fetch(`https://api.github.com/repos/${pull.repo}${path}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28" },
      });
      if (!response.ok) {
        console.error(`review evidence: GitHub ${response.status} für ${path.split("?")[0]}`);
        return null;
      }
      return (await response.json()) as T;
    };
    const [meta, files] = await Promise.all([
      read<{ state: string; head: { sha: string } }>(`/pulls/${pull.number}`),
      // One more than fits: 21 files say "too many" without reading a second page.
      read<{ filename: string; patch?: string }[]>(`/pulls/${pull.number}/files?per_page=${DIFF_FILES + 1}`),
    ]);
    if (!meta?.head?.sha || meta.state !== "open" || !Array.isArray(files)) return null;
    const runs = await read<{ check_runs: { id: number; name: string; status: string; conclusion: string | null }[] }>(`/commits/${meta.head.sha}/check-runs?per_page=100`);
    if (!runs || !Array.isArray(runs.check_runs)) return null;
    return {
      head: meta.head.sha,
      diffFits: diffFits(files),
      checks: latestRuns(runs.check_runs).map((run) => ({ name: run.name, status: run.status, conclusion: run.conclusion })),
    };
  } catch (error) {
    console.error("review evidence not read", error instanceof Error ? error.message : error);
    return null;
  }
}
