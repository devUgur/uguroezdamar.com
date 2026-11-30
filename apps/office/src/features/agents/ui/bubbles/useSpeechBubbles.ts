"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent } from "../../types";
import { advance, bubbleOf, enqueue, passes, type BubbleFilter, type BubbleState } from "./bubbles";

/** How often the bubbles move on while any are shown or waiting. */
const TICK_MS = 250;

/**
 * The speech bubbles of every agent, fed by the office's live events (`push`). Off, nothing is kept; a filter applies
 * to what arrives, and the view filters again, so a changed filter takes effect at once.
 */
export function useSpeechBubbles(filter: BubbleFilter | null, selectedAgent: string | null) {
  const [state, setState] = useState<BubbleState>({});
  const latest = useRef({ filter, selectedAgent });
  latest.current = { filter, selectedAgent };
  const ids = useRef(0);

  const push = useCallback((event: AgentEvent) => {
    const { filter: current, selectedAgent: selected } = latest.current;
    if (!current) return;
    ids.current += 1;
    const bubble = bubbleOf(event, ids.current);
    if (!bubble || !passes(current, bubble.agentId, bubble.kind, selected)) return;
    setState((before) => enqueue(before, bubble));
  }, []);

  const enabled = filter !== null;
  useEffect(() => {
    if (!enabled) setState({});
  }, [enabled]);

  const busy = Object.keys(state).length > 0;
  useEffect(() => {
    if (!busy) return;
    setState((before) => advance(before, Date.now()));
    const timer = setInterval(() => setState((before) => advance(before, Date.now())), TICK_MS);
    return () => clearInterval(timer);
  }, [busy]);

  return { bubbles: state, push };
}
