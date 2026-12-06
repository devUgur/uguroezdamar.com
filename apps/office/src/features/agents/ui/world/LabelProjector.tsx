"use client";

import { useMemo, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Vector3 } from "three";
import type { OfficeSimulation } from "../../world/simulation";
import type { FigureRegistry, LabelElements } from "./labels";

/** Height above the floor where labels hang: just over the head, standing or sitting. */
const STANDING = 1.68;
const SITTING = 1.5;

interface LabelProjectorProps {
  figures: RefObject<FigureRegistry>;
  labels: RefObject<LabelElements>;
  simulation: OfficeSimulation;
}

/**
 * Moves the labels to the figures' heads in the frame that moves the figures, so they never lag behind. The labels are
 * plain DOM above the canvas (FigureLabels): drei's Html renders through a second React root, which React 19 rejects
 * while the scene is mounting. Nothing is written for a label that did not move.
 */
export function LabelProjector({ figures, labels, simulation }: LabelProjectorProps) {
  const point = useMemo(() => new Vector3(), []);
  const written = useMemo(() => new WeakMap<HTMLElement, string>(), []);
  useFrame(({ camera, size }) => {
    for (const [id, group] of figures.current) {
      const element = labels.current.get(id);
      if (!element) continue;
      if (!group.visible) {
        if (written.get(element) !== "") element.style.visibility = "hidden";
        written.set(element, "");
        continue;
      }
      point.set(group.position.x, simulation.view(id)?.seat ? SITTING : STANDING, group.position.z).project(camera);
      const x = Math.round((point.x * 0.5 + 0.5) * size.width * 2) / 2;
      const y = Math.round((-point.y * 0.5 + 0.5) * size.height * 2) / 2;
      const transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      if (written.get(element) === transform) continue;
      written.set(element, transform);
      element.style.transform = transform;
      element.style.visibility = point.z < 1 ? "visible" : "hidden";
    }
  });
  return null;
}
