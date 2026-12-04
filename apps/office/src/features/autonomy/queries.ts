import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { AutopilotProject, Policies } from "./types";

export async function getAutonomy(): Promise<{ policies: Policies | null; names: Record<string, string>; team: { id: string; name: string }[]; autopilot: AutopilotProject[] | null; canManage: boolean; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/autonomy");
  try {
    const [policies, projects, agents, autopilot] = await Promise.all([
      agentsApi<Policies>("/api/policies", email),
      agentsApi<{ id: string; name: string }[]>("/api/projects", email),
      agentsApi<{ id: string; name: string }[]>("/api/agents", email),
      // An agent API from before the autopilot answers 404; the block says so instead of failing the page.
      agentsApi<{ projects: AutopilotProject[] }>("/api/autopilot", email).then((body) => body.projects, () => null),
    ]);
    return { policies, names: Object.fromEntries(projects.map(({ id, name }) => [id, name])), team: agents.map(({ id, name }) => ({ id, name })), autopilot, canManage, error: null };
  } catch (error) {
    return { policies: null, names: {}, team: [], autopilot: null, canManage, error: reason(error) };
  }
}
