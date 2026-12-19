"use client";

import { useEffect, useRef } from "react";

/** Elements that answer a click: over them the ring opens up, so the pointer reads as "this does something". */
const INTERACTIVE = "a[href], button:not(:disabled), [role='button'], summary, label[for], select";
/** Over text fields the ring steps aside for the caret. */
const TEXT_ENTRY = "input:not([type='checkbox']):not([type='radio']):not([type='submit']), textarea, [contenteditable='true']";

type CursorState = "default" | "link" | "view" | "text";

/** What the pointer is over: a surface with `data-cursor="<label>"` names its action, links and buttons open the ring. */
function stateAt(target: EventTarget | null): { state: CursorState; label: string } {
  if (!(target instanceof Element)) return { state: "default", label: "" };
  const named = target.closest<HTMLElement>("[data-cursor]");
  if (named?.dataset.cursor) return { state: "view", label: named.dataset.cursor };
  if (target.closest(TEXT_ENTRY)) return { state: "text", label: "" };
  if (target.closest(INTERACTIVE)) return { state: "link", label: "" };
  return { state: "default", label: "" };
}

/**
 * A ring that trails the pointer (R4 phase 8, ADR 0084). It grows over links, opens to a labelled disc over
 * surfaces that name their action ("View" over a project) and gives way over text fields. Only with a mouse
 * and without reduced motion; the system pointer stays, so nothing depends on the ring.
 */
export function CursorHalo() {
  const haloRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const halo = haloRef.current;
    const label = labelRef.current;
    const canHover = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!halo || !label || !canHover.matches || reducedMotion.matches) return;

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let currentScale = 1;
    let frame = 0;
    let hasPosition = false;

    const place = () => {
      halo.style.transform = `translate3d(${currentX}px, ${currentY}px, 0) translate(-50%, -50%) scale(${currentScale})`;
    };

    const render = () => {
      const deltaX = targetX - currentX;
      const deltaY = targetY - currentY;
      const movement = Math.hypot(deltaX, deltaY);
      const targetScale = 1 + Math.min(movement / 150, 0.16);

      currentX += deltaX * 0.24;
      currentY += deltaY * 0.24;
      currentScale += (targetScale - currentScale) * 0.18;
      place();

      if (movement > 0.35 || Math.abs(currentScale - 1) > 0.002) {
        frame = window.requestAnimationFrame(render);
      } else {
        currentScale = 1;
        frame = 0;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!hasPosition) {
        targetX = currentX = event.clientX;
        targetY = currentY = event.clientY;
        currentScale = 1;
        hasPosition = true;
        place();
      }
      targetX = event.clientX;
      targetY = event.clientY;
      halo.dataset.visible = "true";
      if (!frame) frame = window.requestAnimationFrame(render);
    };

    const onPointerOver = (event: PointerEvent) => {
      const { state, label: text } = stateAt(event.target);
      halo.dataset.state = state;
      if (text) label.textContent = text;
    };

    const onPress = (event: PointerEvent) => {
      halo.dataset.pressed = event.type === "pointerdown" ? "true" : "false";
    };

    const hide = () => {
      halo.dataset.visible = "false";
      hasPosition = false;
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerover", onPointerOver, { passive: true });
    window.addEventListener("pointerdown", onPress, { passive: true });
    window.addEventListener("pointerup", onPress, { passive: true });
    document.documentElement.addEventListener("pointerleave", hide);
    window.addEventListener("blur", hide);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerover", onPointerOver);
      window.removeEventListener("pointerdown", onPress);
      window.removeEventListener("pointerup", onPress);
      document.documentElement.removeEventListener("pointerleave", hide);
      window.removeEventListener("blur", hide);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <span ref={haloRef} className="cursor-halo" aria-hidden="true" data-visible="false" data-state="default">
      <span className="cursor-halo__ring" />
      <span ref={labelRef} className="cursor-halo__label" />
    </span>
  );
}
