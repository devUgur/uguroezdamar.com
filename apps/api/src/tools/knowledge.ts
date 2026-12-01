import { z } from "zod";
import { defineTool, text } from "../core/tool.ts";
import type { Tool } from "./port.ts";
import { search, WORKING_MEMORY_CHARS, writeWorkingMemory } from "../knowledge/store.ts";

/** Knowledge search and working memory (plan stage 3). Both stay within the project of the conversation. */
const knowledgeSearch = defineTool({
  name: "knowledge_search",
  description: "Sucht im Wissen des Projekts (Doku, ADRs, AGENTS.md, erledigte Aufgaben); liefert Abschnitte mit Quelle.",
  input: z.object({ query: text() }),
  async run(args, context) {
    if (!context.projectId) return { hits: [], note: "Firmenebene ohne Projekt: das Wissen ist je Projekt indexiert. Projekt wählen oder Dateien mit repo=owner/name lesen." };
    const hits = await search(context.env, context.tenantId, context.projectId, args.query, 6);
    if (!hits.length) return { hits: [], note: "Nichts gefunden. Ist das Wissen des Projekts indexiert? Sonst Dateien direkt lesen." };
    return { hits: hits.map((hit) => ({ source: hit.source.replace(/^file:/, ""), heading: hit.heading, text: hit.text.slice(0, 1_200) })) };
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

export const knowledgeTools: Tool[] = [knowledgeSearch, memoryUpdate];
