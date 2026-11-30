"use client";

import { useMemo, useRef, type RefObject } from "react";
import { Canvas, useFrame, type GLProps } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import type { AgentSummary } from "../../types";
import type { Fixture } from "../../world/floorplan";
import type { MaterialSlot } from "../../world/parts";
import type { OfficeSimulation } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";
import { architecture } from "./architecture";
import { Baked } from "./Baked";
import type { BakeItem } from "./bake";
import { CameraRig, VIEW } from "./CameraRig";
import { Effects } from "./Effects";
import { Figure } from "./figure/Figure";
import { Board, type OfficeWallBoard } from "./fixtures/Board";
import { Laptop } from "./fixtures/Laptop";
import { Rack } from "./fixtures/Rack";
import { CoffeeMachine, Hologram, Lamp } from "./fixtures/small";
import { LabelProjector } from "./LabelProjector";
import type { FigureRegistry, LabelAnchors } from "./labels";
import { Lights } from "./Lights";
import { slotColor, useWorldColors, type WorldColors } from "./palette";
import { createRenderer } from "./renderer";
import { RoomMark } from "./RoomMark";
import { useQuality } from "./useQuality";

export interface OfficeSceneProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Screen positions of the figures, read by the label layer above the canvas. */
  anchors: RefObject<LabelAnchors>;
  /** Called once the first frame has been drawn, so the page can drop its loading hint. */
  onReady: () => void;
  board: OfficeWallBoard;
}

/** Drives the simulation once per frame, before anything reads it. */
function Clock({ simulation, reducedMotion, onReady }: { simulation: OfficeSimulation; reducedMotion: boolean; onReady: () => void }) {
  const frames = useRef(0);
  useFrame(() => {
    const now = Date.now();
    if (reducedMotion) simulation.settle(now);
    else simulation.advance(now);
    frames.current += 1;

    if (frames.current === 2) onReady();
  }, -1);
  return null;
}

/** Walls, floors and furniture: everything that never moves, baked once per floor plan and theme. */
function Building({ simulation, colors }: { simulation: OfficeSimulation; colors: WorldColors }) {
  const items = useMemo((): BakeItem[] => {
    const { plan } = simulation;
    const built = architecture(plan, VIEW).map(({ kind, pose, parts }) => ({ parts, pose, color: (slot: MaterialSlot) => slotColor(colors, slot, kind) }));
    const furnished = plan.furniture.map(({ kind, pose, piece }) => ({ parts: piece.parts, pose, color: (slot: MaterialSlot) => slotColor(colors, slot, kind) }));
    return [...built, ...furnished];
  }, [simulation, colors]);
  return <Baked items={items} />;
}

export default function OfficeScene({ agents, states, simulation, selectedId, onSelect, anchors, onReady, board }: OfficeSceneProps) {
  const colors = useWorldColors();
  const reducedMotion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const quality = useQuality();
  const figures = useRef<FigureRegistry>(new Map());
  const { plan } = simulation;
  const desk = selectedId ? plan.desks.get(selectedId) : undefined;
  const focus = plan.rooms.find((room) => room.id === desk?.roomId)?.center ?? null;

  function renderFixture(fixture: Fixture) {
    const shared = { fixture, simulation, colors };
    switch (fixture.kind) {
      case "laptop":
        return <Laptop key={fixture.id} {...shared} activity={states[fixture.ownerId ?? ""]?.activity ?? "idle"} />;
      case "lamp":
        return <Lamp key={fixture.id} {...shared} />;
      case "rack":
        return <Rack key={fixture.id} {...shared} />;
      case "coffee":
        return <CoffeeMachine key={fixture.id} {...shared} />;
      case "hologram":
        return <Hologram key={fixture.id} {...shared} />;
      case "board":
        return <Board key={fixture.id} fixture={fixture} colors={colors} board={board} />;
    }
  }

  return (
    <Canvas
      gl={createRenderer as GLProps}
      shadows="percentage"
      dpr={[1, quality.dpr]}
      camera={{ position: [VIEW.x * 40, VIEW.y * 40, VIEW.z * 40], fov: 26, near: 1, far: 200 }}
      className="touch-none"
      aria-label="Agenten-Büro in 3D"
    >
      <color attach="background" args={[colors.world.ground.getStyle()]} />
      <Lights plan={plan} dark={colors.dark} />
      <Clock simulation={simulation} reducedMotion={reducedMotion} onReady={onReady} />
      <CameraRig plan={plan} focus={focus} reducedMotion={reducedMotion} />
      <LabelProjector figures={figures} anchors={anchors} simulation={simulation} />
      <Building simulation={simulation} colors={colors} />
      {plan.rooms.map((room) => (
        <RoomMark key={room.id} room={room} simulation={simulation} colors={colors} />
      ))}
      {plan.fixtures.map(renderFixture)}
      {agents.map((agent) => (
        <Figure key={agent.id} agent={agent} simulation={simulation} activity={states[agent.id]?.activity ?? "idle"} colors={colors} selected={selectedId === agent.id} registry={figures} onSelect={onSelect} />
      ))}
      <PerformanceMonitor bounds={() => [40, 1000]} onDecline={quality.decline} />
      {quality.effects ? <Effects dark={colors.dark} /> : null}
    </Canvas>
  );
}
