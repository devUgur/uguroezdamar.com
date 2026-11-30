"use client";

import { memo, useCallback, useMemo, useRef, type RefObject } from "react";
import { Canvas, useFrame, type GLProps } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import { distance } from "../../world/geometry";
import type { OfficeSimulation } from "../../world/simulation";
import { Building } from "./Building";
import { CameraRig, type CameraApi } from "./CameraRig";
import { Figure } from "./figure/Figure";
import type { OfficeWallBoard } from "./fixtures/Board";
import { Fixtures } from "./fixtures/Fixtures";
import type { OfficeSigns } from "./fixtures/Sign";
import { FigureShadows, Ground } from "./Ground";
import type { Insets } from "./framing";
import { LabelProjector } from "./LabelProjector";
import type { FigureRegistry, LabelElements } from "./labels";
import { Lights } from "./Lights";
import { useWorldColors } from "./palette";
import { createRenderer } from "./renderer";
import { RoomMark } from "./RoomMark";
import { useQuality, type Quality } from "./useQuality";

export interface OfficeSceneProps {
  /** Who works here; keeps its identity as long as the team stays the same. */
  team: readonly { id: string; role: string }[];
  simulation: OfficeSimulation;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** The labels above the canvas, moved by the scene. */
  labels: RefObject<LabelElements>;
  camera: RefObject<CameraApi | null>;
  /** What lies over the picture; read in every frame, so dragging a panel renders nothing here. */
  insets: RefObject<Insets>;
  quality: Quality;
  /** Called once the first frames have been drawn, so the page can drop its loading hint. */
  onReady: () => void;
  board: OfficeWallBoard;
  signs: OfficeSigns;
}

/** Until then every material has been drawn once (fixtures warm up). */
const READY_FRAMES = 6;

/** Drives the simulation once per frame, before anything reads it. */
function Clock({ simulation, reducedMotion, onReady }: { simulation: OfficeSimulation; reducedMotion: boolean; onReady: () => void }) {
  const frames = useRef(0);
  useFrame(() => {
    const now = Date.now();
    if (reducedMotion) simulation.settle(now);
    else simulation.advance(now);
    frames.current += 1;
    if (frames.current === READY_FRAMES) onReady();
  }, -3);
  return null;
}

/**
 * The office in 3D. It renders when the team, the selection or the theme changes; everything that moves reads the
 * simulation in its own frame callback, without React.
 */
function OfficeScene({ team, simulation, selectedId, onSelect, labels, camera, insets, quality: wanted, onReady, board, signs }: OfficeSceneProps) {
  const colors = useWorldColors();
  const quality = useQuality(wanted);
  const reducedMotion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const figures = useRef<FigureRegistry>(new Map());
  const ids = useMemo(() => team.map(({ id }) => id), [team]);
  const { plan } = simulation;
  const flyTo = useCallback(
    (x: number, z: number) => {
      const room = plan.rooms.reduce((nearest, candidate) => (distance(candidate.center, { x, z }) < distance(nearest.center, { x, z }) ? candidate : nearest));
      camera.current?.flyTo(room.center);
    },
    [plan, camera],
  );

  return (
    <Canvas gl={createRenderer as GLProps} shadows="percentage" dpr={quality.dpr} camera={{ position: [4, 26, 28], fov: 27, near: 0.5, far: 160 }} className="touch-none" aria-label="Agenten-Büro in 3D">
      <color attach="background" args={[colors.world.ground.getStyle()]} />
      {wanted === "auto" ? <PerformanceMonitor ms={300} iterations={8} threshold={0.75} bounds={quality.bounds} onDecline={quality.decline} onIncline={quality.incline} /> : null}
      <Clock simulation={simulation} reducedMotion={reducedMotion} onReady={onReady} />
      <CameraRig simulation={simulation} followId={selectedId} reducedMotion={reducedMotion} api={camera} insets={insets} />
      <Lights plan={plan} dark={colors.dark} />
      <Ground plan={plan} colors={colors} onPlace={flyTo} />
      <Building plan={plan} colors={colors} />
      {plan.rooms.map((room) => (
        <RoomMark key={room.id} room={room} simulation={simulation} colors={colors} />
      ))}
      <Fixtures simulation={simulation} colors={colors} board={board} signs={signs} />
      <FigureShadows ids={ids} simulation={simulation} color={colors.world.ink} />
      {team.map(({ id, role }) => (
        <Figure key={id} id={id} role={role} simulation={simulation} colors={colors} selected={selectedId === id} registry={figures} onSelect={onSelect} />
      ))}
      <LabelProjector figures={figures} labels={labels} simulation={simulation} />
    </Canvas>
  );
}

export default memo(OfficeScene);
