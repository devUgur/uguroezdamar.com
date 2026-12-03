"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { MODES, type Mode, type Rect } from "./geometry";

/** Where one put a window: its own rectangle (null: where it opens by default) and how it fills the stage. */
export interface Placement {
  rect: Rect | null;
  mode: Mode;
}

export const DEFAULT_PLACEMENT: Placement = { rect: null, mode: "normal" };

const STORAGE_KEY = "office-windows";
const ID = /^[a-z-]{1,30}$/;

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

function isRect(value: unknown): value is Rect {
  if (!value || typeof value !== "object") return false;
  const { x, y, w, h } = value as Record<string, unknown>;
  return [x, y, w, h].every((part) => typeof part === "number" && Number.isFinite(part) && Math.abs(part) < 20_000) && (w as number) > 0 && (h as number) > 0;
}

/** Whatever is stored, the result is valid: a broken entry falls back to the default of its window. */
export function parsePlacements(value: string | null): Record<string, Placement> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value || "{}");
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const result: Record<string, Placement> = {};
  for (const [id, entry] of Object.entries(parsed)) {
    if (!ID.test(id) || !entry || typeof entry !== "object") continue;
    const { rect, mode } = entry as Record<string, unknown>;
    result[id] = { rect: isRect(rect) ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) } : null, mode: MODES.find((option) => option === mode) ?? "normal" };
  }
  return result;
}

/**
 * Where one put this window, kept in this browser. Null until the stored value is read: no window opens at the default
 * first and jumps.
 */
export function usePlacement(id: string): [Placement | null, (change: Partial<Placement> | null) => void] {
  const value = useSyncExternalStore<string | null>(subscribe, read, () => null);
  const placement = useMemo(() => (value === null ? null : (parsePlacements(value)[id] ?? DEFAULT_PLACEMENT)), [value, id]);

  /** Null forgets the window: it opens where it opened at first. */
  const change = useCallback(
    (patch: Partial<Placement> | null) => {
      const all = parsePlacements(read());
      if (patch) all[id] = { ...DEFAULT_PLACEMENT, ...all[id], ...patch };
      else delete all[id];
      stored = JSON.stringify(all);
      try {
        localStorage.setItem(STORAGE_KEY, stored);
      } catch {
        /* storage may be blocked */
      }
      for (const listener of listeners) listener();
    },
    [id],
  );

  return [placement, change];
}
