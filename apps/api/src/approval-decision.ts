import { approvalHash } from "./approvals.ts";
import type { Caller } from "./auth.ts";
import type { Env } from "./env.ts";
import { emit } from "./events.ts";
import { serverToolByName } from "./mcp/servers.ts";
import { continueAfterApproval, followUpIn } from "./nodes/implement.ts";
import { SubrequestBudget } from "./runtime/budget.ts";
import { redact, withoutSecrets } from "./redact.ts";
import { recordToolCall } from "./usage/ledger.ts";
import { threadObjectName } from "./tenancy.ts";
import { commitWaitingFor } from "./tools/github.ts";
import { toolByName } from "./tools/registry.ts";
import { approvalSettled } from "./workflow/engine.ts";

/**
 * The owner's yes or no to one approval: the action runs (or not), the step stops waiting, and whoever asked goes on.
 * One function for every way the owner decides: the card in the office (POST /api/approvals/:id) and his word to the
 * Assistent (tools/authority.ts, approvals_decide; ADR 0073).
 */
interface ApprovalRow {
  id: string;
  agent_id: string;
  thread_id: string | null;
  task_id: string | null;
  action: string;
  details: string;
  status: string;
  expires_at: number | null;
  created_at: number;
  /** The fingerprint of what the card showed (approvals.ts, approvalHash); null on approvals from before it. */
  args_hash?: string | null;
}

export type ApprovalOutcome =
  | { status: 200; approved: boolean; ok: boolean; outcome: string }
  | { status: 404 | 409 | 410; error: string };

/** Whether an open commit approval of the same conversation writes the branch this pull request approval needs. */
async function commitWaitingForPull(env: Env, tenantId: string, row: ApprovalRow): Promise<boolean> {
  const branch = (JSON.parse(row.details) as { args?: { branch?: unknown } }).args?.branch;
  return typeof branch === "string" && commitWaitingFor(env, tenantId, row.thread_id, branch);
}

export async function decideApproval(env: Env, caller: Caller, id: string, approve: boolean): Promise<ApprovalOutcome> {
  const row = await env.DB.prepare("SELECT * FROM approvals WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, id).first<ApprovalRow>();
  if (!row) return { status: 404, error: "Freigabe nicht gefunden" };
  if (row.status !== "pending") return { status: 409, error: `Bereits entschieden: ${row.status}` };
  if (row.expires_at && row.expires_at * 1000 < Date.now()) {
    await env.DB.prepare("/* tenant:parent */ UPDATE approvals SET status = 'expired' WHERE id = ? AND status = 'pending'").bind(id).run();
    if (row.thread_id) await approvalSettled(env, caller.tenantId, row.thread_id);
    return { status: 410, error: "Freigabe abgelaufen; der Agent muss sie neu vorschlagen." };
  }

  // A pull request needs its branch, and the branch comes from the commit: while that commit still waits, the yes to
  // the pull request would only end in GitHub's "head invalid".
  if (approve && row.action === "repo_open_pull_request" && (await commitWaitingForPull(env, caller.tenantId, row))) {
    return { status: 409, error: "Zu diesem Branch wartet noch ein Commit auf deine Freigabe. Gib zuerst den Commit frei, dann den Pull Request." };
  }

  // The yes holds for exactly what the card showed (hardening plan, H3): details that no longer give the fingerprint
  // taken with the card were changed since, and nothing runs.
  if (approve && row.args_hash) {
    let now: string | null = null;
    try {
      now = await approvalHash(row.action, JSON.parse(row.details) as { args?: unknown; projectId?: unknown; repo?: unknown });
    } catch {
      now = null;
    }
    if (now !== row.args_hash) {
      await env.DB.prepare("/* tenant:parent */ UPDATE approvals SET status = 'failed', decided_at = unixepoch() WHERE id = ? AND status = 'pending'").bind(id).run();
      await emit(env, { tenantId: caller.tenantId, agentId: row.agent_id, threadId: row.thread_id ?? undefined, taskId: row.task_id ?? undefined, type: "approval_decided", data: { approvalId: id, tool: row.action, approved: false, ok: false, by: caller.actor, outcome: "Angaben nach dem Anlegen verändert; nichts ausgeführt." } });
      if (row.thread_id) await approvalSettled(env, caller.tenantId, row.thread_id);
      return { status: 409, error: "Die Angaben dieser Freigabe stimmen nicht mehr mit dem überein, was die Karte gezeigt hat. Nichts wurde ausgeführt; der Agent muss neu vorschlagen." };
    }
  }

  // Claim it first so a double click cannot run the action twice.
  const claimed = await env.DB.prepare("/* tenant:parent */ UPDATE approvals SET status = ?, decided_at = unixepoch() WHERE id = ? AND status = 'pending'")
    .bind(approve ? "approved" : "rejected", id)
    .run();
  if (!claimed.meta.changes) return { status: 409, error: "Bereits entschieden" };

  const details = JSON.parse(row.details) as { args: Record<string, unknown>; projectId: string; repo: string };
  let outcome = `Abgelehnt von ${caller.actor}.`;
  let ok = false;
  let carried: unknown = null;
  if (approve) {
    const began = Date.now();
    // A built-in tool, or one of a server the owner connected (mcp/servers.ts).
    const tool = toolByName(row.action) ?? (await serverToolByName(env, caller.tenantId, row.action).catch(() => undefined));
    try {
      if (!tool) throw new Error(`Werkzeug ${row.action} existiert nicht mehr.`);
      const budget = new SubrequestBudget();
      const result = await tool.run(details.args, { env, tenantId: caller.tenantId, agentId: row.agent_id, threadId: row.thread_id ?? undefined, taskId: row.task_id ?? undefined, projectId: details.projectId, repo: details.repo, budget });
      outcome = redact(JSON.stringify(withoutSecrets(result)) ?? "");
      carried = result;
      ok = true;
    } catch (error) {
      outcome = `Fehler: ${redact(error instanceof Error ? error.message : String(error))}`;
      await env.DB.prepare("/* tenant:parent */ UPDATE approvals SET status = 'failed' WHERE id = ?").bind(id).run();
    }
    // The action ran now, not when it was asked for: the ledger had only the request (efficiency plan E12). The
    // approval's id ties both lines together.
    await recordToolCall(env, { tenantId: caller.tenantId, agentId: row.agent_id, projectId: details.projectId, tool: row.action, argsPreview: redact(JSON.stringify(withoutSecrets(details.args ?? {}))).slice(0, 600), ok, approvalId: id, durationMs: Date.now() - began, resultPreview: outcome.slice(0, 600) });
  }

  await emit(env, {
    tenantId: caller.tenantId,
    agentId: row.agent_id,
    threadId: row.thread_id ?? undefined,
    taskId: row.task_id ?? undefined,
    projectId: details.projectId,
    type: "approval_decided",
    data: { approvalId: id, tool: row.action, approved: approve, ok, by: caller.actor, outcome: outcome.slice(0, 600), ...(row.args_hash ? { fingerprint: row.args_hash.slice(0, 12) } : {}) },
  });

  // Decided: the step no longer waits for Ugur, whoever goes on with it now (the agent below, or the silence limit).
  if (row.thread_id) await approvalSettled(env, caller.tenantId, row.thread_id);

  // A node's delivery that waited for this yes is finished by the platform; no agent has to be woken for it.
  const follow = approve && ok ? followUpIn(JSON.parse(row.details)) : null;
  if (follow) {
    await continueAfterApproval(env, caller.tenantId, follow, row.action, carried);
    return { status: 200, approved: approve, ok, outcome };
  }

  // An archived conversation stays quiet: the decision is recorded, the agent is not woken up again.
  const live = row.thread_id
    ? await env.DB.prepare("SELECT 1 FROM threads WHERE tenant_id = ? AND id = ? AND archived = 0").bind(caller.tenantId, row.thread_id).first()
    : null;
  if (row.thread_id && live) {
    await env.AGENTS.get(threadObjectName(caller.tenantId, row.thread_id)).resume({
      tenantId: caller.tenantId,
      threadId: row.thread_id,
      agentId: row.agent_id,
      projectId: details.projectId,
      taskId: row.task_id ?? undefined,
      approvalId: id,
      tool: row.action,
      approved: approve,
      outcome: outcome.slice(0, 4000),
    });
  }
  return { status: 200, approved: approve, ok, outcome };
}
