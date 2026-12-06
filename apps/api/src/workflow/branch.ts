import type { Env } from "../env.ts";
import type { WorkflowRunRow } from "./steps.ts";

/**
 * The newest branch an earlier round of this run used for an action: approved by Ugur or, at a higher autonomy, run
 * directly. Approvals keep seconds, tool calls milliseconds.
 */
async function latestBranch(env: Env, run: WorkflowRunRow, action: "repo_commit_files" | "repo_open_pull_request"): Promise<{ branch: string; at: number } | null> {
  const threads = "SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ? AND step = 'implement'";
  const [approved, direct] = await Promise.all([
    env.DB.prepare(
      `SELECT details, COALESCE(decided_at, created_at) AS at FROM approvals WHERE tenant_id = ? AND action = ? AND status = 'approved' AND thread_id IN (${threads}) ORDER BY at DESC LIMIT 1`,
    ).bind(run.tenant_id, action, run.tenant_id, run.id).first<{ details: string; at: number }>(),
    env.DB.prepare(
      `SELECT c.args_preview AS details, c.ts AS at FROM tool_calls c JOIN runs r ON r.id = c.run_id
        WHERE c.tenant_id = ? AND c.tool = ? AND c.ok = 1 AND c.approval_id IS NULL AND r.thread_id IN (${threads})
        ORDER BY c.id DESC LIMIT 1`,
    ).bind(run.tenant_id, action, run.tenant_id, run.id).first<{ details: string; at: number }>(),
  ]);
  const candidates = [approved && { details: approved.details, at: approved.at }, direct && { details: direct.details, at: direct.at > 1e11 ? direct.at / 1000 : direct.at }]
    .filter((entry): entry is { details: string; at: number } => Boolean(entry))
    .map((entry) => ({ branch: entry.details.match(/"branch":"(agent\/[A-Za-z0-9._/-]{1,80})"/)?.[1] ?? "", at: entry.at }))
    .filter((entry) => entry.branch);
  return candidates.sort((left, right) => right.at - left.at)[0] ?? null;
}

/** Where the ticket's work is: the branch of the latest commit, else the branch of the latest pull request. */
export async function pullRequestBranch(env: Env, run: WorkflowRunRow): Promise<string | null> {
  return (await latestBranch(env, run, "repo_commit_files"))?.branch ?? (await latestBranch(env, run, "repo_open_pull_request"))?.branch ?? null;
}

