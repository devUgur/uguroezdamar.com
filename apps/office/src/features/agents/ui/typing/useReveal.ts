"use client";

import { useEffect, useRef, useState } from "react";
import { carriedOver, carry, forget, revealed, speedFor, type Pace } from "./reveal";

const still = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

interface RevealOptions {
  /**
   * The same text may stand in another place of the page a moment later (live text becomes a stored message): this
   * place takes over where the other one was, and hands over in turn.
   */
  shared?: boolean;
  /** With nothing to take over the text is there at once, instead of being written from its first letter. */
  whole?: boolean;
}

/**
 * How many letters of `text` are shown right now. With a pace the text is written out evenly and follows as it grows;
 * without one all of it is there. Whoever prefers reduced motion gets the text at once.
 */
export function useReveal(text: string, pace: Pace | null, { shared = false, whole = false }: RevealOptions = {}): number {
  const total = text.length;
  const [owner] = useState(() => ({}));
  const [shown, setShown] = useState(() => (pace ? ((shared ? carriedOver(text, Date.now()) : null) ?? (whole ? total : 0)) : total));
  const progress = useRef(shown);
  const latest = useRef(text);
  latest.current = text;
  const cps = pace?.cps;
  const within = pace?.within;

  useEffect(() => {
    if (cps === undefined) return;
    if (progress.current >= total || still()) {
      progress.current = total;
      setShown(total);
      forget(owner);
      return;
    }
    const speed = speedFor(total - progress.current, { cps, within });
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now: number) {
      progress.current = revealed(progress.current, total, now - last, speed);
      last = now;
      const letters = Math.floor(progress.current);
      setShown(letters);
      if (shared) carry(owner, latest.current, letters, Date.now());
      if (progress.current < total) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [total, cps, within, shared, owner]);

  return pace ? Math.min(shown, total) : total;
}
