import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { Quality } from "./types";

export const SPANS = [7, 30, 90] as const;

export async function getQuality(given: string | undefined): Promise<{ quality: Quality | null; days: number; names: Record<string, string>; projects: Record<string, string>; error: string | null }> {
  const { email } = await requireSession("/settings/quality");
  const days = SPANS.find((span) => String(span) === given) ?? 30;
  try {
    const [quality, agents, projects] = await Promise.all([
      agentsApi<Quality>(`/api/quality?days=${days}`, email),
      agentsApi<{ id: string; name: string }[]>("/api/agents", email),
      agentsApi<{ id: string; name: string }[]>("/api/projects", email),
    ]);
    return { quality, days, names: Object.fromEntries(agents.map(({ id, name }) => [id, name])), projects: Object.fromEntries(projects.map(({ id, name }) => [id, name])), error: null };
  } catch (error) {
    return { quality: null, days, names: {}, projects: {}, error: reason(error) };
  }
}
