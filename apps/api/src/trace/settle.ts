import type { Env } from "../env.ts";
import { type CheckSuite, type CiJudge, ciJudge } from "./ci.ts";
import { ruleProject, type RuleProject } from "./policy.ts";
import { applyCiRules } from "./rules.ts";

/**
 * Closings that wait on CI (ADR 0062, N5; plan 14.3, H3). A verdict comes three ways: the closing asks once when it
 * is recorded (rules.ts), a finished check suite asks for its commit (the webhook), and the cron asks for what waited
 * at least five minutes, in case a webhook was lost. All three count the CI as the project's policy says (ci.ts).
 */

/** A closing that met red CI is asked again this long, in case a rerun turned it green and its webhook was lost. */
const FAILED_RECHECK_SECONDS = 86_400;

/** Closings that wait on a commit; a check suite of any other commit costs no question to GitHub. */
async function waitsOn(env: Env, project: RuleProject, sha: string): Promise<boolean> {
  return Boolean(await env.DB.prepare("SELECT 1 FROM trace_rules WHERE tenant_id = ? AND project_id = ? AND ci_sha = ? AND state IN ('pending', 'failed') LIMIT 1")
    .bind(project.tenantId, project.projectId, sha).first());
}

/**
 * Decides the closings that wait on one commit, from a finished check suite. `suites` are the commit's suites if the
 * caller has them already; they save a question when all suites decide.
 */
export async function settleCommit(env: Env, project: RuleProject, sha: string, suites?: CheckSuite[], judge: CiJudge = ciJudge(env, project)): Promise<number> {
  const commit = sha.toLowerCase();
  if (!(await waitsOn(env, project, commit))) return 0;
  const verdict = await judge.verdict(commit, suites);
  if (verdict === "success" || verdict === "failure") return applyCiRules(env, project, commit, verdict);
  return 0;
}

/**
 * The cron's share: closings that waited longer than `minutes` ask GitHub for their CI, and those red for less than a
 * day ask again; the ones the cron asked least recently go first, at most `limit` commits a tick. Each is marked as
 * asked before the question, also when its project is no longer active, so none can hold up the others. A commit no CI
 * ever ran on (a repository without checks) closes on the merge alone; otherwise the CI decides as the webhook would.
 */
export async function settleWaitingClosings(env: Env, limit = 10, minutes = 5): Promise<number> {
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ SELECT tenant_id, project_id, ci_sha FROM trace_rules
      WHERE ci_sha IS NOT NULL AND ((state = 'pending' AND created_at < unixepoch() - ?) OR (state = 'failed' AND created_at > unixepoch() - ?))
      GROUP BY tenant_id, project_id, ci_sha ORDER BY MAX(COALESCE(checked_at, 0)), MIN(created_at) LIMIT ?`,
  ).bind(minutes * 60, FAILED_RECHECK_SECONDS, limit).all<{ tenant_id: string; project_id: string; ci_sha: string }>();
  const judges = new Map<string, { project: RuleProject; judge: CiJudge } | null>();
  let changed = 0;
  for (const waiting of results) {
    const key = `${waiting.tenant_id}:${waiting.project_id}`;
    if (!judges.has(key)) {
      const project = await ruleProject(env, waiting.tenant_id, waiting.project_id);
      judges.set(key, project ? { project, judge: ciJudge(env, project, 3 + 2 * limit) } : null);
    }
    await env.DB.prepare("UPDATE trace_rules SET checked_at = unixepoch() WHERE tenant_id = ? AND project_id = ? AND ci_sha = ? AND state IN ('pending', 'failed')")
      .bind(waiting.tenant_id, waiting.project_id, waiting.ci_sha).run();
    const entry = judges.get(key);
    if (!entry) continue;
    const verdict = await entry.judge.verdict(waiting.ci_sha);
    if (verdict === "none") changed += await applyCiRules(env, entry.project, waiting.ci_sha, "success", "ohne CI im Repository");
    else if (verdict === "success" || verdict === "failure") changed += await applyCiRules(env, entry.project, waiting.ci_sha, verdict);
  }
  return changed;
}
