import type { Env } from "../env.ts";
import type { AgentStatus } from "./port.ts";
import type { ChatMessage } from "../models/port.ts";
import { readThreadView } from "./thread-runtime.ts";
import { SHARED_MARK, sqlThread } from "./thread-store.ts";

/**
 * A conversation's history and status from shared SQL (ADR 0045, R6a), or null when its state still lives only with
 * its host. The API asks here first; viewing a conversation then costs no Durable Object request.
 */
export async function sharedThreadView(env: Env, tenantId: string, threadKey: string): Promise<{ messages: ChatMessage[]; status: AgentStatus } | null> {
  const store = sqlThread(env.DB, threadKey).store;
  if (!(await store.get(SHARED_MARK))) return null;
  return readThreadView(store, env, tenantId);
}
