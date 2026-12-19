"use client";

import { useCallback, useEffect, useState } from "react";
import { loadActivity } from "../../actions";
import type { AgentEvent } from "../../types";
import { endsWriting } from "../bubbles/bubbles";
import { useLiveFeed } from "./feed";
import { mergeEvents } from "./runs";

const PAGE = 200;

export interface ActivityOf {
  /** One agent at every seat. */
  agentId?: string;
  /** One workplace … */
  seatId?: string;
  /** … and who sits there, to recognise live events. */
  personId?: string;
  /** The office's project: only its work. Null or missing: the company level, everything. */
  projectId?: string | null;
}

/**
 * The history of everybody, one agent or one workplace, in the office's project or the whole company: a stored page,
 * live from there on, older pages on request. Another project is another history: whoever shows it mounts it anew
 * (a key), so nothing of the one before stays.
 */
export function useActivity({ agentId, seatId, personId, projectId = null }: ActivityOf) {
  const feed = useLiveFeed();
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [more, setMore] = useState(false);
  /** Text being written, by conversation. */
  const [writing, setWriting] = useState<Readonly<Record<string, string>>>({});

  useEffect(() => {
    let cancelled = false;
    loadActivity({ agentId, seatId, projectId }).then(
      (page) => {
        if (cancelled) return;
        setEvents((live) => mergeEvents(page, live));
        setMore(page.length >= PAGE);
        setStatus("ready");
      },
      () => !cancelled && setStatus("failed"),
    );
    return () => {
      cancelled = true;
    };
  }, [agentId, seatId, projectId]);

  useEffect(
    () =>
      feed?.subscribe({
        onEvent: (event, speaker) => {
          // The autopilot works for a project, not as anyone: only everybody's history shows it.
          const autopilot = event.type === "autopilot" && !agentId && !seatId;
          if ((!event.agentId && !autopilot) || (agentId && event.agentId !== agentId) || (personId && speaker !== personId) || (projectId && event.projectId !== projectId)) return;
          setEvents((known) => mergeEvents(known, [event]));
          const { threadId } = event;
          if (threadId && endsWriting(event.type, event.data ?? {})) setWriting((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== threadId)));
        },
        onDelta: (delta, speaker) => {
          const { threadId } = delta;
          if (!threadId || (agentId && delta.agentId !== agentId) || (personId && speaker !== personId)) return;
          setWriting((current) => ({ ...current, [threadId]: (delta.reset ? "" : (current[threadId] ?? "")) + delta.text }));
        },
        // Whatever came while the socket was down is in the newest stored page.
        onResync: () => {
          loadActivity({ agentId, seatId, projectId }).then(
            (page) => setEvents((known) => mergeEvents(known, page)),
            (error: unknown) => console.error("activity catch-up failed", error),
          );
        },
      }),
    [feed, agentId, seatId, personId, projectId],
  );

  const loadOlder = useCallback(async () => {
    const first = events[0]?.id;
    if (!first) return;
    const page = await loadActivity({ agentId, seatId, projectId }, first);
    setEvents((known) => mergeEvents(page, known));
    setMore(page.length >= PAGE);
  }, [events, agentId, seatId, projectId]);

  return { events, writing, status, more, loadOlder };
}
