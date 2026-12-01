import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";

export interface Overview {
  models: { active: number; total: number } | null;
  projects: number | null;
  team: number | null;
  seats: { ready: number; total: number } | null;
  usage: { spentUsd: number; dailyUsd: number; running: number; parallel: number } | null;
  data: { database: string; rows: number } | null;
}

interface Limits {
  defaults: { tenant: { dailyUsd: number; maxParallel: number } };
  tenant: { dailyUsd: number | null; maxParallel: number | null };
  today: { spentUsd: number; runningTickets: number };
}

interface Data {
  storage: { database: string };
  groups: { tables: { rows: number }[] }[];
}

/** A part that cannot be read says so on the overview; the cause is in the log (agentsApi). */
const orNull = <T>(load: Promise<T>): Promise<T | null> => load.catch(() => null);

export async function getOverview(): Promise<Overview> {
  const { email, canManage } = await requireSession("/settings");
  const [models, projects, agents, seats, limits, data] = await Promise.all([
    orNull(agentsApi<{ providers: { available: boolean }[] }>("/api/models", email)),
    orNull(agentsApi<unknown[]>("/api/projects", email)),
    orNull(agentsApi<unknown[]>("/api/agents", email)),
    orNull(agentsApi<{ seats: { status: string; readiness?: { state: string } }[] }>("/api/seats", email)),
    orNull(agentsApi<Limits>("/api/limits", email)),
    canManage ? orNull(agentsApi<Data>("/api/data", email, { scopes: ["data:read"] })) : null,
  ]);
  return {
    models: models && { active: models.providers.filter((provider) => provider.available).length, total: models.providers.length },
    projects: projects?.length ?? null,
    team: agents?.length ?? null,
    // Ready means it takes work now; an API that does not say so yet only knows who is connected.
    seats: seats && { ready: seats.seats.filter((seat) => (seat.readiness ? seat.readiness.state !== "offline" && seat.readiness.state !== "blocked" : seat.status === "online")).length, total: seats.seats.length },
    usage: limits && {
      spentUsd: limits.today.spentUsd,
      dailyUsd: limits.tenant.dailyUsd ?? limits.defaults.tenant.dailyUsd,
      running: limits.today.runningTickets,
      parallel: limits.tenant.maxParallel ?? limits.defaults.tenant.maxParallel,
    },
    data: data && {
      database: data.storage.database,
      rows: data.groups.flatMap((group) => group.tables).reduce((sum, table) => sum + table.rows, 0),
    },
  };
}
