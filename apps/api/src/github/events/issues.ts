import type { Env } from "../../env.ts";
import { emit } from "../../events.ts";
import { titleFromIssue } from "../../trace/keys.ts";
import type { EventResult } from "./projects.ts";

export interface IssuePayload {
  action?: string;
  repository?: { full_name?: string };
  issue?: { number?: number; title?: string; body?: string | null; state?: "open" | "closed"; html_url?: string; updated_at?: string };
}

function issueFields(body: string | null | undefined): { description: string | null; acceptance: string | null } {
  const text = (body ?? "").replace(/\n?<!-- ugur-task:[^>]+ -->\s*$/, "").trim();
  const marker = "### Abnahmekriterien\n";
  const index = text.indexOf(marker);
  if (index < 0) return { description: text || null, acceptance: null };
  return { description: text.slice(0, index).trim() || null, acceptance: text.slice(index + marker.length).trim() || null };
}

export const ISSUE_ACTIONS = ["opened", "edited", "closed", "reopened"];

/** An issue of a ticket changed on GitHub: title, text and state come back to the ticket (ADR 0032). */
export async function onIssue(env: Env, payload: IssuePayload, installationId: number | undefined): Promise<EventResult> {
  const issue = payload.issue;
  const repo = payload.repository?.full_name?.toLowerCase();
  if (!issue?.number || !repo || !issue.updated_at) return { status: 202, body: { ok: true, ignored: "incomplete_issue_payload" } };
  // Only tenants that connected the sending installation may be touched; the owner also keeps its hand-installed
  // app (no installation record). Two tenants with the same repository each get their own linked task updated.
  const { results: linked } = await env.DB.prepare(
    `/* tenant:platform */ SELECT t.id, t.tenant_id, t.project_id, t.github_issue_updated_at
       FROM tasks t JOIN projects p ON p.id = t.project_id AND p.tenant_id = t.tenant_id
      WHERE lower(p.repo) = ? AND t.github_issue_number = ?
        AND (t.tenant_id IN (SELECT tenant_id FROM tenant_installations WHERE installation_id = ? AND status = 'active')
             OR (t.tenant_id = 'owner' AND NOT EXISTS (SELECT 1 FROM tenant_installations WHERE installation_id = ?)))`,
  )
    .bind(repo, issue.number, installationId ?? -1, installationId ?? -1)
    .all<{ id: string; tenant_id: string; project_id: string | null; github_issue_updated_at: number | null }>();
  if (!linked.length) return { status: 202, body: { ok: true, ignored: "unlinked_issue" } };
  const updatedAt = Math.floor(Date.parse(issue.updated_at) / 1000);
  const fields = issueFields(issue.body);
  let synced = 0;
  for (const task of linked) {
    if (task.github_issue_updated_at !== null && updatedAt <= task.github_issue_updated_at) continue;
    await env.DB.prepare(
      "UPDATE tasks SET title = ?, description = ?, acceptance_criteria = ?, github_issue_url = ?, github_issue_state = ?, github_issue_updated_at = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?",
    ).bind(issue.title ? titleFromIssue(issue.title).slice(0, 200) : "GitHub Issue", fields.description?.slice(0, 10_000) ?? null,
      fields.acceptance?.slice(0, 5_000) ?? null, issue.html_url ?? null, issue.state ?? "open",
      updatedAt, task.tenant_id, task.id).run();
    await emit(env, {
      tenantId: task.tenant_id,
      taskId: task.id,
      projectId: task.project_id ?? undefined,
      type: "task_updated",
      data: { source: "github_issue", state: issue.state ?? "open", title: issue.title ?? null },
    });
    synced += 1;
  }
  return { status: 202, body: synced ? { ok: true, synced } : { ok: true, ignored: "stale_issue_update" } };
}
