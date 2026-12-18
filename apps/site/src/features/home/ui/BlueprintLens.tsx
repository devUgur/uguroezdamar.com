"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

type Props = { children: ReactNode; className?: string; cue: string; toggle: string; spec: string };

/** Writes the live size of every labelled component, and the name's measures, for the drawing. */
function measure(root: Document) {
  for (const element of root.querySelectorAll<HTMLElement>("[data-spec]")) {
    const box = element.getBoundingClientRect();
    element.dataset.size = `${Math.round(box.width)} × ${Math.round(box.height)}`;
  }
  for (const label of root.querySelectorAll<HTMLElement>("[data-measure]")) {
    const owner = label.closest<HTMLElement>("[data-spec]");
    if (!owner) continue;
    const text = owner.querySelector<HTMLElement>(".xs-name__text") ?? owner;
    const style = getComputedStyle(text);
    label.textContent =
      label.dataset.measure === "width"
        ? `${Math.round(text.getBoundingClientRect().width)} px`
        : `${Math.round(parseFloat(style.fontSize))} / ${Math.round(parseFloat(style.lineHeight))}`;
  }
}

/**
 * Shows the construction drawing under the page. With a mouse, a round lens follows the pointer and
 * uncovers every [data-lens-layer] and every labelled component ([data-spec]) inside; the button and
 * the B key lay the drawing open for the whole page, which is also how touch screens and keyboards
 * get it. Everything it shows is decoration: aria-hidden or generated content.
 */
export function BlueprintLens({ children, className, cue, toggle, spec }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (open) root.dataset.blueprint = "open";
    else delete root.dataset.blueprint;
    return () => {
      delete root.dataset.blueprint;
    };
  }, [open]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const targets = Array.from(stage.querySelectorAll<HTMLElement>("[data-lens-layer], [data-spec]"));
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

    let frame = 0;
    const remeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => measure(document));
    };
    const observer = new ResizeObserver(remeasure);
    document.querySelectorAll("[data-spec]").forEach((element) => observer.observe(element));
    remeasure();

    const onMove = (event: PointerEvent) => {
      for (const target of targets) {
        const box = target.getBoundingClientRect();
        target.style.setProperty("--lx", `${event.clientX - box.left}px`);
        target.style.setProperty("--ly", `${event.clientY - box.top}px`);
      }
      stage.dataset.lens = "on";
    };
    const onLeave = () => {
      stage.dataset.lens = "off";
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key.toLowerCase() !== "b" || event.metaKey || event.ctrlKey || event.altKey) return;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      setOpen((value) => !value);
    };

    if (canHover) {
      stage.addEventListener("pointermove", onMove, { passive: true });
      stage.addEventListener("pointerleave", onLeave);
    }
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div ref={stageRef} className={className} data-lens="off" data-spec={spec}>
      {children}
      <div className="site-container absolute inset-x-0 bottom-8 z-10 flex items-center justify-between gap-4">
        <p className="xs-fade xs-fade--3 xs-cue font-mono text-[11px] uppercase tracking-widest text-muted-foreground" aria-hidden="true">{cue}</p>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-pressed={open}
          className="xs-fade xs-fade--3 ml-auto inline-flex min-h-11 items-center gap-2 border border-border px-3 font-mono text-[11px] uppercase tracking-widest text-muted-foreground transition-colors hover:border-foreground hover:text-foreground aria-pressed:border-signal aria-pressed:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
        >
          <span className="xs-lens-dot" aria-hidden="true" /> {toggle} <kbd className="font-mono text-[10px] opacity-60">B</kbd>
        </button>
      </div>
    </div>
  );
}
