import { PROTECTED_PATHS } from "../approvals.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { mergeHold } from "../environments/incidents.ts";
import { githubToken } from "../github/credentials.ts";
import { AUTOMATIONS, reaches } from "../policy/catalog.ts";
import { loadProjectPolicy } from "../policy/engine.ts";
import { ticketLevel } from "../policy/mandate.ts";
import { claimsGap, claimsOf } from "../work/claims.ts";
import { transitionTask } from "../work/transition.ts";
import { onTicket } from "./flows.ts";
import type { WorkflowRunRow } from "./steps.ts";

/**
 * Finishing a ticket without Ugur (local-developer-plan.md, step L2). At autonomy "max", which is the mode
 * "Selbstständig" (policy/mode.ts), a QA "pass" backed by a
 * real, green run of exactly the pull request's head commit replaces his acceptance: the platform itself — not a
 * model — squash-merges the pull request, closes the ticket's issue and marks the ticket done. Everything else keeps
 * waiting for him: a lower autonomy, the platform's own repository, a release into main, a head that moved after the
 * run, a pull request GitHub will not merge, a pull request that touches CI, deployment, auth or approval rules.
 */
const API = "https://api.github.com";

/** A pull request GitHub refused because its branch no longer fits the target: the ticket is done again on a fresh branch. */
export interface MergeConflict {
  repo: string;
  number: number;
  branch: string;
  base: string;
}

export type Completion = { merged: true; number: number; sha: string } | { merged: false; reason: string; conflict?: MergeConflict; /** Held because dev does not run: it waits for the repair, not for Ugur. */ hold?: "dev" };

interface ProjectRow {
  id: string;
  repo: string;
  default_branch: string | null;
  write_mode: string | null;
}

async function github<T>(token: string, path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; body: T }> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  return { ok: response.ok, status: response.status, body: (await response.json().catch(() => ({}))) as T };
}

/** Whether this run may finish without Ugur, and the pull request it would merge. */
export async function completeWithoutOwner(env: Env, run: WorkflowRunRow, branch: string | null, acceptedBy: { actor: string; name: string } | null = null): Promise<Completion> {
  if (!onTicket(run.kind) || !run.project_id) return { merged: false, reason: "kein Ticket eines Projekts" };
  // Ugur's own acceptance needs no autonomy: he decides himself. Every other check below holds for him too.
  if (!acceptedBy) {
    // A ticket the owner ordered through the Assistent is merged like one of a project at "max" (ADR 0073).
    const level = await ticketLevel(env.DB, run.tenant_id, run.task_id, (await loadProjectPolicy(env.DB, run.tenant_id, run.project_id)).level);
    if (!reaches(level, AUTOMATIONS.merge.from)) return { merged: false, reason: `QA bestanden. Ein Klick auf „Passt – mergen und weiter“ merged den Pull Request; von selbst mergt das Team in der Betriebsart „Selbstständig“ (Stufe „max“, jetzt „${level}“).` };
    // The contract (H5b): the platform merges only what is shown, claim by claim. Ugur's own click stays his decision.
    const gap = claimsGap(await claimsOf(env.DB, run.tenant_id, run.task_id));
    if (gap) return { merged: false, reason: gap };
  }
  const project = await env.DB.prepare("SELECT id, repo, default_branch, write_mode FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(run.tenant_id, run.project_id).first<ProjectRow>();
  if (!project) return { merged: false, reason: "Projekt nicht aktiv" };
  // The platform's own repository changes only through Ugur (AGENTS.md).
  if (env.DEFAULT_REPO && project.repo.toLowerCase() === env.DEFAULT_REPO.toLowerCase()) return { merged: false, reason: "Repository der Plattform: Merge nur durch Ugur" };
  // The state after a deployment counts (structure plan SD8): while dev does not run, only its repair is merged. Ugur's own
  // acceptance waits too, so that he is not the one who piles a change onto a broken dev by a click.
  const hold = await mergeHold(env, run.tenant_id, project.id, run.task_id);
  if (hold) return { merged: false, reason: hold, hold: "dev" };
  if (!branch?.startsWith("agent/")) return { merged: false, reason: "kein Branch agent/… gefunden" };
  const base = project.write_mode === "dev-first" ? "dev" : project.default_branch || "main";

  const owner = project.repo.split("/")[0] ?? "";
  const token = await githubToken(env, run.tenant_id, owner);
  const pulls = await github<{ number: number; head: { sha: string; ref: string }; base: { ref: string } }[]>(
    token,
    `/repos/${project.repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=5`,
  );
  // The run must be of exactly the commit that is merged. Filtered here, not with LIKE: D1 caps patterns at
  // 50 characters, and a commit alone has 40.
  const { results: runs } = await env.DB.prepare(
    `SELECT data FROM events WHERE tenant_id = ? AND type = 'code_verified'
       AND thread_id IN (SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ?)`,
  ).bind(run.tenant_id, run.tenant_id, run.id).all<{ data: string | null }>();
  const verified = (commit: string) => runs.some((row) => {
    try {
      const data = JSON.parse(row.data ?? "null") as { state?: string; commit?: string } | null;
      return data?.state === "passed" && data.commit === commit;
    } catch {
      return false;
    }
  });

  let pull = pulls.ok ? pulls.body.find((entry) => entry.base.ref === base) : undefined;
  let mergedSha: string;
  if (pull) {
    if (!verified(pull.head.sha)) return { merged: false, reason: `kein grüner Lauf auf dem Head-Commit ${pull.head.sha.slice(0, 7)}` };
    // A hard limit at every level, whoever committed (policy/catalog.ts, "pipeline"). The merge below is pinned to this
    // head, so the list is of what would be merged; a list that may be incomplete counts as protected.
    const files = await github<{ filename: string; previous_filename?: string }[]>(token, `/repos/${project.repo}/pulls/${pull.number}/files?per_page=100`);
    if (!files.ok || !Array.isArray(files.body) || !files.body.length || files.body.length >= 100) return { merged: false, reason: "die geänderten Dateien des Pull Requests ließen sich nicht vollständig prüfen" };
    const guarded = files.body.flatMap((file) => [file.filename, file.previous_filename ?? ""]).filter((path) => path && PROTECTED_PATHS.some((entry) => entry.pattern.test(path)));
    if (guarded.length) return { merged: false, reason: `geschützte Dateien (CI, Deploy, Anmeldung, Freigaberegeln): ${guarded.slice(0, 5).join(", ")}` };
    const merge = await github<{ sha?: string; message?: string }>(token, `/repos/${project.repo}/pulls/${pull.number}/merge`, {
      method: "PUT",
      body: JSON.stringify({ merge_method: "squash", sha: pull.head.sha }),
    });
    if (!merge.ok || !merge.body.sha) {
      const reason = `GitHub hat den Merge abgelehnt (${merge.status}): ${merge.body.message ?? ""}`.trim();
      // Only a real conflict sends the ticket back (engine.ts): GitHub says so in the refusal, and the pull request confirms it.
      if (merge.status === 405 && /conflict/i.test(merge.body.message ?? "")) {
        const state = await github<{ mergeable_state?: string }>(token, `/repos/${project.repo}/pulls/${pull.number}`);
        if (state.ok && state.body.mergeable_state === "dirty") return { merged: false, reason, conflict: { repo: project.repo, number: pull.number, branch, base } };
      }
      return { merged: false, reason };
    }
    mergedSha = merge.body.sha;
  } else {
    // Repeating this step is harmless: a pull request this platform already merged (the step stopped between the
    // merge and the ticket's update) is taken as done, when its head is the commit with the green run.
    const closed = await github<{ number: number; head: { sha: string; ref: string }; base: { ref: string }; merged_at: string | null; merge_commit_sha: string | null }[]>(
      token,
      `/repos/${project.repo}/pulls?state=closed&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=5`,
    );
    const done = closed.ok ? closed.body.find((entry) => entry.base.ref === base && entry.merged_at && entry.merge_commit_sha && verified(entry.head.sha)) : undefined;
    if (!done?.merge_commit_sha) return { merged: false, reason: `kein offener Pull Request von ${branch} nach ${base}` };
    pull = done;
    mergedSha = done.merge_commit_sha;
  }

  // The ticket's issue is done with the merge; a failure here does not undo it.
  const task = await env.DB.prepare("SELECT github_issue_number FROM tasks WHERE tenant_id = ? AND id = ?").bind(run.tenant_id, run.task_id).first<{ github_issue_number: number | null }>();
  if (task?.github_issue_number) {
    await github(token, `/repos/${project.repo}/issues/${task.github_issue_number}/comments`, { method: "POST", body: JSON.stringify({ body: `Erledigt mit #${pull.number}: QA bestanden mit grünem Lauf auf ${pull.head.sha.slice(0, 7)}, von der Plattform gemergt.` }) }).catch(() => undefined);
    await github(token, `/repos/${project.repo}/issues/${task.github_issue_number}`, { method: "PATCH", body: JSON.stringify({ state: "closed", state_reason: "completed" }) }).catch(() => undefined);
  }

  await transitionTask(env, {
    tenantId: run.tenant_id, taskId: run.task_id, from: "any", to: "done", source: acceptedBy ? "owner" : "workflow", actor: acceptedBy?.actor ?? "qa", reason: acceptedBy ? "abgenommen, gemergt" : "QA bestanden, gemergt",
    evidence: `pr:${pull.number} merge:${mergedSha}`,
    completion: acceptedBy
      ? { note: `Nach bestandener QA von ${acceptedBy.name} abgenommen und als #${pull.number} gemergt (${mergedSha.slice(0, 7)}).`, by: acceptedBy.actor }
      : { note: `Von der QA abgenommen (Autonomie max) und als #${pull.number} gemergt (${mergedSha.slice(0, 7)}).`, by: "qa" },
  });
  await emit(env, {
    tenantId: run.tenant_id,
    taskId: run.task_id,
    projectId: run.project_id,
    type: "task_updated",
    data: { status: "done", source: "qa-autonomy", pullRequest: pull.number, merged: mergedSha, verifiedCommit: pull.head.sha },
  });
  return { merged: true, number: pull.number, sha: mergedSha };
}

/**
 * Closes a pull request that a fresh one replaces, with the reason as a comment. Best effort: the ticket goes on
 * even when GitHub does not answer, and Ugur can reopen it.
 */
export async function closeSupersededPull(env: Env, tenantId: string, conflict: MergeConflict, comment: string): Promise<void> {
  try {
    const token = await githubToken(env, tenantId, conflict.repo.split("/")[0] ?? "");
    await github(token, `/repos/${conflict.repo}/issues/${conflict.number}/comments`, { method: "POST", body: JSON.stringify({ body: comment }) });
    await github(token, `/repos/${conflict.repo}/pulls/${conflict.number}`, { method: "PATCH", body: JSON.stringify({ state: "closed" }) });
  } catch (error) {
    console.error("superseded pull request not closed", error instanceof Error ? error.message : error);
  }
}
