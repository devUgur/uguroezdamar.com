import "server-only";

import { cache } from "react";
import { AgentsApiError, agentsApi, agentsApiOrigin, isAgentsApiId } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import type { OfficeWaits, WaitReason } from "@/src/lib/wait";
import { NO_OUTSIDE, type OfficeOutside, type OutsideDevice, type OutsideProvider, type OutsideTool } from "./links";
import type { AgentSummary, Approval, CatalogProvider, ModelCatalog, OfficeBoard, OfficeRoom, OfficeDelivery, OfficeInitiative, OfficeSnapshot, OfficeTask, PolicyCatalog, Seat, Thread, ThreadDetail, ThreadProject, UnreadAnswer } from "./types";

/** Every chat read runs as the signed-in admin; without a session the portal login takes over. */
export async function requireActor(): Promise<string> {
  return (await requireSession()).email;
}

export async function listThreads(): Promise<Thread[]> {
  return agentsApi<Thread[]>("/api/threads", await requireActor());
}

export async function getThread(threadId: string): Promise<ThreadDetail | null> {
  if (!isAgentsApiId(threadId)) return null;
  const actor = await requireActor();
  try {
    return await agentsApi<ThreadDetail>(`/api/threads/${threadId}`, actor, { quiet: true });
  } catch (error) {
    if (error instanceof Error && "status" in error && error.status === 404) return null;
    throw error;
  }
}

export async function getModelCatalog(): Promise<ModelCatalog> {
  return agentsApi<ModelCatalog>("/api/models", await requireActor());
}

/** Registered projects: the inner scopes of the office navigation. Frame and page share one request. */
export const listProjects = cache(async (): Promise<ThreadProject[]> => agentsApi<ThreadProject[]>("/api/projects", await requireActor(), { quiet: true }));

/** The same for the frame of every page: without an answer the office opens on the company level. */
export async function listProjectsOrNone(): Promise<ThreadProject[]> {
  return orFallback("projects", listProjects(), []);
}

export async function listAgents(): Promise<AgentSummary[]> {
  return agentsApi<AgentSummary[]>("/api/agents", await requireActor());
}

/** Loads the office's first authoritative frame on the server to avoid a local-preview jump at hydration. */
export async function loadAgentOffice(): Promise<{
  agents: AgentSummary[];
  presence: OfficeSnapshot | null;
  presenceError: string | null;
}> {
  const actor = await requireActor();
  const [agents, officeResult] = await Promise.all([
    agentsApi<AgentSummary[]>("/api/agents", actor),
    agentsApi<OfficeSnapshot>("/api/office/state", actor, { quiet: true }).then(
      (snapshot) => ({ snapshot, error: null as string | null }),
      (error: unknown) => ({ snapshot: null, error: officeError(error) }),
    ),
  ]);
  return { agents, presence: officeResult.snapshot, presenceError: officeResult.error };
}

/** A widget source that failed shows as empty with its cause logged; the office itself stays usable. */
async function orFallback<T>(what: string, load: Promise<T>, fallback: T): Promise<T> {
  try {
    return await load;
  } catch (error) {
    console.warn(`office ${what} load failed`, error instanceof Error ? error.message : error);
    return fallback;
  }
}

/** The room: agents, what they do and the projects of the scope menu. */
export async function loadOfficeRoom(): Promise<OfficeRoom> {
  const [office, projects] = await Promise.all([loadAgentOffice(), listProjectsOrNone()]);
  return { ...office, projects };
}

/** All tasks, open approvals and today's usage; shared by the page and the background refresh (actions.ts). */
export async function fetchOfficeBoard(actor: string): Promise<OfficeBoard> {
  const [tasks, approvals, usage, policies, deliveries, initiatives, places, answers] = await Promise.all([
    orFallback("tasks", agentsApi<OfficeTask[]>("/api/tasks", actor, { quiet: true }), []),
    orFallback("approvals", agentsApi<Approval[]>("/api/approvals", actor, { quiet: true }), []),
    orFallback(
      "usage",
      agentsApi<OfficeBoard["usage"]>("/api/usage/today", actor, { quiet: true }),
      null,
    ),
    orFallback("policies", agentsApi<PolicyCatalog>("/api/policies", actor, { quiet: true }), null),
    orFallback("deliveries", agentsApi<OfficeDelivery[]>("/api/deliveries", actor, { quiet: true }), []),
    orFallback("initiatives", agentsApi<OfficeInitiative[]>("/api/initiatives", actor, { quiet: true }), []),
    orFallback(
      "seats",
      // With the seats comes why whoever is free has no work (masterplan R3); an older API sends the seats alone.
      agentsApi<{ seats: Seat[]; idle?: WaitReason | null; projects?: OfficeWaits["projects"] }>("/api/seats", actor, { quiet: true }).then(
        (answer): { seats: Seat[]; waits: OfficeWaits | null } => ({ seats: answer.seats, waits: answer.projects ? { idle: answer.idle ?? null, projects: answer.projects } : null }),
      ),
      { seats: [], waits: null },
    ),
    orFallback("answers", agentsApi<UnreadAnswer[]>("/api/delegations/unread", actor, { quiet: true }), []),
  ]);
  return { tasks, approvals, usage, policies, deliveries, initiatives, seats: places.seats, waits: places.waits, answers };
}

export async function loadOfficeBoard(): Promise<OfficeBoard> {
  return fetchOfficeBoard(await requireActor());
}

function officeError(error: unknown): string {
  if (!(error instanceof AgentsApiError)) return "Der Bürostatus konnte nicht geladen werden.";
  if (error.status === 404) return "Der API-Worker kennt den Büro-Endpunkt noch nicht. Bitte API-Dev aktualisieren.";
  if (error.status === 401 || error.status === 403) return "Die API hat den Bürostatus-Zugriff abgelehnt. API-Zugang prüfen.";
  if (error.status === 502 || error.status === 503) return error.message;
  return `Bürostatus konnte nicht geladen werden (HTTP ${error.status}).`;
}

/**
 * What the world shows around the building besides projects and seats: tool servers (MCP) and devices that use the
 * office as an MCP server. Devices need owner rights; without them, or when the API fails, the yards stay smaller.
 */
interface ProviderAccount {
  providerId: string;
  account: { usable: boolean; currency: string; balance: number | null } | null;
}

/** The providers with a key, with what they were used for in the last 30 days (as the model settings show it). */
async function loadProviders(actor: string, canManage: boolean): Promise<OutsideProvider[]> {
  const [catalog, summary, accounts, stored] = await Promise.all([
    agentsApi<{ providers: (CatalogProvider & { keySource?: OutsideProvider["keySource"] })[] }>("/api/models", actor, { quiet: true }),
    agentsApi<{ byModel: { key: string | null; costUsd: number; calls: number }[] }>("/api/usage/summary", actor, { quiet: true }).catch(() => null),
    agentsApi<ProviderAccount[]>("/api/providers/accounts", actor, { quiet: true }).catch(() => [] as ProviderAccount[]),
    canManage ? agentsApi<{ credentials: { providerId: string; lastError: string | null }[] }>("/api/providers/credentials", actor, { quiet: true }).catch(() => null) : Promise.resolve(null),
  ]);
  const use = new Map<string, { calls: number; costUsd: number }>();
  for (const { key, costUsd, calls } of summary?.byModel ?? []) {
    const provider = key?.split("/")[0];
    if (!provider) continue;
    const sum = use.get(provider) ?? { calls: 0, costUsd: 0 };
    use.set(provider, { calls: sum.calls + calls, costUsd: sum.costUsd + costUsd });
  }
  return catalog.providers
    .filter((provider) => provider.available)
    .map((provider) => {
      const account = accounts.find((entry) => entry.providerId === provider.id)?.account ?? null;
      const failed = stored?.credentials.find((entry) => entry.providerId === provider.id)?.lastError ?? null;
      return {
        id: provider.id,
        label: provider.label,
        keySource: provider.keySource ?? "builtin",
        models: provider.models.length,
        trainsOnData: provider.trainsOnData,
        calls: use.get(provider.id)?.calls ?? 0,
        costUsd: use.get(provider.id)?.costUsd ?? 0,
        balance: account?.balance === null || !account ? null : { amount: account.balance, currency: account.currency },
        problem: account && !account.usable ? "kein Guthaben mehr" : failed,
      };
    });
}

export async function loadOfficeOutside(canManage: boolean): Promise<OfficeOutside> {
  const actor = await requireActor();
  const [tools, devices, providers] = await Promise.all([
    orFallback("tool servers", agentsApi<{ servers: OutsideTool[] }>("/api/tool-servers", actor, { quiet: true }).then((answer) => answer.servers), NO_OUTSIDE.tools),
    canManage ? orFallback("mcp devices", agentsApi<OutsideDevice[]>("/api/mcp/devices", actor, { quiet: true, scopes: ["providers:write"] }), NO_OUTSIDE.devices) : Promise.resolve(NO_OUTSIDE.devices),
    orFallback("model providers", loadProviders(actor, canManage), NO_OUTSIDE.providers),
  ]);
  return { tools, devices, providers };
}

export function liveOrigin(): string | null {
  return agentsApiOrigin();
}
