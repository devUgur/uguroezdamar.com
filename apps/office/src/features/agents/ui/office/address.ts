"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { closeSettings, rememberPlace } from "@/src/lib/place";

const listeners = new Set<() => void>();
/** The office's own query. The settings have addresses of their own; the office beneath them keeps this one. */
let office = "";
/** The settings are on their way out: what comes after them is shown already. */
let leaving = false;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

const inSettings = () => window.location.pathname.startsWith("/settings");

/** The query without the menu that lay over the world: the settings take its place. */
function withoutMenu(search: string): string {
  const query = new URLSearchParams(search);
  query.delete("view");
  query.delete("thread");
  const rest = query.toString();
  return rest ? `?${rest}` : "";
}

function officeNow(): string {
  if (!inSettings()) {
    office = window.location.search;
    leaving = false;
    // Closing the settings leads back here.
    rememberPlace(`${window.location.pathname}${office}`);
  }
  return office;
}

function officeBeneath(): string {
  return leaving ? office : withoutMenu(office);
}

interface How {
  /** No step in the history. */
  replace?: boolean;
  /** What changes needs the office itself: the settings close for it. */
  leave?: boolean;
}

/**
 * Changes the query without a server request. Whoever reads it with useAddressValue follows at once: Next.js syncs
 * useSearchParams as a transition, which beside a running 3D scene comes a second too late for a click.
 */
export function changeAddress(change: (query: URLSearchParams) => void, { replace = false, leave = false }: How = {}): void {
  if (inSettings()) {
    const query = new URLSearchParams(withoutMenu(office));
    change(query);
    const next = query.toString();
    office = next ? `?${next}` : "";
    rememberPlace(`/${office}`);
    if (leave) {
      leaving = true;
      closeSettings();
    }
  } else {
    const url = new URL(window.location.href);
    change(url.searchParams);
    const next = `${url.pathname}${url.search}`;
    if (next === `${window.location.pathname}${window.location.search}`) return;
    if (replace) window.history.replaceState(null, "", next);
    else window.history.pushState(null, "", next);
  }
  for (const listener of listeners) listener();
}

/**
 * One value of the office's query. Whoever reads it renders only when this value changes; that is why nobody reads the
 * whole query. The server knows none: the first paint is the company level.
 */
export function useAddressValue(name: string): string | null {
  const away = usePathname().startsWith("/settings");
  const read = () => new URLSearchParams(away ? officeBeneath() : officeNow()).get(name);
  return useSyncExternalStore(subscribe, read, () => null);
}
