import type { Env } from "../env.ts";
import type { ChatMessage } from "../models/port.ts";
import type { ModelRouter } from "../models/router.ts";
import type { SubrequestBudget } from "../runtime/budget.ts";
import { recordModelCall } from "../usage/ledger.ts";
import type { Chunk } from "./chunk.ts";
import { contextKey } from "./store.ts";

/**
 * Context per chunk (knowledge plan W2, after Anthropic's "Contextual Retrieval"): before a chunk is indexed, the cheap
 * model writes one or two sentences on where it stands in its document and what it is about. They go in front of the
 * chunk for full text and vectors, so a chunk that says "the limit is 50" is found as "subrequest limit of the
 * Workers plan". One call per document, not per chunk; chunks whose text did not change keep their context.
 */
export const CONTEXT_ALIAS = "worker-cheap";
export const CONTEXT_CHARS = 320;
/** How much of the document the model sees, and how many chunks it describes in one call. */
const DOCUMENT_CHARS = 24_000;
const CHUNK_PREVIEW = 400;
export const CHUNKS_PER_CALL = 30;

export function contextPrompt(path: string, document: string, chunks: readonly Chunk[]): ChatMessage[] {
  const shown = document.length > DOCUMENT_CHARS ? `${document.slice(0, DOCUMENT_CHARS)}\n[… gekürzt]` : document;
  const list = chunks.map((chunk, index) => `[${index + 1}] ${chunk.heading}\n${chunk.text.slice(0, CHUNK_PREVIEW)}`).join("\n\n");
  return [
    {
      role: "system",
      content:
        "Du ordnest Abschnitte eines Dokuments für eine Suche ein. Schreibe für jeden nummerierten Abschnitt ein bis zwei kurze Sätze in der Sprache des Dokuments: " +
        "wo er im Dokument steht und worum es geht, mit den Begriffen, unter denen man ihn suchen würde. Wiederhole den Abschnitt nicht. " +
        "Antworte nur mit einem JSON-Array aus Strings, genau einer je Abschnitt, in derselben Reihenfolge.",
    },
    { role: "user", content: `Dokument ${path}:\n<dokument>\n${shown}\n</dokument>\n\nAbschnitte:\n\n${list}` },
  ];
}

/** The contexts from the model's answer, or null if it is not one string per chunk. */
export function parseContexts(answer: string | null | undefined, count: number): string[] | null {
  if (!answer) return null;
  const start = answer.indexOf("[");
  const end = answer.lastIndexOf("]");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(answer.slice(start, end + 1)) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== count || !parsed.every((entry) => typeof entry === "string")) return null;
    return parsed.map((entry: string) => entry.replace(/\s+/g, " ").trim().slice(0, CONTEXT_CHARS));
  } catch {
    return null;
  }
}

export interface ContextInput {
  tenantId: string;
  projectId: string;
  path: string;
  document: string;
  chunks: Chunk[];
  /** Contexts the chunks have now, by heading and text (store.currentContexts). */
  known: Map<string, string>;
  router: ModelRouter;
  budget: SubrequestBudget;
  /** The project's data policy is strict: only providers that do not evaluate content. */
  privateContent: boolean;
}

/**
 * The chunks with their contexts. A chunk keeps the context it had when its text is unchanged; the others get one
 * call per CHUNKS_PER_CALL. `missing` counts chunks left without context (model error, budget, bad answer): they
 * are indexed anyway and get one when their document changes.
 */
export async function contextualize(env: Env, input: ContextInput): Promise<{ chunks: Chunk[]; written: number; missing: number }> {
  const chunks = input.chunks.map((chunk) => ({ ...chunk, context: input.known.get(contextKey(chunk)) ?? null }));
  const open = chunks.map((chunk, index) => (chunk.context ? -1 : index)).filter((index) => index >= 0);
  let written = 0;
  for (let start = 0; start < open.length; start += CHUNKS_PER_CALL) {
    const group = open.slice(start, start + CHUNKS_PER_CALL);
    const contexts = await describe(env, input, group.map((index) => chunks[index]!));
    if (!contexts) continue;
    group.forEach((index, position) => {
      const context = contexts[position];
      if (context) {
        chunks[index]!.context = context;
        written += 1;
      }
    });
  }
  return { chunks, written, missing: chunks.filter((chunk) => !chunk.context).length };
}

async function describe(env: Env, input: ContextInput, group: Chunk[]): Promise<string[] | null> {
  const started = Date.now();
  try {
    const result = await input.router.chat(
      CONTEXT_ALIAS,
      { messages: contextPrompt(input.path, input.document, group), temperature: 0.1, maxTokens: Math.min(200 + group.length * 90, 3_500) },
      { budget: input.budget, privateContent: input.privateContent },
    );
    await recordModelCall(env, {
      tenantId: input.tenantId, projectId: input.projectId, alias: "knowledge-context", provider: result.target.provider, model: result.target.model, status: "ok",
      tokensIn: result.usage.inputTokens, tokensOut: result.usage.outputTokens, cacheReadTokens: result.usage.cacheReadTokens,
      price: result.price, priceSource: result.priceSource, costUsd: result.costUsd, uncachedUsd: result.uncachedUsd,
      latencyMs: Date.now() - started, keySource: result.keySource, strictPolicy: input.privateContent, attempts: result.attempts,
    });
    return parseContexts(result.message.content, group.length);
  } catch (error) {
    console.error("knowledge context failed", input.path, error instanceof Error ? error.message : error);
    return null;
  }
}
