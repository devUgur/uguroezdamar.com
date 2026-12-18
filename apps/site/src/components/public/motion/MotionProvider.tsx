"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import "lenis/dist/lenis.css";

gsap.registerPlugin(ScrollTrigger);

/** Smooth scroll only where it helps: a fine pointer and no wish for reduced motion. */
const SMOOTH_QUERY = "(prefers-reduced-motion: no-preference) and (pointer: fine)";

const LenisContext = createContext<Lenis | null>(null);

/** The running smooth scroller, or null on touch, with reduced motion and before hydration. */
export function useLenis(): Lenis | null {
  return useContext(LenisContext);
}

/**
 * One place for scroll-driven motion (ADR 0084): Lenis drives the page from GSAP's ticker,
 * so ScrollTrigger and the smooth scroll share one frame. Content stays server-rendered;
 * this only wraps it.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  const [lenis, setLenis] = useState<Lenis | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const query = window.matchMedia(SMOOTH_QUERY);
    let instance: Lenis | null = null;
    let tick: ((time: number) => void) | null = null;

    const stop = () => {
      if (tick) gsap.ticker.remove(tick);
      instance?.destroy();
      instance = null;
      tick = null;
      setLenis(null);
    };

    const start = () => {
      stop();
      if (!query.matches) return;
      const created = new Lenis({ autoRaf: false, anchors: true });
      created.on("scroll", ScrollTrigger.update);
      tick = (time: number) => created.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
      instance = created;
      setLenis(created);
    };

    start();
    query.addEventListener("change", start);
    return () => {
      query.removeEventListener("change", start);
      stop();
    };
  }, []);

  // A new route brings new triggers and a new page height.
  useEffect(() => {
    const frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return <LenisContext.Provider value={lenis}>{children}</LenisContext.Provider>;
}
