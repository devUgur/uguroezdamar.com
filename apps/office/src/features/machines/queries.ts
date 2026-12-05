import "server-only";

import { agentsApi, agentsApiOrigin } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { officeOrigin, reason } from "@/src/adapters/viewer";
import { USER_CODE } from "./setup";
import type { Link, LinkRequest, Machines, McpDevice, Seat } from "./types";

/** The workplaces, the projects they may be bound to, and what the connect command needs. */
export async function getMachines(): Promise<Machines> {
  const { email, canManage } = await requireSession("/settings/machines");
  const origin = await officeOrigin();
  const api = agentsApiOrigin();
  const mcp = { devices: [] as McpDevice[], endpoint: api ? `${api}/api/mcp` : null };
  try {
    const [{ seats }, projects, health, devices] = await Promise.all([
      agentsApi<{ seats: Seat[] }>("/api/seats", email),
      agentsApi<{ id: string; name: string }[]>("/api/projects", email).catch(() => []),
      agentsApi<{ env: string }>("/api/health", email),
      canManage ? agentsApi<McpDevice[]>("/api/mcp/devices", email, { scopes: ["providers:write"] }).catch(() => []) : Promise.resolve([]),
    ]);
    return { seats, names: Object.fromEntries(projects.map(({ id, name }) => [id, name])), stage: health.env === "production" ? "prod" : "dev", origin, canManage, error: null, mcp: { ...mcp, devices } };
  } catch (error) {
    return { seats: [], names: {}, stage: "dev", origin, canManage, error: reason(error), mcp };
  }
}

/** The machine that waits with this code, for the owner to approve or deny. */
export async function getLink(code: string): Promise<Link> {
  const userCode = code.trim().toUpperCase();
  const { email, canManage } = await requireSession(`/settings/machines/link?code=${encodeURIComponent(userCode)}`);
  const nothing = { request: null, projects: [], canManage };
  if (!canManage) return { ...nothing, error: "Nur der Owner kann Rechner verbinden." };
  if (!USER_CODE.test(userCode)) return { ...nothing, error: "Das ist kein gültiger Code. Starte die Verbindung auf dem Rechner noch einmal." };
  try {
    const [request, projects] = await Promise.all([
      agentsApi<LinkRequest>(`/api/nodes/links/${userCode}`, email, { scopes: ["organization:write"] }),
      agentsApi<{ id: string; name: string }[]>("/api/projects", email).catch(() => []),
    ]);
    return { request, projects: projects.map(({ id, name }) => ({ id, name })), canManage, error: null };
  } catch (error) {
    return { ...nothing, error: reason(error) };
  }
}
