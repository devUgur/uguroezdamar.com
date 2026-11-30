import "server-only";

import { agentsApi, agentsApiResponse, isAgentsApiId } from "@/src/adapters/agents-api";
import { getCurrentSession, requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { FilterOption, ModelCallRow, RunRow, RunTrace, UsageQuery, UsageSummary, WorkLimits } from "./types";

const KEYS: (keyof UsageQuery)[] = ["from", "to", "project", "agent", "provider", "model"];

/** Only known keys with plain values go to the API. */
export function usageSearch(query: UsageQuery): string {
  const params = new URLSearchParams();
  for (const key of KEYS) {
    const value = query[key]?.trim();
    if (value && /^[A-Za-z0-9._:/@-]{1,120}$/.test(value)) params.set(key, value);
  }
  return params.toString();
}

export interface Usage {
  summary: UsageSummary | null;
  calls: ModelCallRow[];
  runs: RunRow[];
  projects: FilterOption[];
  agents: FilterOption[];
  limits: WorkLimits | null;
  exportHref: string;
  canManage: boolean;
  error: string | null;
}

export async function getUsage(query: UsageQuery): Promise<Usage> {
  const { email, canManage } = await requireSession("/settings/usage");
  const search = usageSearch(query);
  const exportHref = `/usage/export.csv?${search}`;
  try {
    const [summary, calls, runs, projects, agents, limits] = await Promise.all([
      agentsApi<UsageSummary>(`/api/usage/summary?${search}`, email),
      agentsApi<ModelCallRow[]>(`/api/usage/calls?${search}&limit=100`, email),
      agentsApi<RunRow[]>(`/api/usage/runs?${search}&limit=50`, email),
      agentsApi<{ id: string; name: string }[]>("/api/projects", email).catch(() => []),
      agentsApi<{ id: string; name: string }[]>("/api/agents", email).catch(() => []),
      agentsApi<WorkLimits>("/api/limits", email).catch(() => null),
    ]);
    const options = (list: { id: string; name: string }[]) => list.map(({ id, name }) => ({ id, label: name }));
    return { summary, calls, runs, projects: options(projects), agents: options(agents), limits, exportHref, canManage, error: null };
  } catch (error) {
    return { summary: null, calls: [], runs: [], projects: [], agents: [], limits: null, exportHref, canManage, error: reason(error) };
  }
}

export async function getRun(id: string): Promise<{ trace: RunTrace | null; error: string | null }> {
  const { email } = await requireSession("/settings/usage");
  if (!isAgentsApiId(id)) return { trace: null, error: null };
  try {
    return { trace: await agentsApi<RunTrace>(`/api/usage/runs/${id}`, email), error: null };
  } catch (error) {
    return { trace: null, error: (error as { status?: number }).status === 404 ? null : reason(error) };
  }
}

/** The CSV of the filtered calls, passed through from the API. */
export async function exportUsage(query: UsageQuery): Promise<Response> {
  const session = await getCurrentSession();
  if (!session) return new Response("Nicht angemeldet.", { status: 401 });
  const response = await agentsApiResponse(`/api/usage/export.csv?${usageSearch(query)}`, session.email);
  if (!response.ok) return new Response("Export fehlgeschlagen.", { status: 502 });
  return new Response(response.body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": response.headers.get("content-disposition") ?? 'attachment; filename="verbrauch.csv"',
      "cache-control": "no-store",
    },
  });
}
