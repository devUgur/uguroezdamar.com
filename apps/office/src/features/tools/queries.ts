import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { ToolServers } from "./types";

export async function getToolServers(): Promise<{ data: ToolServers | null; team: { id: string; name: string }[]; canManage: boolean; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/tools");
  try {
    const [data, agents] = await Promise.all([agentsApi<ToolServers>("/api/tool-servers", email), agentsApi<{ id: string; name: string }[]>("/api/agents", email)]);
    return { data, team: agents.map(({ id, name }) => ({ id, name })), canManage, error: null };
  } catch (error) {
    return { data: null, team: [], canManage, error: reason(error) };
  }
}
