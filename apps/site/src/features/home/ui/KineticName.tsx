"use client";

import { useEffect, useRef } from "react";
import { loadMotion } from "@/src/components/public/motion/load-motion";

/** Fraunces axes at rest and fully moved (ADR 0084): soft, wonky and lighter as the name is cut open. */
const REST = { wght: 400, soft: 0, wonk: 0 };
const MOVED = { wght: 300, soft: 100, wonk: 1 };
/** How far the pointer alone may move the axes. */
const POINTER_SHARE = 0.35;
/** The intro's own entrance runs until about 2.4 s; the axes wait for it. */
const AFTER_ENTRANCE_MS = 2400;
const QUERY = "(prefers-reduced-motion: no-preference) and (pointer: fine)";

function settings(amount: number) {
  const mix = (from: number, to: number) => from + (to - from) * amount;
  const wonk = mix(REST.wonk, MOVED.wonk) >= 0.5 ? 1 : 0;
  return `"wght" ${mix(REST.wght, MOVED.wght).toFixed(1)}, "SOFT" ${mix(REST.soft, MOVED.soft).toFixed(1)}, "WONK" ${wonk}`;
}

/**
 * Moves the name's type as the intro scrolls away, and a little with the pointer. Renders nothing
 * visible: it sits inside the intro and drives every `.xs-name__text` copy with the same values,
 * so the cut halves and the construction drawing stay aligned. Only with a fine pointer and
 * without a wish for reduced motion; otherwise the name keeps its drawn shape.
 */
export function KineticName() {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const intro = anchor.current?.closest<HTMLElement>(".xs-intro");
    if (!intro || !window.matchMedia(QUERY).matches) return;
    let cleanup = () => {};
    let disposed = false;

    const delay = window.setTimeout(async () => {
      const { gsap, ScrollTrigger } = await loadMotion();
      if (disposed) return;
      const names = intro.querySelectorAll<HTMLElement>(".xs-name__text");
      const lean = { value: 0 };
      let scroll = 0;
      const apply = () => {
        const value = settings(Math.min(1, scroll + lean.value * POINTER_SHARE));
        names.forEach((name) => name.style.setProperty("font-variation-settings", value));
      };
      const leanTo = gsap.quickTo(lean, "value", { duration: 0.8, ease: "power3.out", onUpdate: apply });
      const onMove = (event: PointerEvent) => {
        const box = intro.getBoundingClientRect();
        leanTo(Math.abs((event.clientX - box.left) / box.width - 0.5) * 2);
      };
      const onLeave = () => leanTo(0);
      const trigger = ScrollTrigger.create({
        trigger: intro,
        start: "top top",
        end: "bottom top",
        scrub: 0.6,
        onUpdate: (self) => {
          scroll = self.progress;
          apply();
        },
      });
      intro.addEventListener("pointermove", onMove);
      intro.addEventListener("pointerleave", onLeave);

      cleanup = () => {
        trigger.kill();
        gsap.killTweensOf(lean);
        intro.removeEventListener("pointermove", onMove);
        intro.removeEventListener("pointerleave", onLeave);
        names.forEach((name) => name.style.removeProperty("font-variation-settings"));
      };
    }, AFTER_ENTRANCE_MS);

    return () => {
      disposed = true;
      window.clearTimeout(delay);
      cleanup();
    };
  }, []);

  return <span ref={anchor} hidden />;
}
