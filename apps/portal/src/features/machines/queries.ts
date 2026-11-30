import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { currentOrganizationAccess } from "@/src/server/organization-access";
import type { MachinesPage, Seat, Stage } from "./types";

/** Everything the Machines page shows: the seats, the projects a machine can be bound to, and who may change them. */
export async function getMachinesPage(): Promise<MachinesPage> {
  const access = await currentOrganizationAccess();
  try {
    const [seats, projects, nodes] = await Promise.all([
      agentsApi<{ seats: Seat[] }>("/api/seats", access.actor),
      agentsApi<{ id: string; name: string }[]>("/api/projects", access.actor).catch(() => []),
      // The node list names the environment; only the owner may read it.
      access.canManage ? agentsApi<{ environment: Stage }>("/api/nodes", access.actor, { scopes: ["organization:write"] }).catch(() => null) : Promise.resolve(null),
    ]);
    return {
      seats: seats.seats,
      projects: projects.map(({ id, name }) => ({ id, name })),
      stage: nodes?.environment === "prod" ? "prod" : "dev",
      canManage: access.canManage,
      error: null,
    };
  } catch (error) {
    return { seats: [], projects: [], stage: "dev", canManage: access.canManage, error: error instanceof Error ? error.message : "Machines could not be loaded." };
  }
}
