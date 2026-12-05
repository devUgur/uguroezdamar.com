"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { type Group, Plane, Vector3 } from "three";
import { ClippingGroup } from "three/webgpu";
import { lookedAt } from "./CameraRig";

/**
 * Cuts off whatever is below this height. A wall that sinks draws itself into the low wall it stands on, instead of
 * coming out again under the house.
 */
export function CutBelow({ height, children }: { height: number; children: ReactNode }) {
  const group = useMemo(() => new ClippingGroup(), []);
  useEffect(() => {
    group.clippingPlanes = [new Plane(new Vector3(0, 1, 0), -height)];
  }, [group, height]);
  return <primitive object={group}>{children}</primitive>;
}

interface SinkingProps {
  /** How far down it goes to be gone. */
  depth: number;
  hidden: (camera: Vector3, target: Vector3) => boolean;
  children: ReactNode;
}

/** Sinks its content and raises it again, in a third of a second; at once on the first frame. */
export function Sinking({ depth, hidden, children }: SinkingProps) {
  const root = useRef<Group>(null);
  const shown = useRef<number | null>(null);
  const target = useMemo(() => new Vector3(), []);
  useFrame(({ camera, controls }, delta) => {
    if (!root.current) return;
    const goal = hidden(camera.position, lookedAt(controls, target)) ? 0 : 1;
    const before = shown.current ?? goal;
    const next = Math.abs(goal - before) < 0.01 ? goal : before + (goal - before) * (1 - Math.exp(-10 * Math.min(delta, 0.1)));
    if (next === shown.current) return;
    shown.current = next;
    root.current.visible = next > 0.01;
    root.current.position.y = (next - 1) * depth;
  });
  return <group ref={root}>{children}</group>;
}
