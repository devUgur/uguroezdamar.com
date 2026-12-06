import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import type { HistoryFilter, HistoryHealth, HistoryView, LogPage, RefsView } from "./types";

/** Commits per page: enough for weeks of work, small enough to draw at once. */
export const PAGE_SIZE = 200;
const SHA = /^[0-9a-f]{40}$/;
const TICKET = /^[A-Za-z][A-Za-z0-9]{1,5}-\d{1,7}$/;

/** Reads the filters from the URL; anything malformed is left out. */
export function parseHistoryFilter(params: Record<string, string | undefined>): HistoryFilter {
  const q = params.q?.trim().slice(0, 100) || undefined;
  const ticket = params.ticket?.trim() && TICKET.test(params.ticket.trim()) ? params.ticket.trim().toUpperCase() : undefined;
  const author = params.author?.trim().slice(0, 100) || undefined;
  return { q, ticket, author, unlinked: params.unlinked === "1" || undefined };
}

/** The API's query for one page with these filters. */
export function logQuery(filter: HistoryFilter, before?: string): string {
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (filter.q) query.set("q", filter.q);
  if (filter.ticket) query.set("ticket", filter.ticket);
  if (filter.author) query.set("author", filter.author);
  if (filter.unlinked) query.set("unlinked", "1");
  if (before) query.set("before", before);
  return query.toString();
}

/** /settings/projects/[id]/history: the first page of the graph, the branch heads and how far the mirror got. */
export async function getHistory(projectId: string, filter: HistoryFilter, sha: string | undefined): Promise<HistoryView | null> {
  const { email, canManage } = await requireSession(`/settings/projects/${projectId}/history`);
  if (!PROJECT_ID.test(projectId)) return null;
  const view: HistoryView = { projectId, projectName: projectId, filter, page: { commits: [], next: null }, refs: null, health: null, selected: sha && SHA.test(sha) ? sha : null, canManage, error: null };
  const path = `/api/projects/${projectId}/git`;
  try {
    const [projects, page, refs, health] = await Promise.all([
      agentsApi<{ id: string; name: string }[]>("/api/projects", email),
      agentsApi<LogPage>(`${path}/log?${logQuery(filter)}`, email),
      agentsApi<RefsView>(`${path}/refs`, email).catch(() => null),
      agentsApi<HistoryHealth>(`${path}/health`, email, { quiet: true }).catch(() => null),
    ]);
    const project = projects.find((entry) => entry.id === projectId);
    if (!project) return null;
    // An API before N6 sends no integration branch: dev when the mirror has one, else main.
    const integration = refs ? (refs.integration ?? (refs.refs.some((ref) => ref.kind === "branch" && ref.name === "dev") ? "dev" : (refs.defaultBranch ?? "main"))) : "dev";
    return { ...view, projectName: project.name, page, refs: refs ? { ...refs, integration } : null, health };
  } catch (error) {
    return { ...view, error: reason(error) };
  }
}
