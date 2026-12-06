import type { Env } from "../../env.ts";
import { emit } from "../../events.ts";
import { MANIFEST_PATH } from "../../environments/manifest.ts";
import { manifestAfterPush } from "../../environments/sync.ts";
import { TraceGithubError, repoReader } from "../../trace/github.ts";
import { ruleProject } from "../../trace/policy.ts";
import { applyPushRules } from "../../trace/rules.ts";
import { fromPushCommit, type MirrorProject, newCommitsBehind, recordCommits, setRef, tenantKeys } from "../../trace/mirror.ts";
import { type EventResult, integrationBranch, projectsForRepo, type RepoProject } from "./projects.ts";

export interface PushPayload {
  ref?: string;
  before?: string;
  after?: string;
  deleted?: boolean;
  forced?: boolean;
  repository?: { full_name?: string };
  sender?: { login?: string };
  pusher?: { name?: string };
  commits?: { id?: string; message?: string; timestamp?: string; author?: { name?: string; email?: string; username?: string }; added?: string[]; modified?: string[]; removed?: string[] }[];
}

/** Requests one push may spend on GitHub: the token and a few pages of history. */
const PUSH_BUDGET = 6;

/**
 * Mirrors a push (ADR 0062, N3): the commits behind the new head, with their parents from GitHub, and the head itself.
 * Without an answer from GitHub the payload's commits are kept without parents, and the head is left as it was, so
 * the reconciliation in the cron sees the difference and fetches the rest.
 */
async function mirrorPush(env: Env, project: RepoProject, payload: PushPayload): Promise<{ commits: number; taskIds: string[]; partial: boolean }> {
  const ref = payload.ref ?? "";
  const kind = ref.startsWith("refs/tags/") ? "tag" : "branch";
  const name = ref.replace(/^refs\/(heads|tags)\//, "");
  const mirror: MirrorProject = { tenantId: project.tenant_id, projectId: project.id, repo: project.repo };
  const keys = await tenantKeys(env, project.tenant_id);
  const after = /^[0-9a-f]{40}$/i.test(payload.after ?? "") && !/^0+$/.test(payload.after ?? "") ? (payload.after ?? "").toLowerCase() : null;
  if (payload.deleted || !after) {
    await setRef(env, mirror, kind, name, null, keys);
    return { commits: 0, taskIds: [], partial: false };
  }
  try {
    const reader = await repoReader(env, project.tenant_id, project.repo, PUSH_BUDGET);
    const commits = await newCommitsBehind(env, mirror, reader, after, 250);
    const recorded = await recordCommits(env, mirror, commits, keys);
    const branchTasks = await setRef(env, mirror, kind, name, after, keys);
    return { commits: recorded.commits, taskIds: [...new Set([...recorded.taskIds, ...branchTasks])], partial: false };
  } catch (error) {
    if (!(error instanceof TraceGithubError)) throw error;
    const fromPayload = (payload.commits ?? []).filter((commit) => /^[0-9a-f]{40}$/i.test(commit.id ?? "")).map((commit) => fromPushCommit({ ...commit, id: commit.id ?? "" }));
    const recorded = await recordCommits(env, mirror, fromPayload, keys);
    return { ...recorded, partial: true };
  }
}

export async function onPush(env: Env, payload: PushPayload, installationId: number | undefined): Promise<EventResult> {
  const repo = payload.repository?.full_name?.toLowerCase();
  const ref = payload.ref ?? "";
  if (!repo || !/^refs\/(heads|tags)\//.test(ref)) return { status: 202, body: { ok: true, ignored: "incomplete_push_payload" } };
  const projects = await projectsForRepo(env, repo, installationId);
  if (!projects.length) return { status: 202, body: { ok: true, ignored: "push_untracked_repository" } };
  const branch = ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;
  // ADR 0059, Z4: a change of the goal is marked; the next review of the plan reads the new PRODUCT.md.
  const touched = (path: string) => (payload.commits ?? []).some((commit) => [...(commit.added ?? []), ...(commit.modified ?? []), ...(commit.removed ?? [])].includes(path));
  const goalTouched = touched("PRODUCT.md");

  let reindexed = 0;
  let mirrored = 0;
  const failures: string[] = [];
  for (const project of projects) {
    try {
      const result = await mirrorPush(env, project, payload);
      mirrored += result.commits;
      await emit(env, {
        tenantId: project.tenant_id,
        projectId: project.id,
        type: "git_updated",
        data: { kind: "push", ref: ref.replace(/^refs\/(heads|tags)\//, ""), commits: result.commits, taskIds: result.taskIds, deleted: Boolean(payload.deleted), partial: result.partial },
      });
      // N5: what this push means for its tickets, from the commits it carries and the branch's name.
      const rules = branch && !payload.deleted && payload.after ? await ruleProject(env, project.tenant_id, project.id) : null;
      if (rules) {
        await applyPushRules(env, rules, {
          branch: branch ?? "",
          after: (payload.after ?? "").toLowerCase(),
          pushed: (payload.commits ?? []).map((commit) => commit.id ?? ""),
          actor: payload.sender?.login ?? payload.pusher?.name ?? null,
        });
      }
    } catch (error) {
      // One project's failure must not cost the others or the index below; it is reported at the end, so the inbox
      // tries the delivery again (H1). Mirror and rules are idempotent, the projects that worked change nothing twice.
      failures.push(`${project.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const target = integrationBranch(project);
    if (branch !== target || payload.deleted) continue;
    // ADR 0063, E1: the manifest of the integration branch says which apps the project delivers.
    try {
      await manifestAfterPush(env, { tenantId: project.tenant_id, projectId: project.id, repo: project.repo, integration: target }, (payload.after ?? "").toLowerCase(), touched(MANIFEST_PATH), () =>
        repoReader(env, project.tenant_id, project.repo, 2));
    } catch (error) {
      failures.push(`${project.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (goalTouched) await env.DB.prepare("UPDATE projects SET goal_changed_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(project.tenant_id, project.id).run();
    await env.INDEXER.get(`${project.tenant_id}:${project.id}`)
      .start({ tenantId: project.tenant_id, projectId: project.id, repo: project.repo, ref: target })
      .catch(() => undefined);
    reindexed += 1;
  }
  if (failures.length) throw new Error(`Push nicht vollständig verarbeitet: ${failures.join("; ")}`);
  return { status: 202, body: { ok: true, event: "push", mirrored, reindexed } };
}
