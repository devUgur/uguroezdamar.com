"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { DEFAULT_PREFS, parsePrefs, type StagePrefs } from "./stagePrefs";

const STORAGE_KEY = "office-stage";

const listeners = new Set<() => void>();
/** What is stored; read once, then kept here, so a blocked storage still remembers for this visit. */
let stored: string | null | undefined;

function read(): string {
  if (stored === undefined) {
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      stored = null;
    }
  }
  return stored ?? "";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Null until the stored values are read: nothing is mounted with the defaults first. The office and its settings read
 * the same choice; a change in one shows in the other.
 */
export function useStagePrefs(): [StagePrefs | null, (change: Partial<StagePrefs>) => void] {
  const value = useSyncExternalStore<string | null>(subscribe, read, () => null);
  const prefs = useMemo(() => (value === null ? null : parsePrefs(value || null)), [value]);

  const change = useCallback((patch: Partial<StagePrefs>) => {
    stored = JSON.stringify({ ...DEFAULT_PREFS, ...parsePrefs(read() || null), ...patch });
    try {
      localStorage.setItem(STORAGE_KEY, stored);
    } catch {
      /* storage may be blocked */
    }
    for (const listener of listeners) listener();
  }, []);

  return [prefs, change];
}
