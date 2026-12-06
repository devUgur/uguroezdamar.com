"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Canvas, useFrame, useThree, type GLProps } from "@react-three/fiber";
import type { WebGPURenderer } from "three/webgpu";
import { PerformanceMonitor } from "@react-three/drei";
import { distance } from "../../world/geometry";
import type { OfficeSimulation } from "../../world/simulation";
import type { FigureClick } from "../hud/FigureMenu";
import { Building } from "./Building";
import { CameraRig, type CameraApi } from "./CameraRig";
import { Figure } from "./figure/Figure";
import type { OfficeWallBoard } from "./fixtures/Board";
import type { OfficeEquipment } from "./fixtures/equipment";
import { Fixtures } from "./fixtures/Fixtures";
import type { OfficeProjectWall } from "./fixtures/ProjectWall";
import type { OfficeSigns } from "./fixtures/Sign";
import { FigureShadows, Ground } from "./Ground";
import type { Insets } from "./framing";
import { LabelProjector } from "./LabelProjector";
import type { FigureRegistry, LabelElements } from "./labels";
import { useWorldHeld } from "./hold";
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
  onMenu: (click: FigureClick) => void;
  /** The pointer came onto a figure or left it. */
  onHover?: (id: string, over: boolean) => void;
  /** Clicking somebody flies the camera to them and stays with them (Settings → Darstellung). */
  follow: boolean;
  /** The labels above the canvas, moved by the scene. */
  labels: RefObject<LabelElements>;
  camera: RefObject<CameraApi | null>;
  /** What lies over the picture; read in every frame, so dragging a panel renders nothing here. */
  insets: RefObject<Insets>;
  quality: Quality;
  /** Called once the first frames have been drawn, so the page can drop its loading hint. */
  onReady: () => void;
  board: OfficeWallBoard;
  projects: OfficeProjectWall;
  signs: OfficeSigns;
  onServers?: () => void;
  /** Repositories in the archive, services in the server room. */
  equipment: OfficeEquipment;
}

/**
 * Has every shader made before the first frame, beside the page and several at once. Without it the first frame makes
 * them one after the other while everything stands still.
 */
function Compile({ onDone }: { onDone: () => void }) {
  const gl = useThree((state) => state.gl) as unknown as WebGPURenderer;
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    let cancelled = false;
    const done = () => {
      if (!cancelled) onDone();
    };
    // What cannot be prepared is made when it is drawn.
    gl.compileAsync(scene, camera).then(done, done);
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera, onDone]);
  return null;
}

/** How often the office goes on while it is not drawn: little at a time, so letting it go costs no frame. */
const HELD_STEP_MS = 200;

/**
 * Holds the drawing while the world is held (hold.ts). Only the loop is told, as R3F itself does when the canvas goes:
 * a changed frameloop would be state, and every part of the scene that reads the state would render anew, just as the
 * drawer starts to move. Held, the office still goes on, a few steps at a time: caught up all at once it would cost the
 * first frame a whole replay. Going on, the clock forgets the pause, so nothing moves by its length in one frame.
 */
function Hold({ simulation, reducedMotion }: { simulation: OfficeSimulation; reducedMotion: boolean }) {
  const get = useThree((state) => state.get);
  const held = useWorldHeld();
  useEffect(() => {
    if (!held) return;
    const { internal } = get();
    internal.active = false;
    const timer = setInterval(() => (reducedMotion ? simulation.settle(Date.now()) : simulation.advance(Date.now())), HELD_STEP_MS);
    return () => {
      clearInterval(timer);
      const state = get();
      state.internal.active = true;
      state.clock.getDelta();
      state.invalidate();
    };
  }, [get, held, simulation, reducedMotion]);
  return null;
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
function OfficeScene({ team, simulation, selectedId, onSelect, onMenu, onHover, follow, labels, camera, insets, quality: wanted, onReady, board, projects, signs, onServers, equipment }: OfficeSceneProps) {
  const colors = useWorldColors();
  const quality = useQuality(wanted);
  const reducedMotion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const figures = useRef<FigureRegistry>(new Map());
  const ids = useMemo(() => team.map(({ id }) => id), [team]);
  const { plan } = simulation;
  const [compiled, setCompiled] = useState(false);
  const markCompiled = useCallback(() => setCompiled(true), []);
  const flyTo = useCallback(
    (x: number, z: number) => {
      const room = plan.rooms.reduce((nearest, candidate) => (distance(candidate.center, { x, z }) < distance(nearest.center, { x, z }) ? candidate : nearest));
      camera.current?.flyTo(room.center);
    },
    [plan, camera],
  );

  return (
    <Canvas gl={createRenderer as GLProps} frameloop={compiled ? "always" : "never"} shadows="percentage" dpr={quality.dpr} camera={{ position: [4, 26, 28], fov: 27, near: 0.5, far: 160 }} className="touch-none" aria-label="Agenten-Büro in 3D">
      <Compile onDone={markCompiled} />
      <Hold simulation={simulation} reducedMotion={reducedMotion} />
      <color attach="background" args={[colors.world.ground.getStyle()]} />
      {wanted === "auto" ? <PerformanceMonitor ms={300} iterations={8} threshold={0.75} bounds={quality.bounds} onDecline={quality.decline} onIncline={quality.incline} /> : null}
      <Clock simulation={simulation} reducedMotion={reducedMotion} onReady={onReady} />
      <CameraRig simulation={simulation} followId={selectedId} follow={follow} reducedMotion={reducedMotion} api={camera} insets={insets} />
      <Lights plan={plan} dark={colors.dark} />
      <Ground plan={plan} colors={colors} onPlace={flyTo} />
      <Building plan={plan} colors={colors} />
      {plan.rooms.map((room) => (
        <RoomMark key={room.id} room={room} simulation={simulation} colors={colors} />
      ))}
      <Fixtures simulation={simulation} colors={colors} board={board} projects={projects} signs={signs} equipment={equipment} onServers={onServers} />
      <FigureShadows ids={ids} simulation={simulation} color={colors.world.ink} />
      {team.map(({ id, role }) => (
        <Figure key={id} id={id} role={role} simulation={simulation} colors={colors} selected={selectedId === id} registry={figures} onSelect={onSelect} onMenu={onMenu} onHover={onHover} />
      ))}
      <LabelProjector figures={figures} labels={labels} simulation={simulation} />
    </Canvas>
  );
}

export default memo(OfficeScene);
