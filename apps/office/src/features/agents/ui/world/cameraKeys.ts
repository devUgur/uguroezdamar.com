"use client";

import type { KeyboardEvent, RefObject } from "react";
import type { CameraApi } from "./CameraRig";

const KEYS: Record<string, (camera: CameraApi) => void> = {
  ArrowLeft: (camera) => camera.move(-1, 0),
  ArrowRight: (camera) => camera.move(1, 0),
  ArrowUp: (camera) => camera.move(0, 1),
  ArrowDown: (camera) => camera.move(0, -1),
  a: (camera) => camera.move(-1, 0),
  d: (camera) => camera.move(1, 0),
  w: (camera) => camera.move(0, 1),
  s: (camera) => camera.move(0, -1),
  q: (camera) => camera.turn(-Math.PI / 12),
  e: (camera) => camera.turn(Math.PI / 12),
  "+": (camera) => camera.zoom(1),
  "-": (camera) => camera.zoom(-1),
  Home: (camera) => camera.overview(),
};

/** Keys for the camera while the scene has the focus. */
export function cameraKeys(camera: RefObject<CameraApi | null>) {
  return (event: KeyboardEvent<HTMLElement>) => {
    const act = KEYS[event.key];
    if (!act || !camera.current || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    act(camera.current);
  };
}
