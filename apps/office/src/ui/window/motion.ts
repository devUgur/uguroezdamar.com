"use client";

import { useLayoutEffect, useState } from "react";
import type { Size } from "./geometry";

/** A length of the stage's measure in pixels: "0.75rem" or "12px"; the text size of the office changes the rem. */
function pixels(element: HTMLElement, name: string): number | undefined {
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  const number = Number.parseFloat(value);
  if (!Number.isFinite(number)) return undefined;
  if (value.endsWith("rem")) return number * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return value.endsWith("px") ? number : undefined;
}

/**
 * The size of the stage and its measure (`--stage-edge`, `--stage-bar`), followed as it changes: the windows keep
 * inside it at the distance every layer keeps. Null until it is measured.
 */
export function useStageSize(stage: HTMLElement | null): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    if (!stage) return;
    const measure = () => {
      const edge = pixels(stage, "--stage-edge");
      const bar = pixels(stage, "--stage-bar");
      const next: Size = { w: stage.clientWidth, h: stage.clientHeight, edge, top: edge !== undefined && bar !== undefined ? Math.round(edge * 2 + bar) : undefined };
      setSize((current) => (current && current.w === next.w && current.h === next.h && current.edge === next.edge && current.top === next.top ? current : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [stage]);
  return size;
}

function still(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** The button in the bar that stands for the window; it minimizes into it and comes back out of it. */
export function dockButton(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-window-dock="${CSS.escape(id)}"]`);
}

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

/**
 * Into its button in the bar, shrinking on the way, or back out of it. Without a button, or with less motion wished,
 * it only fades.
 */
export function flyToDock(element: HTMLElement, id: string, direction: "in" | "out"): Animation {
  const target = dockButton(id)?.getBoundingClientRect();
  const from = element.getBoundingClientRect();
  const gone: Keyframe =
    target && !still()
      ? {
          transform: `translate(${target.left + target.width / 2 - (from.left + from.width / 2)}px, ${target.top + target.height / 2 - (from.top + from.height / 2)}px) scale(${Math.max(0.05, target.width / from.width)}, ${Math.max(0.05, target.height / from.height)})`,
          opacity: 0,
        }
      : { opacity: 0 };
  const frames: Keyframe[] = [{ transform: "none", opacity: 1 }, gone];
  return element.animate(direction === "in" ? frames : frames.reverse(), { duration: still() ? 120 : 380, easing: EASE, fill: "forwards" });
}

/** Closing: a little smaller and away. */
export function fadeAway(element: HTMLElement): Animation {
  return element.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: still() ? "none" : "translateY(8px) scale(0.97)" }], { duration: still() ? 80 : 180, easing: "ease-in", fill: "forwards" });
}

/** Opening: out of a little below, slightly smaller. */
export function arrive(element: HTMLElement): Animation {
  return element.animate([{ opacity: 0, transform: still() ? "none" : "translateY(12px) scale(0.97)" }, { opacity: 1, transform: "none" }], { duration: still() ? 80 : 260, easing: EASE });
}

/**
 * Calls `done` once the animation has finished, or after its time at the latest: a tab in the background plays
 * nothing, and a window must not wait for it. The returned function stops both.
 */
export function afterwards(animation: Animation, done: () => void): () => void {
  let over = false;
  const finish = () => {
    if (over) return;
    over = true;
    done();
  };
  const timer = setTimeout(finish, Number(animation.effect?.getTiming().duration ?? 0) + 150);
  animation.finished.then(finish, () => undefined);
  return () => {
    over = true;
    clearTimeout(timer);
    animation.cancel();
  };
}
