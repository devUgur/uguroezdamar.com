"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { cn } from "@ugur/core";
import { toast } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import type { OfficeSimulation } from "../../world/simulation";
import { CameraBar, cameraKeys } from "../world/CameraBar";
import type { CameraApi } from "../world/CameraRig";
import { CAPTION_LABEL } from "../world/captions";
import { FigureLabels } from "../world/FigureLabels";
import type { OfficeWallBoard } from "../world/fixtures/Board";
import type { LabelElements } from "../world/labels";
import { OfficeMap } from "../world/OfficeMap";
import { SceneBoundary } from "../world/SceneBoundary";
import { useCaption } from "../world/useOfficeSimulation";
import { canUseWebGL } from "../world/webgl";
import { ACTIVITY_LABEL, type AgentActivity, type AgentLiveState } from "./agentState";

type View = "3d" | "2d";
const STORAGE_KEY = "agents-office-view";

// three.js and its helpers load only when the 3D view is shown.
const OfficeScene = dynamic(() => import("../world/OfficeScene"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Büro wird geladen …</div>,
});

interface OfficeStageProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  /** Who works here, with an identity that lasts as long as the team does. */
  team: readonly { id: string; role: string }[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Fill the parent (fullscreen office) instead of a fixed height inside a page. */
  fill?: boolean;
  /** The board on the wall of the planning room. */
  board: OfficeWallBoard;
}

function storedView(): View | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "2d" || value === "3d" ? value : null;
  } catch {
    return null;
  }
}

interface AgentChipProps {
  agent: AgentSummary;
  activity: AgentActivity;
  simulation: OfficeSimulation;
  selected: boolean;
  onSelect: (id: string) => void;
}

/** An agent as a button; follows its caption on its own, so a pause that changes renders nothing else. */
function AgentChip({ agent, activity, simulation, selected, onSelect }: AgentChipProps) {
  const caption = useCaption(simulation, agent.id);
  return (
    <li>
      <button
        type="button"
        aria-pressed={selected}
        onClick={() => onSelect(agent.id)}
        className={cn("rounded-full border border-border px-3 py-1 text-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", selected && "bg-accent text-accent-foreground")}
      >
        {agent.name} · {activity === "idle" && caption ? CAPTION_LABEL[caption] : ACTIVITY_LABEL[activity]}
      </button>
    </li>
  );
}

/** The office as 3D scene or flat map of the same simulation, with the agents also as buttons for keyboard and touch. */
export function OfficeStage({ agents, states, simulation, team, selectedId, onSelect, fill = false, board }: OfficeStageProps) {
  const [view, setView] = useState<View | null>(null);
  const [webgl, setWebgl] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const labels = useRef<LabelElements>(new Map());
  const camera = useRef<CameraApi | null>(null);
  const markReady = useCallback(() => setSceneReady(true), []);

  useEffect(() => {
    const supported = canUseWebGL();
    setWebgl(supported);
    setView(supported ? (storedView() ?? "3d") : "2d");
  }, []);

  function choose(next: View) {
    setView(next);
    setSceneReady(false);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage may be blocked */
    }
  }

  return (
    <div className={cn("flex flex-col gap-3", fill && "h-full min-h-0")}>
      <div className="flex items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-2" aria-label="Agenten">
          {agents.map((agent) => (
            <AgentChip key={agent.id} agent={agent} activity={states[agent.id]?.activity ?? "idle"} simulation={simulation} selected={selectedId === agent.id} onSelect={onSelect} />
          ))}
        </ul>
        {webgl ? (
          <div role="group" aria-label="Ansicht" className="flex shrink-0 overflow-hidden rounded-md border border-border text-xs">
            {(["3d", "2d"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => choose(option)}
                className={cn("px-3 py-1 uppercase focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", view === option ? "bg-primary text-primary-foreground" : "hover:bg-accent")}
              >
                {option}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className={cn("overflow-hidden rounded-xl border border-border", fill && "min-h-80 flex-1")}>
        {view === "3d" ? (
          <div tabIndex={0} role="application" aria-label="Agenten-Büro: ziehen zum Bewegen, rechte Maustaste oder Q und E zum Drehen, Mausrad oder Plus und Minus zum Zoomen, Pfeiltasten" onKeyDown={cameraKeys(camera)} className={cn("relative w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", fill ? "h-full" : "h-[22rem] sm:h-[min(70dvh,42rem)] sm:min-h-80")}>
            <SceneBoundary
              onError={() => {
                toast.error("3D-Ansicht nicht möglich, das Büro wechselt auf 2D.");
                setView("2d");
              }}
            >
              <OfficeScene team={team} simulation={simulation} selectedId={selectedId} onSelect={onSelect} labels={labels} camera={camera} onReady={markReady} board={board} />
            </SceneBoundary>
            {sceneReady ? null : (
              <div role="status" className="absolute inset-0 flex items-center justify-center bg-muted text-sm text-muted-foreground">
                Büro wird geladen …
              </div>
            )}
            <FigureLabels agents={agents} states={states} simulation={simulation} selectedId={selectedId} elements={labels} />
            <CameraBar plan={simulation.plan} camera={camera} />
          </div>
        ) : view === "2d" ? (
          <div className={cn("bg-muted", fill ? "h-full" : "h-[min(70dvh,42rem)]")}>
            <OfficeMap agents={agents} states={states} simulation={simulation} selectedId={selectedId} onSelect={onSelect} />
          </div>
        ) : (
          <div className="h-80" />
        )}
      </div>
    </div>
  );
}
