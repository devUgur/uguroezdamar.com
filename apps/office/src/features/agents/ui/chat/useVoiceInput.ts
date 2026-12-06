"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** The part of the Web Speech API used here; TypeScript's DOM types do not carry it everywhere. */
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionClass = new () => Recognition;

export function recognitionClass(): RecognitionClass | null {
  if (typeof window === "undefined") return null;
  const speech = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return speech.SpeechRecognition ?? speech.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  "not-allowed": "Mikrofon ist nicht erlaubt.",
  "service-not-allowed": "Spracherkennung ist in diesem Browser nicht erlaubt.",
  "no-speech": "Nichts gehört.",
  network: "Spracherkennung braucht eine Verbindung.",
};

interface VoiceInput {
  /** Null until known; false where the browser has no speech recognition (e.g. Firefox). */
  supported: boolean | null;
  listening: boolean;
  toggle: () => void;
}

/**
 * Dictation with the browser's own speech recognition, no library and no server of ours. `onText` gets the text so far
 * after every word: what was typed before, then what was said. In Chrome the audio goes to Google for recognition.
 */
export function useVoiceInput(current: string, onText: (text: string) => void, onError: (message: string) => void): VoiceInput {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const latest = useRef({ current, onText, onError });
  latest.current = { current, onText, onError };

  useEffect(() => {
    setSupported(recognitionClass() !== null);
    return () => recognition.current?.stop();
  }, []);

  const toggle = useCallback(() => {
    if (recognition.current) {
      recognition.current.stop();
      return;
    }
    const Speech = recognitionClass();
    if (!Speech) return;
    const before = latest.current.current.trimEnd();
    const next = new Speech();
    next.lang = document.documentElement.lang || "de-DE";
    next.continuous = true;
    next.interimResults = true;
    next.onresult = (event) => {
      let said = "";
      for (let index = 0; index < event.results.length; index += 1) said += event.results[index]?.[0]?.transcript ?? "";
      latest.current.onText([before, said.trim()].filter(Boolean).join(" "));
    };
    next.onerror = (event) => {
      if (event.error !== "aborted") latest.current.onError(ERRORS[event.error] ?? "Spracheingabe fehlgeschlagen.");
    };
    next.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    recognition.current = next;
    setListening(true);
    try {
      next.start();
    } catch {
      recognition.current = null;
      setListening(false);
    }
  }, []);

  return { supported, listening, toggle };
}
