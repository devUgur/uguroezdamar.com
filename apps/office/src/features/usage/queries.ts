import "server-only";

import { agentsApi, agentsApiResponse, isAgentsApiId } from "@/src/adapters/agents-api";
import { getCurrentSession, requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { readable, type InfraUsage } from "@/src/ui/quota/types";
import type { FilterOption, ModelCallRow, PlanRules, ProviderAccount, RunRow, RunTrace, UsageQuery, UsageSummary, WorkLimits } from "./types";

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

/** Either what was asked for or why there is none: one part that fails leaves the others standing. */
export interface Loaded<T> {
  data: T | null;
  error: string | null;
}

async function load<T>(request: Promise<T>): Promise<Loaded<T>> {
  try {
    return { data: await request, error: null };
  } catch (error) {
    return { data: null, error: reason(error) };
  }
}

export async function getSummary(query: UsageQuery): Promise<Loaded<UsageSummary>> {
  const { email } = await requireSession("/settings/usage");
  return load(agentsApi<UsageSummary>(`/api/usage/summary?${usageSearch(query)}`, email));
}

export async function getLimits(): Promise<Loaded<WorkLimits> & { canManage: boolean }> {
  const { email, canManage } = await requireSession("/settings/usage/limits");
  return { ...(await load(agentsApi<WorkLimits>("/api/limits", email))), canManage };
}

/** The rules for the plans; an API before ADR 0059 (Z2) has none, which the page shows as missing, not as an error. */
export async function getPlanRules(): Promise<PlanRules | null> {
  const { email } = await requireSession("/settings/usage/limits");
  return agentsApi<PlanRules>("/api/usage/quota/policy", email, { quiet: true }).catch(() => null);
}

export async function getAccounts(): Promise<ProviderAccount[]> {
  const { email } = await requireSession("/settings/usage");
  return (await load(agentsApi<ProviderAccount[]>("/api/providers/accounts", email, { quiet: true }))).data ?? [];
}

export async function getInfra(): Promise<InfraUsage | null> {
  const { email } = await requireSession("/settings/usage/infrastructure");
  return readable((await load(agentsApi<InfraUsage>("/api/usage/infra", email, { quiet: true }))).data);
}

export async function getRuns(query: UsageQuery): Promise<Loaded<RunRow[]>> {
  const { email } = await requireSession("/settings/usage/runs");
  return load(agentsApi<RunRow[]>(`/api/usage/runs?${usageSearch(query)}&limit=100`, email));
}

export async function getCalls(query: UsageQuery): Promise<Loaded<ModelCallRow[]>> {
  const { email } = await requireSession("/settings/usage/calls");
  return load(agentsApi<ModelCallRow[]>(`/api/usage/calls?${usageSearch(query)}&limit=200`, email));
}

/** What one can filter by. */
export async function getOptions(): Promise<{ projects: FilterOption[]; agents: FilterOption[] }> {
  const { email } = await requireSession("/settings/usage");
  const [projects, agents] = await Promise.all([
    load(agentsApi<{ id: string; name: string }[]>("/api/projects", email)),
    load(agentsApi<{ id: string; name: string }[]>("/api/agents", email)),
  ]);
  const options = (list: { id: string; name: string }[] | null) => (list ?? []).map(({ id, name }) => ({ id, label: name }));
  return { projects: options(projects.data), agents: options(agents.data) };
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
