"use client";

import { useCallback, useEffect, useRef } from "react";
import type { SentTo } from "../../types";
import type { TalkOver, TalkVoice } from "../hud/stagePrefs";
import type { SpokenTurn, TalkState } from "./conversation";
import type { VoiceSession } from "./duplex/call";
import { setTalkPresence } from "./presence";
import { useAgentTalk } from "./useAgentTalk";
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
   * agent: the agent itself answers, with its tools, in a human voice; the owner can speak into it.
   * chat: a speech model with a human voice, both sides speak at once; it only talks.
   * browser: the agent itself answers, heard and read aloud by the device.
   */
  voice: TalkVoice;
}

interface Options {
  /** The person of the office to talk with; null: nobody can be talked with now. */
  partner: string | null;
  /** Which voice the owner chose (Settings → Darstellung); undefined until the choice is read. */
  voice?: TalkVoice;
  /** The human voices: asks the agent API for a conversation with the partner, in one of its two lanes. */
  session: (partner: string, lane: "chat" | "agent") => Promise<VoiceSession | { error: string }>;
  /** Where the agent itself answers: sends what the owner said, as the input would, marked as spoken. */
  send: (text: string, turn: SpokenTurn) => Promise<SentTo | null>;
  onError: (message: string) => void;
  talkOver?: TalkOver;
  /** The language of the human voices. */
  language?: string;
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
 * The spoken conversation of the office's input, in the voice the owner chose. All ways are kept ready and one is
 * used; none opens a microphone before the owner starts. Choosing another voice ends a running conversation.
 */
export function useTalk({ partner, voice = "agent", session, send, onError, talkOver, language }: Options): Talk {
  const latest = useRef(session);
  latest.current = session;
  const asAgent = useCallback((to: string) => latest.current(to, "agent"), []);
  const asChat = useCallback((to: string) => latest.current(to, "chat"), []);
  const agent = useAgentTalk({ partner, session: asAgent, send, onError, talkOver, language });
  const chat = useVoiceTalk({ partner, session: asChat, onError });
  const browser = useBrowserTalk({ partner, send, onError, talkOver });
  const engine = voice === "agent" ? agent : voice === "chat" ? chat : browser;
  const { phase, stop } = engine;
  const active = phase !== "off";
  const { phase: agentPhase, stop: stopAgent } = agent;
  const { phase: chatPhase, stop: stopChat } = chat;
  const { phase: browserPhase, stop: stopBrowser } = browser;

  useEffect(() => {
    if (voice !== "agent" && agentPhase !== "off") stopAgent();
    if (voice !== "chat" && chatPhase !== "off") stopChat();
    if (voice !== "browser" && browserPhase !== "off") stopBrowser();
  }, [voice, agentPhase, chatPhase, browserPhase, stopAgent, stopChat, stopBrowser]);

  useEffect(() => setTalkPresence(partner && active ? { partner, part: phase === "speaking" ? "talk" : "listen" } : null), [partner, active, phase]);
  useEffect(() => () => setTalkPresence(null), []);

  useTalkGuard(active, stop);

  return { ...engine, voice };
}
