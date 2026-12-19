import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { Named, SkillsOverview, SkillsPageData } from "./types";

const AGENT = /^[a-z0-9-]{1,60}$/;

/**
 * /settings/skills: what reaches the chosen employee (or everyone), the team and the projects to install for. Inside
 * of a project (structure plan 3.5) only what holds there: installs for that project and those for every project.
 */
export async function getSkills(
  agent: string | undefined,
  project: string | null = null,
): Promise<SkillsPageData> {
  const agentId = agent && AGENT.test(agent) ? agent : null;
  const { email, canManage } = await requireSession(
    agentId ? `/settings/skills?agent=${agentId}` : "/settings/skills",
  );
  try {
    const [data, agents, projects] = await Promise.all([
      agentsApi<SkillsOverview>(
        `/api/skills${agentId ? `?agent=${agentId}` : ""}`,
        email,
      ),
      agentsApi<Named[]>("/api/agents", email),
      agentsApi<Named[]>("/api/projects", email),
    ]);
    const team = agents.map(({ id, name }) => ({ id, name }));
    const scope = project && projects.some(({ id }) => id === project) ? project : null;
    return {
      data: scope ? { ...data, installs: data.installs.filter((install) => install.projectId === null || install.projectId === scope) } : data,
      scope,
      team,
      projects: projects.map(({ id, name }) => ({ id, name })),
      agentId: team.some((member) => member.id === agentId) ? agentId : null,
      canManage,
      error: null,
    };
  } catch (error) {
    return {
      data: null,
      scope: null,
      team: [],
      projects: [],
      agentId: null,
      canManage,
      error: reason(error),
    };
  }
}
