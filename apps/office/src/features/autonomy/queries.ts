import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { Policies } from "./types";

export async function getAutonomy(): Promise<{ policies: Policies | null; names: Record<string, string>; canManage: boolean; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/autonomy");
  try {
    const [policies, projects] = await Promise.all([agentsApi<Policies>("/api/policies", email), agentsApi<{ id: string; name: string }[]>("/api/projects", email)]);
    return { policies, names: Object.fromEntries(projects.map(({ id, name }) => [id, name])), canManage, error: null };
  } catch (error) {
    return { policies: null, names: {}, canManage, error: reason(error) };
  }
}
