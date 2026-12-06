"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SentTo } from "../../types";
import type { TalkOver } from "../hud/stagePrefs";
import { useLiveFeed } from "../stream/feed";
import { Conversation, SILENT, type SpokenTurn, type TalkState } from "./conversation";
import { BrowserAudio, type AudioTuning } from "./duplex/audio";
import type { VoiceSession } from "./duplex/call";
import { SpeechLine } from "./duplex/line";
import { VOICE_FRAME_SAMPLES, VOICE_RATE } from "./duplex/protocol";
import { fillersOf, phrasesOf } from "./fillers";
import { openSocket } from "./duplex/socket";
import type { TalkEngine } from "./useTalk";

interface Options {
  /** The person of the office to talk with; null: nobody can be talked with now. */
  partner: string | null;
  /** Asks the agent API for ears and a voice for a conversation with the partner; an `error` says why there are none. */
  session: (partner: string) => Promise<VoiceSession | { error: string }>;
  /** Sends what the owner said, as the input would; null or not ok: it did not arrive. */
  send: (text: string, turn: SpokenTurn) => Promise<SentTo | null>;
  onError: (message: string) => void;
  /** "off": nobody listens while the partner speaks; the owner interrupts with the button. */
  talkOver?: TalkOver;
  /** The language of the conversation, for the small things said while the partner works. */
  language?: string;
}

/**
 * Short microphone frames, so the service hears within a few hundredths of a second that the owner speaks; playing
 * begins after a tenth of a second, and nothing is dropped as lag: the service sends a sentence as fast as it is said.
 */
const AUDIO: AudioTuning = { frameSamples: VOICE_FRAME_SAMPLES / 2, startSamples: VOICE_RATE / 10, mostSamples: 12 * VOICE_FRAME_SAMPLES };

/**
 * The spoken conversation with the agent itself in a human voice (see `Conversation` and `SpeechLine`). What the
 * owner says goes the way a typed message goes, so the partner has its tools and its memory, and the answer comes over
 * the office's one live connection. Only the listening and the speaking are done elsewhere: by speech recognition and
 * speech synthesis on the platform's own GPU, which hear the owner while the partner speaks.
 */
export function useAgentTalk({ partner, session, send, onError, talkOver, language = "de" }: Options): TalkEngine {
  const feed = useLiveFeed();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<TalkState>(SILENT);
  const latest = useRef({ session, send, onError, talkOver, language });
  latest.current = { session, send, onError, talkOver, language };
  const conversation = useRef<Conversation | null>(null);
  const active = state.phase !== "off";

  useEffect(() => setSupported(Boolean(feed) && BrowserAudio.supported()), [feed]);

  // A conversation is with one person: another recipient ends it.
  useEffect(() => {
    if (!partner) return;
    const line = new SpeechLine({
      audio: () => new BrowserAudio(AUDIO),
      socket: openSocket,
      session: () => latest.current.session(partner),
      prepare: () => {
        const fillers = fillersOf(latest.current.language);
        return fillers ? phrasesOf(fillers) : [];
      },
      onLost: (message) => {
        conversation.current?.stop();
        latest.current.onError(message);
      },
    });
    const talk = new Conversation({
      partner,
      ears: (handlers) => line.ears(handlers),
      mouth: (handlers) => line.mouth(handlers),
      wake: () => line.open(),
      rest: () => line.close(),
      send: (text, turn) => latest.current.send(text, turn),
      fillers: () => fillersOf(latest.current.language),
      onError: (message) => latest.current.onError(message),
      overhears: () => latest.current.talkOver !== "off",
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
