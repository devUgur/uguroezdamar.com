import type { Env } from "../../env.ts";
import { emit } from "../../events.ts";
import { type GithubCommit, type GithubPull, encodePath, repoReader, TraceGithubError } from "../../trace/github.ts";
import { ruleProject } from "../../trace/policy.ts";
import { applyPullRules } from "../../trace/rules.ts";
import { fromGithubCommit, recordCommits, recordPullRequest, tenantKeys } from "../../trace/mirror.ts";
import { type EventResult, projectsForRepo } from "./projects.ts";

export interface PullRequestPayload {
  action?: string;
  repository?: { full_name?: string };
  sender?: { login?: string };
  pull_request?: GithubPull;
}

/** Pages of a merged pull request's commits: GitHub returns at most 250. */
const PULL_COMMIT_PAGES = 3;

export const PULL_REQUEST_ACTIONS =["opened", "edited", "reopened", "ready_for_review", "converted_to_draft", "synchronize", "closed"];

/**
 * Mirrors a pull request (ADR 0062, N3) and links it to the tickets of its title, text and branch. On a merge its
 * commits are fetched and stored: a squash merge takes them off every branch, and only here are they still to be had.
 */
export async function onPullRequest(env: Env, payload: PullRequestPayload, installationId: number | undefined): Promise<EventResult> {
  const pull = payload.pull_request;
  const repo = payload.repository?.full_name?.toLowerCase();
  if (!pull?.number || !repo) return { status: 202, body: { ok: true, ignored: "incomplete_pull_request_payload" } };
  const projects = await projectsForRepo(env, repo, installationId);
  if (!projects.length) return { status: 202, body: { ok: true, ignored: "pull_request_untracked_repository" } };
  const merged = payload.action === "closed" && Boolean(pull.merged || pull.merged_at);
  const failures: string[] = [];
  for (const project of projects) {
    const mirror = { tenantId: project.tenant_id, projectId: project.id, repo: project.repo };
    try {
      const keys = await tenantKeys(env, project.tenant_id);
      const taskIds = await recordPullRequest(env, mirror, pull, keys);
      let commits = 0;
      if (merged) {
        try {
          // GitHub lists at most 250 commits of a pull request, 100 per page (H2).
          const reader = await repoReader(env, project.tenant_id, project.repo, 2 + PULL_COMMIT_PAGES);
          const list: GithubCommit[] = [];
          for (let page = 1; page <= PULL_COMMIT_PAGES; page += 1) {
            const part = await reader.get<GithubCommit[]>(`/repos/${encodePath(project.repo)}/pulls/${pull.number}/commits?per_page=100&page=${page}`);
            list.push(...(part ?? []));
            if (!part || part.length < 100) break;
          }
          commits = (await recordCommits(env, mirror, list.map(fromGithubCommit), keys)).commits;
        } catch (error) {
          if (!(error instanceof TraceGithubError)) throw error;
          console.warn("[git] commits of a merged pull request not loaded", project.id, pull.number, error.message);
        }
      }
      await emit(env, {
        tenantId: project.tenant_id,
        projectId: project.id,
        type: "git_updated",
        data: { kind: "pull_request", action: payload.action ?? null, number: pull.number, merged, commits, taskIds },
      });
      // N5: review, back to work, or done once the merge's CI is green.
      const rules = await ruleProject(env, project.tenant_id, project.id);
      if (rules) {
        await applyPullRules(env, rules, {
          number: pull.number,
          action: payload.action ?? "",
          draft: Boolean(pull.draft),
          merged,
          baseRef: pull.base?.ref ?? null,
          mergeSha: pull.merge_commit_sha?.toLowerCase() ?? null,
          actor: (merged ? pull.merged_by?.login : null) ?? payload.sender?.login ?? null,
          updatedAt: pull.updated_at ?? null,
        });
      }
    } catch (error) {
      // Reported at the end, so the inbox tries the delivery again (H1); the other projects still get theirs.
      failures.push(`${project.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length) throw new Error(`Pull Request nicht vollständig verarbeitet: ${failures.join("; ")}`);
  return { status: 202, body: { ok: true, event: "pull_request", number: pull.number } };
}
