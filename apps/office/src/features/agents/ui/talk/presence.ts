"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type { OfficeSimulation } from "../../world/simulation";

/** What the owner's partner in a spoken conversation does at this moment. */
export type TalkPart = "talk" | "listen";

export interface TalkPresence {
  /** The person of the office the owner talks with. */
  partner: string;
  part: TalkPart;
}

/**
 * Who the owner talks with, for everything that shows it: the input knows it, the world draws it. One conversation at
 * a time in one browser, so one value is enough.
 */
let presence: TalkPresence | null = null;
const listeners = new Set<() => void>();

export function setTalkPresence(next: TalkPresence | null): void {
  if (next?.partner === presence?.partner && next?.part === presence?.part) return;
  presence = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const current = () => presence;
const nobody = () => null;

export function useTalkPresence(): TalkPresence | null {
  return useSyncExternalStore(subscribe, current, nobody);
}

/**
 * The figure of the partner talks and listens in the world for as long as the conversation lasts. `onBegin` is told
 * once who it is with, so the office can choose them and look at them.
 */
export function useTalkInWorld(simulation: OfficeSimulation | null, onBegin?: (partner: string) => void): void {
  const talk = useTalkPresence();
  const partner = talk?.partner ?? null;
  const part = talk?.part ?? null;
  const begin = useRef(onBegin);
  begin.current = onBegin;
  useEffect(() => {
    if (partner) begin.current?.(partner);
  }, [partner]);
  useEffect(() => {
    if (!simulation || !partner || !part) return;
    simulation.converse(partner, part);
    return () => simulation.converse(partner, null);
  }, [simulation, partner, part]);
}
