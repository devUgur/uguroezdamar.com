"use client";

import { useEffect, useRef, type ReactNode } from "react";

const GAP = 24;
const FOLLOW = 0.2;
const MAX_TILT = 5;

/**
 * Moves the project index's preview after the pointer and shows the picture of the row under it.
 * Only for a fine pointer that can hover: touch screens and the keyboard get the plain list.
 */
export function ProjectIndexStage({ children, className }: { children: ReactNode; className?: string }) {
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const preview = stage?.querySelector<HTMLElement>("[data-index-preview]");
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!stage || !preview || !canHover.matches) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const items = Array.from(preview.querySelectorAll<HTMLElement>("[data-index-item]"));

    // The live deployments load only once a mouse reaches the list, and fade in over their cover once painted.
    let warmed = false;
    const warm = () => {
      if (warmed) return;
      warmed = true;
      for (const frame of preview.querySelectorAll<HTMLIFrameElement>("iframe[data-src]")) {
        frame.addEventListener("load", () => { frame.dataset.loaded = "true"; }, { once: true });
        frame.src = frame.dataset.src ?? "";
      }
    };

    let targetX = 0;
    let targetY = 0;
    let x = 0;
    let y = 0;
    let frame = 0;
    let active = "";

    const paint = (tilt: number) => {
      preview.style.setProperty("--index-x", `${x}px`);
      preview.style.setProperty("--index-y", `${y}px`);
      preview.style.setProperty("--index-tilt", `${tilt}deg`);
    };

    const render = () => {
      const deltaX = targetX - x;
      const deltaY = targetY - y;
      x += deltaX * FOLLOW;
      y += deltaY * FOLLOW;
      paint(Math.max(-MAX_TILT, Math.min(MAX_TILT, deltaX * 0.03)));
      frame = Math.hypot(deltaX, deltaY) > 0.3 ? window.requestAnimationFrame(render) : 0;
    };

    const show = (slug: string) => {
      if (slug === active) return;
      active = slug;
      for (const item of items) item.dataset.active = String(item.dataset.indexItem === slug);
      preview.dataset.visible = String(slug !== "");
    };

    // Beside the pointer, on the side where the picture fits, and never past the window's edge.
    const aim = (event: PointerEvent) => {
      const width = preview.offsetWidth;
      const height = preview.offsetHeight;
      const fitsRight = event.clientX + GAP + width <= window.innerWidth - GAP;
      targetX = fitsRight ? event.clientX + GAP : event.clientX - GAP - width;
      targetY = Math.min(Math.max(event.clientY - height / 2, GAP), window.innerHeight - height - GAP);
    };

    const onMove = (event: PointerEvent) => {
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-index-row]") : null;
      const appearing = active === "";
      show(row?.dataset.indexRow ?? "");
      aim(event);
      if (appearing || still) {
        x = targetX;
        y = targetY;
        paint(0);
        return;
      }
      if (!frame) frame = window.requestAnimationFrame(render);
    };

    // Scrolling moves the rows under a resting pointer: hide until it moves again.
    const hide = () => show("");

    stage.addEventListener("pointerenter", warm);
    stage.addEventListener("pointermove", onMove, { passive: true });
    stage.addEventListener("pointerleave", hide);
    window.addEventListener("scroll", hide, { passive: true });

    return () => {
      stage.removeEventListener("pointerenter", warm);
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", hide);
      window.removeEventListener("scroll", hide);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div ref={stageRef} className={className}>
      {children}
    </div>
  );
}
