"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type Lenis from "lenis";
import "lenis/dist/lenis.css";
import { loadMotion } from "./load-motion";

/** Smooth scroll only where it helps: a fine pointer and no wish for reduced motion. */
const SMOOTH_QUERY = "(prefers-reduced-motion: no-preference) and (pointer: fine)";

const LenisContext = createContext<Lenis | null>(null);

/** The running smooth scroller, or null on touch, with reduced motion and before it has loaded. */
export function useLenis(): Lenis | null {
  return useContext(LenisContext);
}

/**
 * One place for scroll-driven motion (ADR 0084): Lenis drives the page from GSAP's ticker,
 * so ScrollTrigger and the smooth scroll share one frame. Content stays server-rendered;
 * this only wraps it, and the libraries load after hydration.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  const [lenis, setLenis] = useState<Lenis | null>(null);
  const pathname = usePathname();

  useEffect(() => {
    const query = window.matchMedia(SMOOTH_QUERY);
    let disposed = false;
    let stop = () => {};
    let generation = 0;

    const start = async () => {
      const id = ++generation;
      stop();
      if (!query.matches) return;
      const { gsap, ScrollTrigger, Lenis: LenisClass } = await loadMotion();
      if (disposed || id !== generation || !query.matches) return;
      const created = new LenisClass({ autoRaf: false, anchors: true });
      created.on("scroll", ScrollTrigger.update);
      const tick = (time: number) => created.raf(time * 1000);
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);
      setLenis(created);
      stop = () => {
        gsap.ticker.remove(tick);
        created.destroy();
        setLenis(null);
        stop = () => {};
      };
    };

    const restart = () => void start();
    restart();
    query.addEventListener("change", restart);
    return () => {
      disposed = true;
      query.removeEventListener("change", restart);
      stop();
    };
  }, []);

  // A new route brings new triggers and a new page height.
  useEffect(() => {
    let frame = 0;
    void loadMotion().then(({ ScrollTrigger }) => {
      frame = requestAnimationFrame(() => ScrollTrigger.refresh());
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return <LenisContext.Provider value={lenis}>{children}</LenisContext.Provider>;
}
