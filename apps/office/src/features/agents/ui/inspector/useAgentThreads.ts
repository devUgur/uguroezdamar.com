"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@ugur/ui";
import { loadChat, loadThreads } from "../../actions";
import type { ChatView, OfficeScope, Thread } from "../../types";
import { agentThreads } from "./agentThreads";

interface AgentThreadsInput {
  agentId: string;
  scope: OfficeScope;
  seatId: string | null;
  /**
   * Changes whenever the agent begins or ends something (its activity and since when): then a conversation may have
   * begun that was not there, also one started in the office's central input or handed on by another agent.
   */
  pulse: string;
}

/** The agent's conversations in the scope, newest first; null while the first answer is out. */
export function useAgentThreads({ agentId, scope, seatId, pulse }: AgentThreadsInput) {
  const [threads, setThreads] = useState<Thread[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadThreads().then(
      (all) => {
        if (cancelled) return;
        setThreads(agentThreads(all, { agentId, scope, seatId }));
        setFailed(null);
      },
      (error: unknown) => !cancelled && setFailed(error instanceof Error ? error.message : "Gespräche konnten nicht geladen werden."),
    );
    return () => {
      cancelled = true;
    };
  }, [agentId, scope, seatId, pulse, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { threads, failed, reload };
}

/**
 * One conversation, loaded. While the next one loads, the one before stays in sight (`current` says it is not the one
 * asked for), so switching does not flash an empty panel.
 */
export function useChatView(threadId: string | null) {
  const [loaded, setLoaded] = useState<{ id: string; view: ChatView } | null>(null);
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);

  useEffect(() => {
    if (!threadId) return;
    let cancelled = false;
    loadChat(threadId).then(
      (view) => !cancelled && setLoaded({ id: threadId, view }),
      (error: unknown) => !cancelled && setFailed({ id: threadId, message: error instanceof Error ? error.message : "Gespräch konnte nicht geladen werden." }),
    );
    return () => {
      cancelled = true;
    };
  }, [threadId]);

  const refresh = useCallback(() => {
    if (!threadId) return;
    loadChat(threadId).then(
      (view) => setLoaded({ id: threadId, view }),
      () => toast.error("Verlauf konnte nicht neu geladen werden."),
    );
  }, [threadId]);

  return {
    view: loaded?.view ?? null,
    current: loaded !== null && loaded.id === threadId,
    failed: failed && failed.id === threadId ? failed.message : null,
    refresh,
  };
}
