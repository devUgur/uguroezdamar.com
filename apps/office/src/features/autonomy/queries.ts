import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { AutopilotProject, FlowStartProject, Mandate, Policies } from "./types";

/**
 * Who may do what without the owner. Inside of a project (`project`, structure plan 3.5) only that project: its mode,
 * its level and what each employee may do there. `scope` is the project the page shows, null for the whole firm.
 */
export async function getAutonomy(project: string | null = null): Promise<{ policies: Policies | null; names: Record<string, string>; team: { id: string; name: string }[]; autopilot: AutopilotProject[] | null; flowStarts: FlowStartProject[] | null; mandate: Mandate | null; scope: string | null; canManage: boolean; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/autonomy");
  try {
    const [policies, projects, agents, autopilot, mandate, flowStarts] = await Promise.all([
      agentsApi<Policies>("/api/policies", email),
      agentsApi<{ id: string; name: string }[]>("/api/projects", email),
      agentsApi<{ id: string; name: string }[]>("/api/agents", email),
      // An agent API from before the autopilot answers 404; the block says so instead of failing the page.
      agentsApi<{ projects: AutopilotProject[] }>("/api/autopilot", email).then((body) => body.projects, () => null),
      // The same for an agent API from before the mandate (ADR 0073).
      agentsApi<Mandate>("/api/mandate", email).catch(() => null),
      // And from before the flows that start by themselves (ADR 0081).
      agentsApi<{ projects: FlowStartProject[] }>("/api/flow-starts", email).then((body) => body.projects, () => null),
    ]);
    const scope = project && projects.some(({ id }) => id === project) ? project : null;
    return {
      policies: scope ? { ...policies, projects: policies.projects.filter((entry) => entry.projectId === scope) } : policies,
      names: Object.fromEntries(projects.map(({ id, name }) => [id, name])),
      team: agents.map(({ id, name }) => ({ id, name })),
      autopilot: scope && autopilot ? autopilot.filter((entry) => entry.projectId === scope) : autopilot,
      flowStarts: scope && flowStarts ? flowStarts.filter((entry) => entry.projectId === scope) : flowStarts,
      // The mandate is the owner's, not a project's: the page of one project does not show it.
      mandate: scope ? null : mandate,
      scope,
      canManage,
      error: null,
    };
  } catch (error) {
    return { policies: null, names: {}, team: [], autopilot: null, flowStarts: null, mandate: null, scope: null, canManage, error: reason(error) };
  }
}
