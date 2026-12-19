import { readWorkingMemory } from "../knowledge/store.ts";
import type { Env } from "../env.ts";
import type { ChatMessage } from "../models/port.ts";
import type { ModelRouter } from "../models/router.ts";
import { recordModelCall } from "../usage/ledger.ts";
import type { SubrequestBudget } from "./budget.ts";
import { buildContext, PRIOR_MESSAGES, SUMMARIZE_AFTER, summaryPrompt, type ThreadSummary, unsummarized } from "./context.ts";
import { HISTORY_LIMIT } from "./limits.ts";
import type { ThreadStorePort } from "./thread-store.ts";

/** Running summary of the thread's earlier messages (runtime/context.ts); a keyed value of the thread store. */
export const SUMMARY = "summary";

/**
 * What a thread remembers for the model (ADR 0056, A4): its summary, the agent's working memory and the window of
 * messages a run sees. Every stage may run in a fresh object instance, so load() reads both from storage first.
 */
export class ThreadMemory {
  private summaryCache: ThreadSummary | null = null;
  private workingMemory: string | null = null;

  constructor(
    private readonly state: ThreadStorePort,
    private readonly env: Env,
  ) {}

  async load(tenantId: string, agentId: string, projectId: string): Promise<void> {
    this.summaryCache = (await this.state.get<ThreadSummary>(SUMMARY)) ?? null;
    this.workingMemory = (await readWorkingMemory(this.env, tenantId, agentId, projectId))?.content ?? null;
  }

  /** The thread as the model sees it in this run (runtime/context.ts); runs from before the builder keep the old window. */
  async context(runFrom: number | undefined): Promise<ChatMessage[]> {
    if (runFrom === undefined) return this.recent(HISTORY_LIMIT);
    const rows = await this.state.messages.window(runFrom, PRIOR_MESSAGES);
    return buildContext(rows, runFrom, this.summaryCache, this.workingMemory);
  }

  /**
   * Folds earlier messages into the thread summary with the cheap role model, once at the start of a run and only when
   * enough has piled up. A failure keeps the old summary; the run goes on either way.
   */
  async summarize(input: { tenantId: string; agentId: string; projectId: string; threadId: string; taskId?: string; runId?: string; runFrom: number; router: ModelRouter; budget: SubrequestBudget; strict: boolean; freeOnly?: boolean }): Promise<void> {
    this.summaryCache = (await this.state.get<ThreadSummary>(SUMMARY)) ?? null;
    const rows = await this.state.messages.between(this.summaryCache?.upTo ?? 0, input.runFrom);
    const pending = unsummarized(rows, input.runFrom, this.summaryCache);
    if (pending.length < SUMMARIZE_AFTER) return;
    const started = Date.now();
    try {
      const result = await input.router.chat("worker-cheap", { messages: summaryPrompt(this.summaryCache, pending), temperature: 0.2, maxTokens: 1_200 }, { budget: input.budget, privateContent: input.strict, freeOnly: input.freeOnly });
      const text = result.message.content?.trim();
      if (text) {
        this.summaryCache = { text: text.slice(0, 4_000), upTo: pending.at(-1)?.id ?? this.summaryCache?.upTo ?? 0 };
        await this.state.put(SUMMARY, this.summaryCache);
      }
      await recordModelCall(this.env, {
        tenantId: input.tenantId, runId: input.runId, agentId: input.agentId, projectId: input.projectId, threadId: input.threadId, taskId: input.taskId,
        step: 0, alias: "context-summary", provider: result.target.provider, model: result.target.model, status: "ok",
        tokensIn: result.usage.inputTokens, tokensOut: result.usage.outputTokens, cacheReadTokens: result.usage.cacheReadTokens,
        price: result.price, priceSource: result.priceSource, costUsd: result.costUsd, uncachedUsd: result.uncachedUsd,
        latencyMs: Date.now() - started, keySource: result.keySource, strictPolicy: input.strict, attempts: result.attempts,
      });
    } catch (error) {
      console.error("thread summary failed", error instanceof Error ? error.message : error);
      await recordModelCall(this.env, {
        tenantId: input.tenantId, runId: input.runId, agentId: input.agentId, projectId: input.projectId, threadId: input.threadId,
        step: 0, alias: "context-summary", provider: "router", model: "worker-cheap", status: "error", latencyMs: Date.now() - started,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async recent(limit: number): Promise<ChatMessage[]> {
    const messages: ChatMessage[] = (await this.state.messages.recent(limit)).map(({ id: _id, ...message }) => message);
    // A window must not open with tool results whose call fell outside it.
    while (messages.length && messages[0]?.role === "tool") messages.shift();
    return messages;
  }
}
