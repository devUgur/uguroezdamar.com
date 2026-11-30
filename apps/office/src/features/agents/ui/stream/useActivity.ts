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
}

/** The history of everybody, one agent or one workplace: a stored page, live from there on, older pages on request. */
export function useActivity({ agentId, seatId, personId }: ActivityOf) {
  const feed = useLiveFeed();
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [more, setMore] = useState(false);
  /** Text being written, by conversation. */
  const [writing, setWriting] = useState<Readonly<Record<string, string>>>({});

  useEffect(() => {
    let cancelled = false;
    loadActivity({ agentId, seatId }).then(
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
  }, [agentId, seatId]);

  useEffect(
    () =>
      feed?.subscribe({
        onEvent: (event, speaker) => {
          if (!event.agentId || (agentId && event.agentId !== agentId) || (personId && speaker !== personId)) return;
          setEvents((known) => mergeEvents(known, [event]));
          const { threadId } = event;
          if (threadId && endsWriting(event.type, event.data ?? {})) setWriting((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== threadId)));
        },
        onDelta: (delta, speaker) => {
          const { threadId } = delta;
          if (!threadId || (agentId && delta.agentId !== agentId) || (personId && speaker !== personId)) return;
          setWriting((current) => ({ ...current, [threadId]: (current[threadId] ?? "") + delta.text }));
        },
      }),
    [feed, agentId, personId],
  );

  const loadOlder = useCallback(async () => {
    const first = events[0]?.id;
    if (!first) return;
    const page = await loadActivity({ agentId, seatId }, first);
    setEvents((known) => mergeEvents(page, known));
    setMore(page.length >= PAGE);
  }, [events, agentId, seatId]);

  return { events, writing, status, more, loadOlder };
}
