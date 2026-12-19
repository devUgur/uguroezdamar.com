import type { Env } from "../../env.ts";
import { emit } from "../../events.ts";
import { type GithubDeployment, type GithubDeploymentStatus, recordDeployment } from "../../environments/deployments.ts";
import { repoReader, TraceGithubError } from "../../trace/github.ts";
import { followDev } from "../../work/dev-health.ts";
import { type EventResult, integrationBranch, projectsForRepo } from "./projects.ts";

export interface DeploymentPayload {
  action?: string;
  repository?: { full_name?: string };
  deployment?: GithubDeployment;
  deployment_status?: GithubDeploymentStatus;
}

/** Requests one deployment may spend on GitHub: the token and GitHub's comparison for R8. */
const DEPLOYMENT_BUDGET = 5;

/**
 * A deployment was created or got a status (ADR 0063, E1): stored, placed in its project's environments and, once it
 * succeeded on dev or production, linked to the tickets it brought (R8). `deployment` carries no status yet,
 * `deployment_status` carries the deployment along.
 */
export async function onDeployment(env: Env, event: "deployment" | "deployment_status", payload: DeploymentPayload, installationId: number | undefined): Promise<EventResult> {
  const deployment = payload.deployment;
  const repo = payload.repository?.full_name?.toLowerCase();
  if (!repo || !Number.isInteger(deployment?.id) || !/^[0-9a-f]{40}$/i.test(deployment?.sha ?? "")) return { status: 202, body: { ok: true, ignored: `incomplete_${event}_payload` } };
  const projects = await projectsForRepo(env, repo, installationId);
  if (!projects.length) return { status: 202, body: { ok: true, ignored: `${event}_untracked_repository` } };
  const status = event === "deployment_status" ? (payload.deployment_status ?? null) : null;
  const failures: string[] = [];
  for (const project of projects) {
    const target = { tenantId: project.tenant_id, projectId: project.id, repo: project.repo, integration: integrationBranch(project) };
    try {
      // Only a success links tickets, and only then is GitHub asked; without access the cron links it later.
      const reader = status?.state === "success" ? await repoReader(env, project.tenant_id, project.repo, DEPLOYMENT_BUDGET).catch((error: unknown) => {
        if (error instanceof TraceGithubError) return null;
        throw error;
      }) : null;
      const recorded = await recordDeployment(env, target, deployment as GithubDeployment, status, reader);
      await emit(env, {
        tenantId: project.tenant_id,
        projectId: project.id,
        type: "git_updated",
        data: { kind: "deployment", id: deployment?.id, environment: deployment?.environment ?? null, slot: recorded.slot, state: recorded.state, taskIds: recorded.taskIds },
      });
      // The state after the deployment counts (SD8): a dev that failed gets its ticket, one that runs again lets the merges go on.
      if (recorded.slot === "dev") await followDev(env, project.tenant_id, project.id);
    } catch (error) {
      // Reported at the end, so the inbox tries the delivery again (H1); storing is idempotent.
      failures.push(`${project.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failures.length) throw new Error(`Deployment nicht vollständig verarbeitet: ${failures.join("; ")}`);
  return { status: 202, body: { ok: true, event, id: deployment?.id } };
}
