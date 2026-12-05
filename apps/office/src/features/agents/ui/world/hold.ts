"use client";

import { useSyncExternalStore } from "react";

/**
 * Who holds the world still. The scene draws in every frame on the main thread; while something covers it entirely, or
 * a finger drags a drawer over it, that work only takes frames from what moves on top. Each reason holds on its own, so
 * one letting go does not wake what another still covers. Outside of React: holding renders nothing but the loop.
 */
const reasons = new Set<string>();
const listeners = new Set<() => void>();

export function holdWorld(reason: string, held: boolean): void {
  if (reasons.has(reason) === held) return;
  if (held) reasons.add(reason);
  else reasons.delete(reason);
  for (const listener of listeners) listener();
}

/** Held from the press until the pointer is let go, wherever that happens: a drawer captures it on every press. */
export function holdWhilePressed(reason: string): void {
  holdWorld(reason, true);
  const release = () => {
    holdWorld(reason, false);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
  };
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useWorldHeld(): boolean {
  return useSyncExternalStore(subscribe, () => reasons.size > 0, () => false);
}
