import type { Env } from "../../env.ts";
import { onCheckSuite, type CheckSuitePayload } from "./check-suite.ts";
import { type DeploymentPayload, onDeployment } from "./deployment.ts";
import { ISSUE_ACTIONS, onIssue, type IssuePayload } from "./issues.ts";
import { onPullRequest, PULL_REQUEST_ACTIONS, type PullRequestPayload } from "./pull-request.ts";
import { onPush, type PushPayload } from "./push.ts";
import type { EventResult } from "./projects.ts";

/**
 * What a stored GitHub delivery does (ADR 0062, H1): the installation records, and each repository event's handler
 * (issues, push, pull_request, check_suite, deployment, deployment_status), which check the tenant through projectsForRepo. A handler throws when
 * its work failed; the inbox (github/inbox.ts) then tries again. An answer with `ignored` means nothing consumes it.
 */
export interface DeliveryPayload {
  action?: string;
  installation?: { id?: number; repository_selection?: string };
  repository?: { full_name?: string };
}

const STATUS_OF_ACTION: Record<string, string> = { deleted: "deleted", suspend: "suspended", unsuspend: "active" };

export async function handleEvent(env: Env, event: string, payload: DeliveryPayload): Promise<EventResult> {
  const id = payload.installation?.id;
  const action = payload.action ?? "";
  if (event === "ping") return { status: 200, body: { ok: true } };
  if ((event === "installation" || event === "installation_repositories") && typeof id === "number") {
    const status = event === "installation" ? STATUS_OF_ACTION[action] : undefined;
    // Installation ids are the primary key across all tenants; the record carries its tenant, so no tenant filter here.
    await env.DB.prepare(
      `/* tenant:platform */ UPDATE tenant_installations SET status = COALESCE(?, status), selection = COALESCE(?, selection) WHERE installation_id = ?`,
    )
      .bind(status ?? null, payload.installation?.repository_selection ?? null, id)
      .run();
    // A removed or suspended installation loses its access at once; others re-read the list and mint a new token.
    await Promise.all([env.CONFIG.delete("github:installations"), env.CONFIG.delete(`github:token:${id}`)]);
    return { status: 202, body: { ok: true, event, action: action || null } };
  }
  if (event === "issues" && ISSUE_ACTIONS.includes(action)) return onIssue(env, payload as IssuePayload, id);
  if (event === "push") return onPush(env, payload as PushPayload, id);
  if (event === "pull_request" && PULL_REQUEST_ACTIONS.includes(action)) return onPullRequest(env, payload as PullRequestPayload, id);
  if (event === "check_suite") return onCheckSuite(env, payload as CheckSuitePayload, id);
  if ((event === "deployment" || event === "deployment_status") && action === "created") return onDeployment(env, event, payload as DeploymentPayload, id);
  // Other events and actions are accepted and ignored until something consumes them.
  return { status: 202, body: { ok: true, ignored: event } };
}
