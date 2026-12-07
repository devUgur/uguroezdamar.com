import type { Env } from "../env.ts";
import { effectivePlacement } from "../projects/policy.ts";
import { findLocalSeat, type LocalSeat } from "./implement.ts";

/**
 * Where a ticket is implemented (ADR 0055; office master plan, section 6): on one of the owner's machines, in the
 * cloud, or not yet. Decided by the platform from the project's setting and the ticket's seat, without a model.
 *
 * - cloud-only: the cloud, always.
 * - local-first: a machine that is ready and free, otherwise the cloud, with the reason.
 * - local-only, or a ticket that names its machine: only there. While that is not possible the ticket waits, with the reason.
 * - A machine's plan held back for tickets (hours, window, week; ADR 0059, Z2): the ticket waits, also on local-first.
 */
export type Placed =
  | { where: "local"; seat: LocalSeat; /** The ticket may not go to the cloud when the machine does not take it. */ mustBeLocal: boolean }
  | { where: "cloud"; /** Why not a machine; null when the project asked for the cloud or there is no machine at all. */ reason: string | null }
  | { where: "wait"; reason: string; /** A plan or a busy machine, or no machine that can be reached. */ cause: "quota" | "connection" };

export async function placeImplementation(env: Env, tenantId: string, projectId: string, taskSeat: string | null, agentId = "developer"): Promise<Placed> {
  const project = await env.DB.prepare("SELECT placement FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ placement: string | null }>();
  const placement = effectivePlacement(project?.placement);
  if (placement === "cloud-only") return { where: "cloud", reason: null };
  const mustBeLocal = placement === "local-only" || Boolean(taskSeat);
  const seat = await findLocalSeat(env, tenantId, projectId, { seatId: taskSeat, kind: "implement", agentId });
  if (!("reason" in seat)) return { where: "local", seat, mustBeLocal };
  // A machine could do it, but its plan is held back (ADR 0059, Z2): saving the plan means waiting for it, not paying the API.
  if (seat.throttled) return { where: "wait", reason: seat.reason, cause: "quota" };
  if (!mustBeLocal) return { where: "cloud", reason: seat.none ? null : seat.reason };
  const why = taskSeat ? "Dieses Ticket gehört einem Rechner und wartet auf ihn" : "Das Projekt arbeitet nur auf deinen Rechnern, das Ticket wartet auf einen";
  return { where: "wait", reason: `${why}: ${seat.reason}`, cause: seat.unreachable ? "connection" : "quota" };
}
