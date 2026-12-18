"use client";

import { useEffect, useRef } from "react";
import { loadMotion } from "@/src/components/public/motion/load-motion";

/** Wide enough for a horizontal run, and only for readers who allow motion. */
const QUERY = "(min-width: 768px) and (prefers-reduced-motion: no-preference)";

/**
 * Turns the work strip into a pinned, horizontally scrubbed run. Renders nothing visible: it sits in the
 * run, sets `data-motion` so the CSS pins the stage, measures how far the track reaches past the screen
 * and scrolls it sideways by exactly that much. Each picture opens as its panel arrives; the counter and
 * the hairline follow. Without it the strip stays a list (wide screens) or a swipeable row (touch).
 */
export function WorkStripMotion() {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const run = anchor.current?.closest<HTMLElement>("[data-work-run]");
    const track = run?.querySelector<HTMLElement>("[data-work-track]");
    if (!run || !track) return;
    const media = window.matchMedia(QUERY);
    let cleanup = () => {};
    let generation = 0;

    const start = async () => {
      cleanup();
      const current = ++generation;
      if (!media.matches) return;
      const { gsap, ScrollTrigger } = await loadMotion();
      if (current !== generation) return;

      const stage = run.querySelector<HTMLElement>("[data-work-stage]") ?? run;
      const counter = run.querySelector<HTMLElement>("[data-work-counter]");
      const bar = run.querySelector<HTMLElement>("[data-work-bar]");
      const panels = Array.from(track.querySelectorAll<HTMLElement>("[data-work-panel]"));
      const distance = () => Math.max(0, track.scrollWidth - stage.clientWidth);
      const measure = () => run.style.setProperty("--work-run", `${distance()}px`);

      run.dataset.motion = "on";
      measure();
      ScrollTrigger.addEventListener("refreshInit", measure);

      const context = gsap.context(() => {
        const move = gsap.to(track, {
          x: () => -distance(),
          ease: "none",
          scrollTrigger: {
            trigger: run,
            start: "top top",
            end: "bottom bottom",
            scrub: 0.4,
            invalidateOnRefresh: true,
            onUpdate: (self) => bar && gsap.set(bar, { scaleX: self.progress }),
          },
        });

        panels.forEach((panel, index) => {
          const visual = panel.querySelector("[data-work-visual]");
          const body = panel.querySelector("[data-work-body]");
          const along = { trigger: panel, containerAnimation: move, scrub: true };
          if (visual && index > 0) {
            gsap.fromTo(visual, { clipPath: "inset(10% 0% 10% 30%)" }, { clipPath: "inset(0% 0% 0% 0%)", ease: "none", scrollTrigger: { ...along, start: "left 100%", end: "left 45%" } });
          }
          if (body) {
            gsap.fromTo(body, { xPercent: 18, opacity: 0.25 }, { xPercent: 0, opacity: 1, ease: "none", scrollTrigger: { ...along, start: "left 90%", end: "left 35%" } });
          }
          ScrollTrigger.create({
            trigger: panel,
            containerAnimation: move,
            start: "left 55%",
            end: "right 55%",
            onToggle: (self) => {
              if (self.isActive && counter) counter.textContent = String(index + 1).padStart(2, "0");
            },
          });
        });
      }, run);

      cleanup = () => {
        context.revert();
        ScrollTrigger.removeEventListener("refreshInit", measure);
        delete run.dataset.motion;
        run.style.removeProperty("--work-run");
        if (counter) counter.textContent = "01";
        ScrollTrigger.refresh();
      };
      ScrollTrigger.refresh();
    };

    void start();
    media.addEventListener("change", start);
    return () => {
      generation++;
      media.removeEventListener("change", start);
      cleanup();
    };
  }, []);

  return <span ref={anchor} hidden />;
}
