"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SentTo } from "../../types";
import type { TalkOver } from "../hud/stagePrefs";
import { useLiveFeed } from "../stream/feed";
import { Conversation, SILENT, type SpokenTurn, type TalkState } from "./conversation";
import { fillersOf } from "./fillers";
import { Listener } from "./listener";
import { Speaker } from "./speaker";
import type { TalkEngine } from "./useTalk";

interface Options {
  /** The person of the office to talk with; null: nobody can be talked with now. */
  partner: string | null;
  /** Sends what the owner said, as the input would; null or not ok: it did not arrive. */
  send: (text: string, turn: SpokenTurn) => Promise<SentTo | null>;
  onError: (message: string) => void;
  /** The owner may speak into the partner's words (Settings → Darstellung); undefined: as the device suggests. */
  talkOver?: TalkOver;
}

const language = () => document.documentElement.lang || "de-DE";

/** Whether the ears stay open while the partner speaks: as chosen, else only where a mouse says it is a computer. */
export function overhears(talkOver: TalkOver | undefined, coarse: boolean): boolean {
  return talkOver === "on" || (talkOver !== "off" && !coarse);
}

/**
 * The spoken conversation with the agent itself (see `Conversation`), with the browser's own ears and voice: its
 * speech recognition and its speech synthesis, the voice without a provider of ADR 0060. What is said goes the way a
 * typed message goes, so the partner has its tools and its memory; the answer comes over the office's one live
 * connection and is read aloud.
 */
export function useBrowserTalk({ partner, send, onError, talkOver }: Options): TalkEngine {
  const feed = useLiveFeed();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<TalkState>(SILENT);
  const latest = useRef({ send, onError, talkOver });
  latest.current = { send, onError, talkOver };
  const conversation = useRef<Conversation | null>(null);
  const active = state.phase !== "off";

  useEffect(() => setSupported(Boolean(feed) && Listener.supported() && Speaker.supported()), [feed]);

  // A conversation is with one person: another recipient ends it.
  useEffect(() => {
    if (!partner) return;
    const talk = new Conversation({
      partner,
      ears: (handlers) => new Listener(handlers, language),
      mouth: (handlers) => new Speaker(handlers, language),
      send: (text, turn) => latest.current.send(text, turn),
      fillers: () => fillersOf(language().slice(0, 2).toLowerCase()),
      onError: (message) => latest.current.onError(message),
      overhears: () => overhears(latest.current.talkOver, window.matchMedia?.("(pointer: coarse)").matches ?? false),
      onChange: setState,
    });
    conversation.current = talk;
    return () => {
      talk.stop();
      conversation.current = null;
    };
  }, [partner]);

  const start = useCallback(() => conversation.current?.start(), []);
  const stop = useCallback(() => conversation.current?.stop(), []);
  const interrupt = useCallback(() => conversation.current?.interrupt(), []);

  useEffect(() => {
    if (!feed || !active) return;
    return feed.subscribe({
      onDelta: (delta, speaker) => conversation.current?.wrote(delta.text, speaker, delta.threadId),
      onEvent: (event, speaker) => conversation.current?.happened(event.type, event.data ?? {}, speaker ?? event.agentId ?? null, event.threadId),
    });
  }, [feed, active]);

  return { ...state, supported, start, stop, interrupt };
}
