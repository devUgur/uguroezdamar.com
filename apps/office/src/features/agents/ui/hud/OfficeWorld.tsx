"use client";

import { memo, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import dynamic from "next/dynamic";
import { Spinner, toast } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import type { OfficeSimulation } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";
import { cameraKeys } from "../world/cameraKeys";
import type { CameraApi } from "../world/CameraRig";
import { FigureLabels } from "../world/FigureLabels";
import type { OfficeWallBoard } from "../world/fixtures/Board";
import type { OfficeSigns } from "../world/fixtures/Sign";
import type { Insets } from "../world/framing";
import type { LabelElements } from "../world/labels";
import { OfficeMap } from "../world/OfficeMap";
import { SceneBoundary } from "../world/SceneBoundary";
import { canUseWebGL } from "../world/webgl";
import type { StagePrefs } from "./stagePrefs";

// three.js and its helpers load only when the 3D view is shown.
const OfficeScene = dynamic(() => import("../world/OfficeScene"), { ssr: false });

/** Whether this browser can draw the 3D scene; null until that is known. */
export function useCanDraw(): [boolean | null, () => void] {
  const [canDraw, setCanDraw] = useState<boolean | null>(null);
  useEffect(() => setCanDraw(canUseWebGL()), []);
  const giveUp = useCallback(() => {
    toast.error("3D-Ansicht nicht möglich, das Büro wechselt auf die Karte.");
    setCanDraw(false);
  }, []);
  return [canDraw, giveUp];
}

function Loading() {
  return (
    <div role="status" className="absolute inset-0 z-20 flex items-center justify-center bg-muted">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        Büro wird geladen …
      </span>
    </div>
  );
}

interface OfficeWorldProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  /** Who works here, with an identity that lasts as long as the team does. */
  team: readonly { id: string; role: string }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** The board on the wall of the planning room. */
  board: OfficeWallBoard;
  signs: OfficeSigns;
  camera: RefObject<CameraApi | null>;
  insets: RefObject<Insets>;
  prefs: StagePrefs | null;
  canDraw: boolean | null;
  onFailure: () => void;
}

/**
 * The office itself, over the whole stage: the 3D scene or the flat map of the same simulation. Nothing that lies over
 * it unmounts or resizes it; the layers only tell it, in `insets`, which part they cover.
 */
export const OfficeWorld = memo(function OfficeWorld({ agents, states, simulation, team, selectedId, onSelect, board, signs, camera, insets, prefs, canDraw, onFailure }: OfficeWorldProps) {
  const [ready, setReady] = useState(false);
  const labels = useRef<LabelElements>(new Map());
  const markReady = useCallback(() => setReady(true), []);
  const flat = prefs !== null && canDraw !== null && (prefs.mode === "2d" || !canDraw);
  useEffect(() => {
    if (flat) setReady(false);
  }, [flat]);

  if (!prefs || canDraw === null) return <Loading />;
  if (flat) {
    return (
      <div className="h-full bg-muted pt-16 pr-[calc(var(--office-cover,0px)+0.75rem)] pb-16 pl-3">
        <OfficeMap agents={agents} states={states} simulation={simulation} selectedId={selectedId} onSelect={onSelect} />
      </div>
    );
  }
  return (
    <div
      tabIndex={0}
      role="application"
      aria-label="Agenten-Büro: ziehen zum Bewegen, rechte Maustaste oder Q und E zum Drehen, Mausrad oder Plus und Minus zum Zoomen, Pfeiltasten"
      onKeyDown={cameraKeys(camera)}
      className="relative h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <SceneBoundary onError={onFailure}>
        <OfficeScene team={team} simulation={simulation} selectedId={selectedId} onSelect={onSelect} labels={labels} camera={camera} insets={insets} quality={prefs.quality} onReady={markReady} board={board} signs={signs} />
      </SceneBoundary>
      <FigureLabels agents={agents} states={states} simulation={simulation} selectedId={selectedId} elements={labels} mode={prefs.labels} />
      {ready ? null : <Loading />}
    </div>
  );
});
