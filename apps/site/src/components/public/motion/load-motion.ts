import type { gsap as Gsap } from "gsap";
import type { ScrollTrigger as ScrollTriggerType } from "gsap/ScrollTrigger";
import type LenisType from "lenis";

export interface MotionKit {
  gsap: typeof Gsap;
  ScrollTrigger: typeof ScrollTriggerType;
  Lenis: typeof LenisType;
}

let kit: Promise<MotionKit> | null = null;

/**
 * GSAP, ScrollTrigger and Lenis weigh about 53 KB gzip together, more than the first load should
 * carry (ADR 0084). They arrive after hydration, once, and every motion island shares them.
 */
export function loadMotion(): Promise<MotionKit> {
  kit ??= Promise.all([import("gsap"), import("gsap/ScrollTrigger"), import("lenis")]).then(
    ([{ gsap }, { ScrollTrigger }, { default: Lenis }]) => {
      gsap.registerPlugin(ScrollTrigger);
      return { gsap, ScrollTrigger, Lenis };
    },
  );
  return kit;
}
