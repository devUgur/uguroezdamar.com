import type { EdgeType, NodeType } from "./types";

export const NODE_LABEL: Record<NodeType, string> = {
  project: "Projekt",
  initiative: "Vorhaben",
  epic: "Epics",
  story: "Stories",
  task: "Tickets",
  sprint: "Sprints",
  agent: "Agenten",
  seat: "Plätze",
  run: "Läufe",
  review: "Prüfungen",
  pr: "Pull Requests",
  commit: "Commits",
  file: "Dateien",
  doc: "Dokumente",
  decision: "Entscheidungen",
};

/** One node of a type, as the inspector names it. */
export const NODE_NAME: Record<NodeType, string> = {
  project: "Projekt",
  initiative: "Vorhaben",
  epic: "Epic",
  story: "Story",
  task: "Ticket",
  sprint: "Sprint",
  agent: "Agent",
  seat: "Platz",
  run: "Lauf",
  review: "Prüfung",
  pr: "Pull Request",
  commit: "Commit",
  file: "Datei",
  doc: "Dokument",
  decision: "Entscheidung",
};

/** How an edge reads from its start (out) and from its end (in). */
export const EDGE_LABEL: Record<EdgeType, { out: string; in: string }> = {
  part_of: { out: "gehört zu", in: "enthält" },
  depends_on: { out: "braucht", in: "wird gebraucht von" },
  in_sprint: { out: "im Sprint", in: "Tickets im Sprint" },
  assigned_to: { out: "zugewiesen an", in: "zugewiesen" },
  placed_on: { out: "läuft auf", in: "Tickets für diesen Platz" },
  worked_on: { out: "arbeitete an", in: "Läufe" },
  ran_by: { out: "ausgeführt von", in: "hat ausgeführt" },
  ran_on: { out: "lief auf", in: "Läufe hier" },
  reviewed: { out: "prüfte", in: "geprüft von" },
  opened: { out: "öffnete", in: "geöffnet von" },
  committed: { out: "committete", in: "Commit von" },
  touches: { out: "ändert", in: "geändert von" },
  links: { out: "verweist auf", in: "verwiesen von" },
  mentions: { out: "nennt", in: "genannt in" },
  supersedes: { out: "ersetzt", in: "ersetzt durch" },
  partly_supersedes: { out: "ersetzt teilweise", in: "teilweise ersetzt durch" },
  amends: { out: "ergänzt", in: "ergänzt durch" },
};

/** Five families of node types share the five chart colours, so the picture reads at a glance. */
export const NODE_TONE: Record<NodeType, { fill: string; text: string }> = {
  project: { fill: "fill-chart-5", text: "text-chart-5" },
  doc: { fill: "fill-chart-5", text: "text-chart-5" },
  decision: { fill: "fill-chart-5", text: "text-chart-5" },
  initiative: { fill: "fill-chart-1", text: "text-chart-1" },
  epic: { fill: "fill-chart-1", text: "text-chart-1" },
  story: { fill: "fill-chart-1", text: "text-chart-1" },
  task: { fill: "fill-chart-1", text: "text-chart-1" },
  sprint: { fill: "fill-chart-1", text: "text-chart-1" },
  agent: { fill: "fill-chart-2", text: "text-chart-2" },
  seat: { fill: "fill-chart-2", text: "text-chart-2" },
  run: { fill: "fill-chart-3", text: "text-chart-3" },
  review: { fill: "fill-chart-3", text: "text-chart-3" },
  pr: { fill: "fill-chart-4", text: "text-chart-4" },
  commit: { fill: "fill-chart-4", text: "text-chart-4" },
  file: { fill: "fill-chart-4", text: "text-chart-4" },
};

/** The link of a view of the graph page; unset parts stay out of the URL. */
export function graphHref(projectId: string, query: { type?: string; q?: string; node?: string; depth?: number }): string {
  const params = new URLSearchParams();
  if (query.type) params.set("type", query.type);
  if (query.q) params.set("q", query.q);
  if (query.node) params.set("node", query.node);
  if (query.depth === 2) params.set("depth", "2");
  const search = params.toString();
  return `/settings/projects/${projectId}/graph${search ? `?${search}` : ""}`;
}
