import { z } from "zod";
import { defineTool, text } from "../core/tool.ts";
import type { Tool } from "./port.ts";
import { search, WORKING_MEMORY_CHARS, writeWorkingMemory } from "../knowledge/store.ts";
import { loadProjectGraph, neighborLine } from "../knowledge/graph.ts";

/** Knowledge search and working memory (plan stage 3). Both stay within the project of the conversation. */
const knowledgeSearch = defineTool({
  name: "knowledge_search",
  description: "Sucht im Wissen des Projekts (Doku, ADRs, AGENTS.md, erledigte Aufgaben); liefert Abschnitte mit Quelle.",
  input: z.object({ query: text() }),
  async run(args, context) {
    if (!context.projectId) return { hits: [], note: "Firmenebene ohne Projekt: das Wissen ist je Projekt indexiert. Projekt wählen oder Dateien mit repo=owner/name lesen." };
    const hits = await search(context.env, context.tenantId, context.projectId, args.query, 6);
    if (!hits.length) return { hits: [], note: "Nichts gefunden. Ist das Wissen des Projekts indexiert? Sonst Dateien direkt lesen." };
    // A replaced ADR says so in its hit (W2): its rule may no longer hold, the newer one is named.
    return { hits: hits.map((hit) => ({ source: hit.source.replace(/^file:/, ""), heading: hit.heading, ...(hit.notes?.length ? { notes: hit.notes } : {}), text: hit.text.slice(0, 1_200) })) };
  },
});

const memoryUpdate = defineTool({
  name: "memory_update",
  description: `Ersetzt dein Arbeitsgedächtnis für dieses Projekt: Ziele, Entscheidungen, offene Punkte, Konventionen. Immer das vollständige Dokument (max. ${WORKING_MEMORY_CHARS} Zeichen).`,
  input: z.object({ content: text() }),
  async run(args, context) {
    const chars = await writeWorkingMemory(context.env, context.tenantId, context.agentId, context.projectId, args.content);
    return { saved: true, chars };
  },
});

/** At most this many neighbours per call: a short list keeps the answer cheap, a deeper look is one more call. */
const GRAPH_NEIGHBORS = 40;

const graphNeighbors = defineTool({
  name: "graph_neighbors",
  description: "Zusammenhänge im Projekt: was an einem Ticket, einer Datei, einem PR oder Dokument hängt (Tickets, Commits, PRs, Läufe, Doku). node: ID, Pfad oder Titel.",
  input: z.object({ node: text(), depth: z.coerce.number().int().optional().describe("1 oder 2") }),
  async run(args, context) {
    if (!context.projectId) return { note: "Firmenebene ohne Projekt: der Graph ist je Projekt." };
    const graph = await loadProjectGraph(context.env.DB, context.tenantId, context.projectId);
    const node = graph.resolve(args.node);
    if (!node) return { note: `Nichts zu „${args.node}“ im Graphen. Mit knowledge_search oder repo_search_code suchen.` };
    const neighbors = graph.neighbors(node.id, { depth: args.depth === 2 ? 2 : 1, limit: GRAPH_NEIGHBORS });
    return { node: `${node.id} „${node.label}“${node.status ? ` [${node.status}]` : ""}`, neighbors: neighbors.map(neighborLine), ...(neighbors.length === GRAPH_NEIGHBORS ? { truncated: true } : {}) };
  },
});

export const knowledgeTools: Tool[] = [knowledgeSearch, memoryUpdate, graphNeighbors];
