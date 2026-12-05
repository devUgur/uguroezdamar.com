"use client";

import { useEffect } from "react";
import type { SentTo } from "../../types";
import type { TalkOver, TalkVoice } from "../hud/stagePrefs";
import type { TalkState } from "./conversation";
import type { VoiceSession } from "./duplex/call";
import { setTalkPresence } from "./presence";
import { useBrowserTalk } from "./useBrowserTalk";
import { useVoiceTalk } from "./useVoiceTalk";

export type { TalkPhase } from "./conversation";

/** What either way of talking offers the input. */
export interface TalkEngine extends TalkState {
  /** Null until known; false where this browser cannot hold such a conversation. */
  supported: boolean | null;
  start: () => void;
  stop: () => void;
  /** Cuts the partner off; it is the owner's turn. */
  interrupt: () => void;
}

export interface Talk extends TalkEngine {
  /**
   * human: a speech model with a human voice, both sides speak at once; it only talks.
   * browser: the agent itself answers, with its tools, read aloud by the device's voice.
   */
  voice: TalkVoice;
}

interface Options {
  /** The person of the office to talk with; null: nobody can be talked with now. */
  partner: string | null;
  /** Which voice the owner chose (Settings → Darstellung); undefined until the choice is read. */
  voice?: TalkVoice;
  /** Human voice: asks the agent API for a conversation with the partner. */
  session: (partner: string) => Promise<VoiceSession | { error: string }>;
  /** Browser voice: sends what the owner said, as the input would. */
  send: (text: string) => Promise<SentTo | null>;
  onError: (message: string) => void;
  talkOver?: TalkOver;
}

interface ScreenLock {
  release: () => Promise<void>;
}

/** While a conversation lasts the screen stays on; Esc ends it, and so does putting the page away: no microphone stays open behind the owner's back. */
function useTalkGuard(active: boolean, stop: () => void): void {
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
}

/**
 * The spoken conversation of the office's input, in the voice the owner chose. Both ways are kept ready and one is
 * used; neither opens a microphone before the owner starts. Choosing the other voice ends a running conversation.
 */
export function useTalk({ partner, voice = "human", session, send, onError, talkOver }: Options): Talk {
  const human = useVoiceTalk({ partner, session, onError });
  const browser = useBrowserTalk({ partner, send, onError, talkOver });
  const engine = voice === "human" ? human : browser;
  const other = voice === "human" ? browser : human;
  const { phase, stop } = engine;
  const { phase: otherPhase, stop: stopOther } = other;
  const active = phase !== "off";

  useEffect(() => {
    if (otherPhase !== "off") stopOther();
  }, [otherPhase, stopOther]);

  useEffect(() => setTalkPresence(partner && active ? { partner, part: phase === "speaking" ? "talk" : "listen" } : null), [partner, active, phase]);
  useEffect(() => () => setTalkPresence(null), []);

  useTalkGuard(active, stop);

  return { ...engine, voice };
}
