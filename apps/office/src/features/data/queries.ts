import "server-only";

import { AgentsApiError, agentsApi, agentsApiOrigin } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { readable, type InfraUsage } from "@/src/ui/quota/types";
import type { DataOverview, DataTable } from "./types";

const FORBIDDEN = "Nur der Owner darf die Datenbank einsehen.";
const OUTDATED = "Die verbundene Agenten-API kennt diese Ansicht noch nicht. Sie kommt mit dem nächsten Deploy der API.";

const explain = (error: unknown) => (error instanceof AgentsApiError && error.status === 404 ? OUTDATED : reason(error));

export async function getData(): Promise<{ data: DataOverview | null; infra: InfraUsage | null; api: string | null; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/data");
  const api = agentsApiOrigin();
  if (!canManage) return { data: null, infra: null, api, error: FORBIDDEN };
  try {
    const [data, infra] = await Promise.all([
      agentsApi<DataOverview>("/api/data", email, { scopes: ["data:read"] }),
      agentsApi<InfraUsage>("/api/usage/infra", email).then(readable, () => null),
    ]);
    return { data, infra, api, error: null };
  } catch (error) {
    return { data: null, infra: null, api, error: explain(error) };
  }
}

/** One page of one table; unknown tables are the page's 404. */
export async function getTable(name: string, offset: number): Promise<{ data: DataTable | null; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/data");
  if (!canManage) return { data: null, error: FORBIDDEN };
  if (!/^[a-z_]{1,60}$/.test(name)) return { data: null, error: null };
  try {
    return { data: await agentsApi<DataTable>(`/api/data/tables/${name}?offset=${Math.max(0, Math.floor(offset))}`, email, { scopes: ["data:read"] }), error: null };
  } catch (error) {
    return { data: null, error: error instanceof AgentsApiError && error.status === 404 ? null : reason(error) };
  }
}
