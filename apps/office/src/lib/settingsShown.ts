"use client";

import { useSyncExternalStore } from "react";

/**
 * Whether the settings lie over the office: from when they open until their closing begins. The address says so only
 * once the way back has loaded; what lies beneath comes back as the settings go, not after.
 */
let shown = false;
const listeners = new Set<() => void>();

export function showSettings(next: boolean): void {
  if (shown === next) return;
  shown = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSettingsShown(): boolean {
  return useSyncExternalStore(subscribe, () => shown, () => false);
}
