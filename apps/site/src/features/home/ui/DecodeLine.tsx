"use client";

import { useEffect, useRef } from "react";

const GLYPHS = "_/-·01<>{}=*";
const DELAY = 900;
const DURATION = 900;
const STEP = 45;

/**
 * A line of mono text that resolves once from left to right out of code glyphs, then stays still.
 * The server renders the final text; without motion it is never scrambled. Mark it aria-hidden and give
 * readers the plain text beside it: the changing characters are not for screen readers.
 */
export function DecodeLine({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const line = ref.current;
    if (!line || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const start = performance.now() + DELAY;
    let timer = 0;
    const tick = () => {
      const progress = Math.min(1, Math.max(0, (performance.now() - start) / DURATION));
      const settled = Math.floor(progress * text.length);
      line.textContent = Array.from(text, (char, index) =>
        index < settled || char === " " ? char : GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
      ).join("");
      if (progress < 1) timer = window.setTimeout(tick, STEP);
    };
    tick();

    return () => {
      window.clearTimeout(timer);
      line.textContent = text;
    };
  }, [text]);

  return (
    <span ref={ref} className={className}>
      {text}
    </span>
  );
}
