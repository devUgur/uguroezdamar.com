"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import dynamic from "next/dynamic";
import { cn } from "@ugur/core";
import { Spinner, toast } from "@ugur/ui";
import type { AgentSummary, OfficeScope } from "../../types";
import type { ShownBubble } from "../bubbles/bubbles";
import type { OfficeSimulation } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";
import { cameraKeys } from "../world/cameraKeys";
import type { CameraApi } from "../world/CameraRig";
import type { WaitReason } from "../../../../lib/wait";
import { FigureLabels } from "../world/FigureLabels";
import type { OfficeWallBoard } from "../world/fixtures/Board";
import type { OfficeEquipment } from "../world/fixtures/equipment";
import type { OfficeProjectWall } from "../world/fixtures/ProjectWall";
import type { OfficeSigns } from "../world/fixtures/Sign";
import type { Insets } from "../world/framing";
import type { LabelElements } from "../world/labels";
import { OfficeMap } from "../world/OfficeMap";
import { SceneBoundary } from "../world/SceneBoundary";
import { canUseWebGL } from "../world/webgl";
import type { FigureClick } from "./FigureMenu";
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

function Opening() {
  return (
    <p role="status" className="flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground shadow-sm">
      <Spinner />
      Büro öffnet …
    </p>
  );
}

const FREE = "pr-[calc(var(--office-right,0px)+0.75rem)] pl-[calc(var(--office-left,0px)+0.75rem)]";
/** As long as the map takes to give way to the scene. */
const FADE_MS = 500;

/** Whether the map still has to be there: until the scene is drawn, and while it fades. */
function useFading(ready: boolean): boolean {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (!ready) return setShown(true);
    const timer = setTimeout(() => setShown(false), FADE_MS);
    return () => clearTimeout(timer);
  }, [ready]);
  return shown;
}

interface OfficeWorldProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  /** Who works here, with an identity that lasts as long as the team does. */
  team: readonly { id: string; role: string }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onMenu: (click: FigureClick) => void;
  /** The board on the wall of the planning room. */
  board: OfficeWallBoard;
  /** The wall with the repositories on the dev floor. */
  projects: OfficeProjectWall;
  signs: OfficeSigns;
  /** A click on a server rack. */
  onServers?: () => void;
  /** Repositories in the archive, services in the server room. */
  equipment: OfficeEquipment;
  camera: RefObject<CameraApi | null>;
  insets: RefObject<Insets>;
  prefs: StagePrefs | null;
  canDraw: boolean | null;
  /** The scene is drawn. */
  onReady?: () => void;
  onFailure: () => void;
  /** Speech bubbles by person; null while they are switched off. */
  bubbles: Readonly<Record<string, readonly ShownBubble[]>> | null;
  /** A click on somebody's bubble: it leads where the bubble says (`goalOf`). */
  onBubble?: (bubble: ShownBubble) => void;
  /** The project everybody works in, by person. */
  work: Readonly<Record<string, string | null>>;
  /** Why whoever is free has no work, by person (masterplan R3). */
  reasons: Readonly<Record<string, WaitReason>>;
  scope: OfficeScope;
}

/**
 * The office itself, over the whole stage: the 3D scene or the flat map of the same simulation. Nothing that lies over
 * it unmounts or resizes it; the layers only tell it, in `insets`, which part they cover.
 */
export const OfficeWorld = memo(function OfficeWorld({ agents, states, simulation, team, selectedId, onSelect, onMenu, board, projects, signs, onServers, equipment, camera, insets, prefs, canDraw, onReady, onFailure, bubbles, onBubble, work, reasons, scope }: OfficeWorldProps) {
  const [ready, setReady] = useState(false);
  const labels = useRef<LabelElements>(new Map());
  // Who is under the pointer: their name tag shows. Leaving one figure for another must not clear the other one.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hover = useCallback((id: string, over: boolean) => setHoveredId((current) => (over ? id : current === id ? null : current)), []);
  const keys = useMemo(() => cameraKeys(camera), [camera]);
  const markReady = useCallback(() => {
    setReady(true);
    onReady?.();
  }, [onReady]);
  const flat = prefs !== null && canDraw !== null && (prefs.mode === "2d" || !canDraw);
  useEffect(() => {
    if (flat) setReady(false);
  }, [flat]);

  const fading = useFading(ready);
  const map = <OfficeMap agents={agents} states={states} simulation={simulation} selectedId={selectedId} onSelect={onSelect} />;

  if (!prefs || canDraw === null) return <div className="h-full bg-muted" />;
  if (flat) return <div className={cn("h-full bg-muted pt-16 pb-16", FREE)}>{map}</div>;
  return (
    <div
      tabIndex={0}
      role="application"
      aria-label="Agenten-Büro: ziehen zum Bewegen, rechte Maustaste oder Q und E zum Drehen, Mausrad oder Plus und Minus zum Zoomen, Pfeiltasten"
      {...keys}
      className="relative h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <SceneBoundary onError={onFailure}>
        <OfficeScene team={team} simulation={simulation} selectedId={selectedId} onSelect={onSelect} onMenu={onMenu} onHover={hover} follow={prefs.cameraFollow} labels={labels} camera={camera} insets={insets} quality={prefs.quality} onReady={markReady} board={board} projects={projects} signs={signs} onServers={onServers} equipment={equipment} />
      </SceneBoundary>
      <FigureLabels agents={agents} states={states} simulation={simulation} selectedId={selectedId} hoveredId={hoveredId} elements={labels} mode={prefs.names} bubbles={bubbles} work={work} reasons={reasons} scope={scope} onBubble={onBubble} compact={prefs.bubbleDensity === "compact"} />
      {/* The same office, drawn at once: it is there before the scene is, and gives way to it. */}
      {fading ? (
        <div className={cn("absolute inset-0 z-20 bg-muted pt-16 pb-16 transition-opacity duration-500", FREE, ready && "pointer-events-none opacity-0")}>
          <div className="h-full opacity-70">{map}</div>
          <div className={cn("absolute inset-x-0 bottom-20 flex justify-center", FREE)}>
            <Opening />
          </div>
        </div>
      ) : null}
    </div>
  );
});
