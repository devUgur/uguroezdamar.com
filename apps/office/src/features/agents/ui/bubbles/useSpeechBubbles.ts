"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent } from "../../types";
import { advance, BUBBLE_LONG_PARTS, BUBBLE_PARTS, bubblesOf, endsWriting, enqueue, passes, WRITING_STALE_MS, WRITTEN_SHOWN, type BubbleFilter, type BubbleState, type Writing } from "./bubbles";

/** How often the bubbles move on while any are shown or waiting. */
const TICK_MS = 250;
/** Of a text still being written only the end is kept. */
const KEPT_CHARS = 4_000;
/** A text that was read while it was written is split whole: its end stays where it was read. */
const ALL_PARTS = 200;

function without(writing: Writing, gone: (person: string, at: number) => boolean): Writing {
  const kept = Object.entries(writing).filter(([person, { at }]) => !gone(person, at));
  return kept.length === Object.keys(writing).length ? writing : Object.fromEntries(kept);
}

/**
 * The speech bubbles of every person, fed by the office's live events (`push`) and by the text being written (`write`).
 * Off, nothing is kept; a filter applies to what arrives, and the view filters again, so a changed filter takes effect
 * at once.
 */
export function useSpeechBubbles(filter: BubbleFilter | null, selected: string | null) {
  const [state, setState] = useState<BubbleState>({});
  const [writing, setWriting] = useState<Writing>({});
  const latest = useRef({ filter, selected });
  latest.current = { filter, selected };
  const ids = useRef(0);
  /** Text being written names its conversation, not its project: the events of the conversation do. */
  const projects = useRef(new Map<string, string | null>());
  /** Who is being read at this moment: what they wrote needs no second telling, bubble by bubble. */
  const writers = useRef(new Set<string>());

  const push = useCallback((event: AgentEvent, speaker: string | null | undefined = event.agentId) => {
    const { filter: current, selected: chosen } = latest.current;
    if (event.threadId && event.projectId !== undefined) projects.current.set(event.threadId, event.projectId || null);
    if (!current || !speaker) return;
    const ends = endsWriting(event.type, event.data ?? {});
    const read = ends && writers.current.delete(speaker);
    if (ends) setWriting((before) => without(before, (person) => person === speaker));
    const said = bubblesOf(event, () => (ids.current += 1), speaker, read ? ALL_PARTS : current.long ? BUBBLE_LONG_PARTS : BUBBLE_PARTS).filter((bubble) => passes(current, bubble.agentId, bubble.kind, chosen));
    if (!said.length) return;
    // Speech that was read as it came stays as it stood; only what is new keeps the beat.
    const settled = read && said.every((bubble) => bubble.kind === "speech");
    const bubbles = settled ? said.slice(-WRITTEN_SHOWN).map((bubble) => ({ ...bubble, settled })) : said;
    setState((before) => bubbles.reduce(enqueue, before));
  }, []);

  const write = useCallback((speaker: string, text: string, threadId?: string) => {
    const { filter: current, selected: chosen } = latest.current;
    if (!current || current.writing === false || !passes(current, speaker, "speech", chosen)) return;
    writers.current.add(speaker);
    setWriting((before) => ({ ...before, [speaker]: { text: ((before[speaker]?.text ?? "") + text).slice(-KEPT_CHARS), at: Date.now(), projectId: projects.current.get(threadId ?? "") ?? null } }));
  }, []);

  const enabled = filter !== null;
  useEffect(() => {
    if (enabled) return;
    setState({});
    setWriting({});
    writers.current.clear();
  }, [enabled]);

  const busy = Object.keys(state).length > 0 || Object.keys(writing).length > 0;
  useEffect(() => {
    if (!busy) return;
    setState((before) => advance(before, Date.now()));
    const timer = setInterval(() => {
      const now = Date.now();
      setState((before) => advance(before, now));
      setWriting((before) => without(before, (_person, at) => now - at > WRITING_STALE_MS));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [busy]);

  return { bubbles: state, writing, push, write };
}
