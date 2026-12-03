import type { Env } from "../../env.ts";
import { emit } from "../../events.ts";
import { encodePath, repoReader, TraceGithubError } from "../../trace/github.ts";
import { setCiState } from "../../trace/mirror.ts";
import { type EventResult, projectsForRepo } from "./projects.ts";

export interface CheckSuitePayload {
  action?: string;
  repository?: { full_name?: string };
  check_suite?: { head_sha?: string; status?: string; conclusion?: string | null; url?: string };
}

type CiState = "success" | "failure" | "pending";

const PASSING = new Set(["success", "neutral", "skipped"]);

/** One state from many suites: red if one is red, pending while one runs, green when all passed. */
export function ciStateOf(suites: { status?: string; conclusion?: string | null }[]): CiState | null {
  if (!suites.length) return null;
  if (suites.some((suite) => suite.status === "completed" && suite.conclusion && !PASSING.has(suite.conclusion))) return "failure";
  if (suites.some((suite) => suite.status !== "completed")) return "pending";
  return "success";
}

/**
 * A check suite finished (ADR 0062, N3): the commit's CI state is read from all its suites, because a commit has one
 * per app (Actions, Vercel, …) and one green suite is not a green commit.
 */
export async function onCheckSuite(env: Env, payload: CheckSuitePayload, installationId: number | undefined): Promise<EventResult> {
  const suite = payload.check_suite;
  const sha = suite?.head_sha?.toLowerCase() ?? "";
  const repo = payload.repository?.full_name?.toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(sha) || !repo) return { status: 202, body: { ok: true, ignored: "incomplete_check_suite_payload" } };
  const projects = await projectsForRepo(env, repo, installationId);
  for (const project of projects) {
    let state: CiState | null = ciStateOf([suite ?? {}]);
    let url: string | null = null;
    try {
      const reader = await repoReader(env, project.tenant_id, project.repo, 3);
      const all = await reader.get<{ check_suites?: { status?: string; conclusion?: string | null }[] }>(`/repos/${encodePath(project.repo)}/commits/${sha}/check-suites?per_page=100`);
      state = ciStateOf(all?.check_suites ?? []) ?? state;
      url = `https://github.com/${project.repo}/commit/${sha}/checks`;
    } catch (error) {
      // Without GitHub's list this suite alone decides; a later suite corrects it.
      if (!(error instanceof TraceGithubError)) throw error;
    }
    if (!state) continue;
    const changed = await setCiState(env, { tenantId: project.tenant_id, projectId: project.id, repo: project.repo }, sha, state, url);
    if (changed) await emit(env, { tenantId: project.tenant_id, projectId: project.id, type: "git_updated", data: { kind: "ci", sha, state } });
  }
  return { status: 202, body: { ok: true, event: "check_suite", sha } };
}
