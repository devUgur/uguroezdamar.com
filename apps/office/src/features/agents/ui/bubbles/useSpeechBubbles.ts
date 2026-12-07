"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent } from "../../types";
import { advance, bubblesOf, endsWriting, enqueue, partsOf, passes, sentences, settle, type Bubble, type BubbleFilter, type BubbleState } from "./bubbles";
import { beginsAnew, newVoice, release, speak, unsaid, VOICE_IDLE_MS, wordsOf, written, type Voice } from "./voice";

/** How often the bubbles move on. */
const TICK_MS = 250;
const NOTHING: BubbleState = {};

/**
 * The speech bubbles of every person, fed by the office's live events (`push`) and by the text being written (`write`).
 * Text is said while it is written, sentence by sentence, and not again when it is stored. Off, nothing is kept; a
 * filter applies to what arrives, and the view filters again, so a changed filter takes effect at once.
 */
export function useSpeechBubbles(filter: BubbleFilter | null, selected: string | null) {
  const [state, setState] = useState<BubbleState>(NOTHING);
  /** The same state, for whoever changes it between two draws: events, text and the beat all come from outside React. */
  const store = useRef<BubbleState>(NOTHING);
  const commit = useCallback((next: BubbleState) => {
    if (next === store.current) return;
    store.current = next;
    setState(next);
  }, []);
  const latest = useRef({ filter, selected });
  latest.current = { filter, selected };
  const ids = useRef(0);
  /** Text being written names its conversation, not its project: the events of the conversation do. */
  const projects = useRef(new Map<string, string | null>());
  /** What each person writes, or wrote last. */
  const voices = useRef(new Map<string, Voice>());

  /**
   * Says what `voice` has ready: the sentences that have ended, or all of it ("all": nobody goes on writing), and
   * `more` after it. "over": the text is stored or broken off, what is written next is another one.
   */
  const say = useCallback(
    (voice: Voice, how: "sentences" | "all" | "over" = "sentences", more = "") => {
      const { ready, rest } = release(voice.rest, how !== "sentences");
      const pieces = sentences(more ? `${ready}\n${more}` : ready);
      const line = (text: string): Bubble => ({ id: (ids.current += 1), agentId: voice.speaker, kind: "speech", tone: "speech", text, projectId: voice.projectId, threadId: voice.threadId ?? null });
      const said = speak(store.current, { ...voice, rest }, pieces, line, partsOf(latest.current.filter), Date.now());
      voices.current.set(voice.speaker, how === "over" ? { ...said.voice, open: null, closed: true } : said.voice);
      commit(said.state);
    },
    [commit],
  );

  const push = useCallback(
    (event: AgentEvent, speaker: string | null | undefined = event.agentId) => {
      const { filter: current, selected: chosen } = latest.current;
      if (event.threadId && event.projectId !== undefined) projects.current.set(event.threadId, event.projectId || null);
      if (!current || !speaker) return;
      const data = event.data ?? {};
      const voice = voices.current.get(speaker);
      const words = wordsOf(event.type, data);
      const missing = voice && words ? unsaid(voice.all, words) : null;
      if (voice && missing !== null) {
        // It was said while it was written: only what is still missing of it is added.
        say({ ...voice, all: words }, "over", passes(current, speaker, "speech", chosen) ? missing : "");
        return;
      }
      if (voice && !voice.closed && (endsWriting(event.type, data) || beginsAnew(event.type))) say(voice, "over");
      if (beginsAnew(event.type)) voices.current.delete(speaker);
      const said = bubblesOf(event, () => (ids.current += 1), speaker, partsOf(current)).filter((bubble) => passes(current, bubble.agentId, bubble.kind, chosen));
      // Words that come stored right away are known, too: the same text right after (the answer of a coder) is not said twice.
      if (words) voices.current.set(speaker, { ...newVoice(speaker, event.projectId, Date.now(), event.threadId ?? null), all: words, closed: true });
      if (said.length) commit(said.reduce(enqueue, store.current));
    },
    [commit, say],
  );

  const write = useCallback(
    (speaker: string, text: string, threadId?: string) => {
      const { filter: current, selected: chosen } = latest.current;
      if (!current || current.writing === false || !passes(current, speaker, "speech", chosen)) return;
      const now = Date.now();
      const before = voices.current.get(speaker);
      const voice = before && !before.closed ? before : newVoice(speaker, projects.current.get(threadId ?? "") ?? null, now, threadId ?? null);
      say(written(voice, text, now));
    },
    [say],
  );

  /** `person` stopped working: what it was doing goes (see `settle`). */
  const rest = useCallback((person: string) => commit(settle(store.current, person, Date.now())), [commit]);

  const enabled = filter !== null;
  useEffect(() => {
    if (!enabled) {
      voices.current.clear();
      commit(NOTHING);
      return;
    }
    const timer = setInterval(() => {
      const now = Date.now();
      // A sentence nobody ends (a lost connection, a pause) is said as far as it got.
      for (const voice of [...voices.current.values()]) if (!voice.closed && voice.rest.trim() && now - voice.at > VOICE_IDLE_MS) say(voice, "all");
      commit(advance(store.current, now));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [enabled, commit, say]);

  return { bubbles: state, push, write, rest };
}
