import { AGENTS } from "../agents/registry.ts";
import type { Env } from "../env.ts";
import { ModelRouter } from "../models/router.ts";
import { anyStrict, effectivePlacement } from "../projects/policy.ts";
import { findLocalSeat, type LocalSeat } from "./implement.ts";

/**
 * Where a ticket is implemented (ADR 0055; office master plan, section 6): on one of the owner's machines, in the
 * cloud, or not yet. Decided by the platform from the project's setting and the ticket's seat, without a model.
 *
 * - cloud-only: the cloud, always.
 * - local-first: a machine that is ready and free, otherwise the cloud, with the reason.
 * - local-only, or a ticket that names its machine: only there. While that is not possible the ticket waits, with the reason.
 * - A machine's plan held back for tickets (hours, window, week; ADR 0059, Z2): on local-first the ticket goes to the
 *   cloud when an API model fit for the role is reachable (a key, above the role's floor, allowed for the project's
 *   content), otherwise it waits. Added 07.12.2026: Ugur chose the API with a daily budget for when the plan is full.
 */
export type Placed =
  | { where: "local"; seat: LocalSeat; /** The ticket may not go to the cloud when the machine does not take it. */ mustBeLocal: boolean }
  | { where: "cloud"; /** Why not a machine; null when the project asked for the cloud or there is no machine at all. */ reason: string | null }
  | { where: "wait"; reason: string; /** A plan or a busy machine, or no machine that can be reached. */ cause: "quota" | "connection" };

export async function placeImplementation(env: Env, tenantId: string, projectId: string, taskSeat: string | null, agentId = "developer", taskId: string | null = null): Promise<Placed> {
  const project = await env.DB.prepare("SELECT placement, repo FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ placement: string | null; repo: string | null }>();
  const placement = effectivePlacement(project?.placement);
  if (placement === "cloud-only") return { where: "cloud", reason: null };
  const mustBeLocal = placement === "local-only" || Boolean(taskSeat);
  const seat = await findLocalSeat(env, tenantId, projectId, { seatId: taskSeat, kind: "implement", agentId, taskId });
  if (!("reason" in seat)) return { where: "local", seat, mustBeLocal };
  // A machine could do it, but its plan is held back (ADR 0059, Z2): the API takes over where it can, else the ticket waits.
  if (seat.throttled) {
    if (!mustBeLocal && (await cloudCanCode(env, tenantId, project?.repo ?? null, agentId))) return { where: "cloud", reason: `${seat.reason} Die Cloud übernimmt mit einem API-Modell.` };
    return { where: "wait", reason: seat.reason, cause: "quota" };
  }
  if (!mustBeLocal) return { where: "cloud", reason: seat.none ? null : seat.reason };
  const why = taskSeat ? "Dieses Ticket gehört einem Rechner und wartet auf ihn" : "Das Projekt arbeitet nur auf deinen Rechnern, das Ticket wartet auf einen";
  return { where: "wait", reason: `${why}: ${seat.reason}`, cause: seat.unreachable ? "connection" : "quota" };
}

/** Whether a cloud model could implement for this role in this project now: with a key, above the floor, allowed for its content. */
async function cloudCanCode(env: Env, tenantId: string, repo: string | null, agentId: string): Promise<boolean> {
  try {
    const [router, privateContent] = await Promise.all([ModelRouter.load(env, tenantId), repo ? anyStrict(env, tenantId, [repo]) : Promise.resolve(true)]);
    return router.canServe(AGENTS[agentId]?.modelAlias ?? "coder", { privateContent });
  } catch (error) {
    console.error("cloud model check failed", error instanceof Error ? error.message : error);
    return false;
  }
}
