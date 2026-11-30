"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

/**
 * Changes the query without a server request. Whoever reads it with useAddress follows at once: Next.js syncs
 * useSearchParams as a transition, which beside a running 3D scene comes a second too late for a click.
 */
export function changeAddress(change: (query: URLSearchParams) => void, replace = false): void {
  const url = new URL(window.location.href);
  change(url.searchParams);
  const next = `${url.pathname}${url.search}`;
  if (next === `${window.location.pathname}${window.location.search}`) return;
  if (replace) window.history.replaceState(null, "", next);
  else window.history.pushState(null, "", next);
  for (const listener of listeners) listener();
}

/** The query of the address: as the server saw it during hydration, then as it is. */
export function useAddress(): URLSearchParams {
  const params = useSearchParams().toString();
  const query = useSyncExternalStore(subscribe, () => window.location.search, () => null) ?? params;
  return useMemo(() => new URLSearchParams(query), [query]);
}
