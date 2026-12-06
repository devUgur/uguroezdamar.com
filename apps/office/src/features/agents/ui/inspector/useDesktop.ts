"use client";

import { useSyncExternalStore } from "react";

/** Tailwind's lg: from here the inspector is a column beside the world, below it a sheet. */
const QUERY = "(min-width: 64rem)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** Whether there is room for the column. Null on the server and during hydration: nothing is mounted twice. */
export function useDesktop(): boolean | null {
  return useSyncExternalStore<boolean | null>(subscribe, () => window.matchMedia(QUERY).matches, () => null);
}
