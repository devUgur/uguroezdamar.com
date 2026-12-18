"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Shows the construction drawing under the page. With a mouse, a round lens follows the pointer and
 * uncovers every [data-lens-layer] inside; the button (and the B key) lays the whole drawing open,
 * which is also how touch screens and keyboards get it. The drawing is decoration: aria-hidden.
 */
export function BlueprintLens({ children, className, cue, toggle }: { children: ReactNode; className?: string; cue: string; toggle: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const layers = Array.from(stage.querySelectorAll<HTMLElement>("[data-lens-layer]"));
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    const onMove = (event: PointerEvent) => {
      for (const layer of layers) {
        const box = layer.getBoundingClientRect();
        layer.style.setProperty("--lx", `${event.clientX - box.left}px`);
        layer.style.setProperty("--ly", `${event.clientY - box.top}px`);
      }
      stage.dataset.lens = "on";
    };
    const onLeave = () => {
      stage.dataset.lens = "off";
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key.toLowerCase() !== "b" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target?.closest("input, textarea, [contenteditable]")) return;
      setOpen((value) => !value);
    };

    if (canHover) {
      stage.addEventListener("pointermove", onMove, { passive: true });
      stage.addEventListener("pointerleave", onLeave);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div ref={stageRef} className={className} data-lens="off" data-blueprint={open ? "open" : "closed"}>
      {children}
      <div className="site-container absolute inset-x-0 bottom-8 z-10 flex items-center justify-between gap-4">
        <p className="xs-fade xs-fade--3 font-mono text-[11px] uppercase tracking-widest text-muted-foreground" aria-hidden="true">{cue}</p>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-pressed={open}
          className="xs-fade xs-fade--3 inline-flex min-h-11 items-center gap-2 border border-border px-3 font-mono text-[11px] uppercase tracking-widest text-muted-foreground transition-colors hover:border-foreground hover:text-foreground aria-pressed:border-foreground aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <span className="xs-lens-dot" aria-hidden="true" /> {toggle} <kbd className="font-mono text-[10px] opacity-60">B</kbd>
        </button>
      </div>
    </div>
  );
}
