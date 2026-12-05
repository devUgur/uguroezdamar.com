"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SentTo } from "../../types";
import { useLiveFeed } from "../stream/feed";
import { Conversation, SILENT, type TalkState } from "./conversation";
import { Listener } from "./listener";
import { setTalkPresence } from "./presence";
import { Speaker } from "./speaker";

export type { TalkPhase } from "./conversation";

export interface Talk extends TalkState {
  /** Null until known; false where the browser cannot listen or speak, or nothing comes in live. */
  supported: boolean | null;
  start: () => void;
  stop: () => void;
  /** Cuts the partner off; it is the owner's turn. */
  interrupt: () => void;
}

interface Options {
  /** The person of the office to talk with; null: nobody can be talked with now. */
  partner: string | null;
  /** Sends what the owner said, as the input would; null or not ok: it did not arrive. */
  send: (text: string) => Promise<SentTo | null>;
  onError: (message: string) => void;
}

interface ScreenLock {
  release: () => Promise<void>;
}

const language = () => document.documentElement.lang || "de-DE";

/**
 * The spoken conversation of the office's input (see `Conversation`), with the browser's own ears and voice: its
 * speech recognition and its speech synthesis, the voice without a provider of ADR 0060. The answer comes over the
 * office's one live connection. The conversation ends with Esc, with another recipient, and when the page is put away:
 * no microphone stays open behind the owner's back.
 */
export function useTalk({ partner, send, onError }: Options): Talk {
  const feed = useLiveFeed();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<TalkState>(SILENT);
  const latest = useRef({ send, onError });
  latest.current = { send, onError };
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
      send: (text) => latest.current.send(text),
      onError: (message) => latest.current.onError(message),
      onChange: (next) => {
        setState(next);
        setTalkPresence(next.phase === "off" ? null : { partner, part: next.phase === "speaking" ? "talk" : "listen" });
      },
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

  // The screen stays on while the conversation lasts.
  useEffect(() => {
    if (!active) return;
    let lock: ScreenLock | null = null;
    let over = false;
    const wake = navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<ScreenLock> } };
    void wake.wakeLock?.request("screen").then(
      (held) => {
        if (over) void held.release();
        else lock = held;
      },
      () => undefined,
    );
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") stop();
    };
    const away = () => {
      if (document.hidden) stop();
    };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", away);
    return () => {
      over = true;
      void lock?.release();
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", away);
    };
  }, [active, stop]);

  return { ...state, supported, start, stop, interrupt };
}
