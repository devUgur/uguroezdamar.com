"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_PREFS, parsePrefs, type StagePrefs } from "./stagePrefs";

const STORAGE_KEY = "office-stage";

/** Null until the stored values are read: nothing is mounted with the defaults first. */
export function useStagePrefs(): [StagePrefs | null, (change: Partial<StagePrefs>) => void] {
  const [prefs, setPrefs] = useState<StagePrefs | null>(null);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* storage may be blocked */
    }
    setPrefs(parsePrefs(stored));
  }, []);

  const change = useCallback((patch: Partial<StagePrefs>) => {
    setPrefs((current) => {
      const next = { ...(current ?? DEFAULT_PREFS), ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* storage may be blocked */
      }
      return next;
    });
  }, []);

  return [prefs, change];
}
