"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SILENT, type TalkState } from "./conversation";
import { BrowserAudio } from "./duplex/audio";
import { VoiceCall, type CallSocket, type VoiceSession } from "./duplex/call";
import type { TalkEngine } from "./useTalk";

interface Options {
  /** The person of the office to talk with; null: nobody can be talked with now. */
  partner: string | null;
  /** Asks the agent API for a conversation with the partner; an `error` says why there is none. */
  session: (partner: string) => Promise<VoiceSession | { error: string }>;
  onError: (message: string) => void;
}

/** The browser's socket behind the few things a call needs of it. */
function openSocket(url: string): CallSocket {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  const call: CallSocket = {
    get bufferedAmount() {
      return socket.bufferedAmount;
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => socket.send(data),
    close: () => socket.close(),
  };
  socket.onopen = () => call.onopen?.();
  socket.onmessage = (event) => call.onmessage?.({ data: event.data });
  socket.onclose = () => call.onclose?.();
  socket.onerror = () => call.onerror?.();
  return call;
}

const nothing = () => undefined;

/**
 * The spoken conversation with a human voice (see `VoiceCall`): microphone and loudspeaker stay open, both sides can
 * speak at once, and the partner falls silent by itself when the owner talks into it. The voice is a speech model on
 * the platform's own GPU; it knows what its card says about the person of the office and has none of their tools.
 */
export function useVoiceTalk({ partner, session, onError }: Options): TalkEngine {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<TalkState>(SILENT);
  const latest = useRef({ session, onError });
  latest.current = { session, onError };
  const call = useRef<VoiceCall | null>(null);

  useEffect(() => setSupported(BrowserAudio.supported()), []);

  // A conversation is with one person: another recipient ends it.
  useEffect(() => {
    if (!partner) return;
    const talk = new VoiceCall({
      audio: () => new BrowserAudio(),
      socket: openSocket,
      session: () => latest.current.session(partner),
      onError: (message) => latest.current.onError(message),
      onChange: setState,
    });
    call.current = talk;
    return () => {
      talk.stop();
      call.current = null;
    };
  }, [partner]);

  const start = useCallback(() => call.current?.start(), []);
  const stop = useCallback(() => call.current?.stop(), []);

  return { ...state, supported, start, stop, interrupt: nothing };
}
