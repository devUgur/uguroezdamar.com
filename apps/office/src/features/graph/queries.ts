import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import type { GraphNode, GraphQuery, GraphSummary, GraphView, Neighbor, NodeType } from "./types";

const TYPES: readonly string[] = ["project", "initiative", "epic", "story", "task", "sprint", "agent", "seat", "run", "review", "pr", "commit", "file", "doc", "decision"];

/** Reads the page's choice from the URL; anything unknown is left out. */
export function parseGraphQuery(params: Record<string, string | undefined>): GraphQuery {
  const type = params.type && TYPES.includes(params.type) ? (params.type as NodeType) : undefined;
  const q = params.q?.trim().slice(0, 200) || undefined;
  const node = params.node?.trim().slice(0, 300) || undefined;
  return { type, q, node, depth: params.depth === "2" ? 2 : 1 };
}

export interface KnowledgeRow {
  projectId: string;
  name: string;
  /** null: the graph of this project could not be read. */
  nodes: number | null;
  edges: number | null;
  tickets: number;
  runs: number;
  files: number;
}

const sum = (counts: Partial<Record<string, number>> | undefined) => Object.values(counts ?? {}).reduce<number>((total, count) => total + (count ?? 0), 0);

/** /settings/knowledge: every project with the size of its graph, so the graphs are one click from the menu. */
export async function getKnowledge(project: string | null = null): Promise<{ rows: KnowledgeRow[]; scoped: boolean; error: string | null }> {
  const { email } = await requireSession("/settings/knowledge");
  try {
    const all = await agentsApi<{ id: string; name: string }[]>("/api/projects", email);
    // Inside of a project only its graph (structure plan 3.5); an id nobody knows shows the firm.
    const scoped = Boolean(project && all.some(({ id }) => id === project));
    const projects = scoped ? all.filter(({ id }) => id === project) : all;
    const rows = await Promise.all(
      projects.slice(0, 24).map(async ({ id, name }): Promise<KnowledgeRow> => {
        const summary = await agentsApi<GraphSummary>(`/api/projects/${id}/graph`, email, { quiet: true }).catch(() => null);
        return { projectId: id, name, nodes: summary ? sum(summary.nodes) : null, edges: summary ? sum(summary.edges) : null, tickets: summary?.nodes.task ?? 0, runs: summary?.nodes.run ?? 0, files: summary?.nodes.file ?? 0 };
      }),
    );
    return { rows, scoped, error: null };
  } catch (error) {
    return { rows: [], scoped: false, error: reason(error) };
  }
}

/** The graph of one project: overview, the list for the current filter, and the chosen node with its neighbours. */
export async function getGraph(projectId: string, query: GraphQuery): Promise<GraphView | null> {
  const { email } = await requireSession(`/settings/projects/${projectId}/graph`);
  if (!PROJECT_ID.test(projectId)) return null;
  const path = `/api/projects/${projectId}/graph`;
  const list = new URLSearchParams({ limit: "300", ...(query.type ? { type: query.type } : {}), ...(query.q ? { q: query.q } : {}) });
  const view: GraphView = { projectId, projectName: projectId, query, summary: null, nodes: [], selected: null, error: null };
  try {
    const [projects, summary, nodes, selected] = await Promise.all([
      agentsApi<{ id: string; name: string }[]>("/api/projects", email),
      agentsApi<GraphSummary>(path, email),
      // Without a filter the list starts with the work: the whole graph is mostly files and runs.
      agentsApi<{ nodes: GraphNode[] }>(`${path}/nodes?${query.type || query.q ? list : new URLSearchParams({ type: "task", limit: "300" })}`, email),
      query.node
        ? agentsApi<{ node: GraphNode; neighbors: Neighbor[] }>(`${path}/node?id=${encodeURIComponent(query.node)}&depth=${query.depth}`, email).catch(() => null)
        : Promise.resolve(null),
    ]);
    const project = projects.find((entry) => entry.id === projectId);
    if (!project) return null;
    return { ...view, projectName: project.name, summary, nodes: nodes.nodes, selected };
  } catch (error) {
    return { ...view, error: reason(error) };
  }
}
