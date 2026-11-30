"use client";

import type { KeyboardEvent, RefObject } from "react";
import type { Floorplan } from "../../world/floorplan";
import type { CameraApi } from "./CameraRig";

const BUTTONS: { label: string; sign: string; act: (camera: CameraApi) => void }[] = [
  { label: "Näher heran", sign: "+", act: (camera) => camera.zoom(1) },
  { label: "Weiter weg", sign: "−", act: (camera) => camera.zoom(-1) },
  { label: "Nach links drehen", sign: "↺", act: (camera) => camera.turn(-Math.PI / 6) },
  { label: "Nach rechts drehen", sign: "↻", act: (camera) => camera.turn(Math.PI / 6) },
  { label: "Ganzes Büro", sign: "⌂", act: (camera) => camera.overview() },
];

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

interface CameraBarProps {
  plan: Floorplan;
  camera: RefObject<CameraApi | null>;
}

/** Buttons for the camera, and the rooms to fly to. */
export function CameraBar({ plan, camera }: CameraBarProps) {
  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 flex flex-wrap items-end justify-between gap-2">
      <nav aria-label="Räume" className="pointer-events-auto hidden flex-wrap gap-1 rounded-lg sm:flex border border-border bg-background/80 p-1 backdrop-blur-sm">
        {plan.rooms.map((room) => (
          <button key={room.id} type="button" onClick={() => camera.current?.flyTo(room.center)} className="rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {room.label}
          </button>
        ))}
      </nav>
      <div role="group" aria-label="Kamera" className="pointer-events-auto ml-auto flex gap-1 rounded-lg border border-border bg-background/80 p-1 backdrop-blur-sm">
        {BUTTONS.map(({ label, sign, act }) => (
          <button key={label} type="button" aria-label={label} title={label} onClick={() => camera.current && act(camera.current)} className="flex size-8 items-center justify-center rounded-md text-base text-muted-foreground transition-colors hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span aria-hidden="true">{sign}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
