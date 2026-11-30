import "server-only";

import { headers } from "next/headers";
import { agentsApi } from "@/src/adapters/agents-api";
import { currentOrganizationAccess } from "@/src/server/organization-access";
import { USER_CODE } from "./setup";
import type { LinkRequest, MachinesPage, Seat, Stage } from "./types";

/** The address the browser used for this portal, so a command can lead back to exactly this portal. */
async function portalOrigin(): Promise<string> {
  const request = await headers();
  const host = request.get("x-forwarded-host") ?? request.get("host") ?? "localhost:3101";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${request.get("x-forwarded-proto") ?? (local ? "http" : "https")}://${host}`;
}

export interface LinkPage {
  request: LinkRequest | null;
  projects: { id: string; name: string }[];
  canManage: boolean;
  error: string | null;
}

/** The machine that waits with this code, for the owner to approve or deny. */
export async function getLinkPage(code: string | undefined): Promise<LinkPage> {
  const access = await currentOrganizationAccess();
  const userCode = (code ?? "").trim().toUpperCase();
  if (!access.canManage) return { request: null, projects: [], canManage: false, error: null };
  if (!USER_CODE.test(userCode)) return { request: null, projects: [], canManage: true, error: "This is not a valid code. Start the connection again on the machine." };
  try {
    const [request, projects] = await Promise.all([
      agentsApi<LinkRequest>(`/api/nodes/links/${userCode}`, access.actor, { scopes: ["organization:write"] }),
      agentsApi<{ id: string; name: string }[]>("/api/projects", access.actor).catch(() => []),
    ]);
    return { request, projects: projects.map(({ id, name }) => ({ id, name })), canManage: true, error: null };
  } catch (error) {
    return { request: null, projects: [], canManage: true, error: error instanceof Error ? error.message : "The request could not be loaded." };
  }
}

/** Everything the Machines page shows: the seats, the projects a machine can be bound to, and who may change them. */
export async function getMachinesPage(): Promise<MachinesPage> {
  const access = await currentOrganizationAccess();
  const origin = await portalOrigin();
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
      portalOrigin: origin,
      canManage: access.canManage,
      error: null,
    };
  } catch (error) {
    return { seats: [], projects: [], stage: "dev", portalOrigin: origin, canManage: access.canManage, error: error instanceof Error ? error.message : "Machines could not be loaded." };
  }
}
