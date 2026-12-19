"use client";

import { useCallback, useRef, useState } from "react";
import type { AgentEvent } from "../../types";
import { doingAfter, writingNow, type Doing } from "./doing";

const NOTHING: Readonly<Record<string, Doing>> = {};

/** What everybody does at this moment, fed by the office's live events (`push`) and by text being written (`write`). */
export function useDoing() {
  const [doing, setDoing] = useState(NOTHING);
  const store = useRef(NOTHING);
  const commit = useCallback((next: Readonly<Record<string, Doing>>) => {
    if (next === store.current) return;
    store.current = next;
    setDoing(next);
  }, []);
  const push = useCallback((event: AgentEvent, speaker: string | null | undefined = event.agentId) => {
    if (speaker) commit(doingAfter(store.current, event, speaker, Date.now()));
  }, [commit]);
  const write = useCallback((speaker: string, threadId?: string) => commit(writingNow(store.current, speaker, threadId ?? null, Date.now())), [commit]);
  return { doing, push, write };
}
