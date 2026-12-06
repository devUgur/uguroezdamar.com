"use client";

import type { KeyboardEvent, RefObject } from "react";
import type { CameraApi, Drive } from "./CameraRig";

/** Keys that move as long as they are held. */
const HELD: Record<string, Partial<Drive>> = {
  ArrowLeft: { right: -1 },
  ArrowRight: { right: 1 },
  ArrowUp: { forward: 1 },
  ArrowDown: { forward: -1 },
  a: { right: -1 },
  d: { right: 1 },
  w: { forward: 1 },
  s: { forward: -1 },
  q: { turn: -1 },
  e: { turn: 1 },
  "+": { zoom: 1 },
  "-": { zoom: -1 },
};
const AT_REST: Drive = { right: 0, forward: 0, turn: 0, zoom: 0 };

/** Keys for the camera while the scene has the focus. Several held at once add up. */
export function cameraKeys(camera: RefObject<CameraApi | null>) {
  const held = new Set<string>();
  const drive = () => camera.current?.drive([...held].reduce((sum, key) => ({ right: sum.right + (HELD[key]?.right ?? 0), forward: sum.forward + (HELD[key]?.forward ?? 0), turn: sum.turn + (HELD[key]?.turn ?? 0), zoom: sum.zoom + (HELD[key]?.zoom ?? 0) }), AT_REST));
  const nameOf = (event: KeyboardEvent<HTMLElement>) => (event.key.length === 1 ? event.key.toLowerCase() : event.key);
  return {
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const key = nameOf(event);
      if (key === "Home") {
        event.preventDefault();
        camera.current?.overview();
      }
      if (!HELD[key]) return;
      event.preventDefault();
      if (held.has(key)) return;
      held.add(key);
      drive();
    },
    onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
      if (held.delete(nameOf(event))) drive();
    },
    /** Whoever leaves the scene lets go of everything. */
    onBlur: () => {
      held.clear();
      drive();
    },
  };
}
