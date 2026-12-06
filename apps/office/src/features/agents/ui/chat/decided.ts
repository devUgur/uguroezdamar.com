"use client";

import { useSyncExternalStore } from "react";

/**
 * The choices under an answer that Ugur has made (flow-plan K4). Saying an option adds his message, and the choice goes
 * by itself; an option the platform starts adds nothing to the conversation, so without this note its card stayed as
 * if nothing had happened. Kept in this browser, the newest few hundred.
 */
const STORAGE_KEY = "office-choices";
const MOST = 300;

const listeners = new Set<() => void>();
let known: Map<string, string> | null = null;

function isPair(value: unknown): value is [string, string] {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && typeof value[1] === "string";
}

function read(): Map<string, string> {
  if (known) return known;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    known = new Map(Array.isArray(parsed) ? parsed.filter(isPair) : []);
  } catch {
    known = new Map();
  }
  return known;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * One answer of one conversation: by the time of its event, which the chat and the Verlauf both know; an answer whose
 * event is gone by its length.
 */
export function choiceKey(threadId: string, at: number | undefined, text: string): string {
  return at ? `${threadId}:${at}` : `${threadId}:~${text.length}`;
}

/** Notes what was picked under that answer. */
export function decide(key: string, label: string): void {
  const next = new Map(read());
  next.delete(key);
  next.set(key, label);
  known = new Map([...next].slice(-MOST));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...known]));
  } catch {
    /* storage may be blocked: it is remembered for this visit */
  }
  for (const listener of listeners) listener();
}

/** What was picked under that answer, or null. */
export function useDecided(key: string | null): string | null {
  return useSyncExternalStore(
    subscribe,
    () => (key ? (read().get(key) ?? null) : null),
    () => null,
  );
}

const EMPTY: ReadonlyMap<string, string> = new Map();

/** Every choice made: for the Verlauf, which asks for many answers at once. */
export function useDecisions(): ReadonlyMap<string, string> {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}
