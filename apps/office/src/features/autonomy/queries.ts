import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { Policies } from "./types";

export async function getAutonomy(): Promise<{ policies: Policies | null; names: Record<string, string>; team: { id: string; name: string }[]; canManage: boolean; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/autonomy");
  try {
    const [policies, projects, agents] = await Promise.all([
      agentsApi<Policies>("/api/policies", email),
      agentsApi<{ id: string; name: string }[]>("/api/projects", email),
      agentsApi<{ id: string; name: string }[]>("/api/agents", email),
    ]);
    return { policies, names: Object.fromEntries(projects.map(({ id, name }) => [id, name])), team: agents.map(({ id, name }) => ({ id, name })), canManage, error: null };
  } catch (error) {
    return { policies: null, names: {}, team: [], canManage, error: reason(error) };
  }
}
