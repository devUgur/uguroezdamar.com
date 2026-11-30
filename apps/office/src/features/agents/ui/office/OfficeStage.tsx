"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { cn } from "@ugur/core";
import { toast } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import type { Caption, OfficeSimulation } from "../../world/simulation";
import { CAPTION_LABEL } from "../world/captions";
import { FigureLabels } from "../world/FigureLabels";
import type { OfficeWallBoard } from "../world/fixtures/Board";
import type { LabelAnchors } from "../world/labels";
import { OfficeMap } from "../world/OfficeMap";
import { SceneBoundary } from "../world/SceneBoundary";
import { canUseWebGL } from "../world/webgl";
import { ACTIVITY_LABEL, type AgentLiveState } from "./agentState";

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
  captions: Readonly<Record<string, Caption>>;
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

/** The office as 3D scene or flat map of the same simulation, with the agents also as buttons for keyboard and touch. */
export function OfficeStage({ agents, states, simulation, captions, selectedId, onSelect, fill = false, board }: OfficeStageProps) {
  const [view, setView] = useState<View | null>(null);
  const [webgl, setWebgl] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const anchors = useRef<LabelAnchors>({});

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
          {agents.map((agent) => {
            const activity = states[agent.id]?.activity ?? "idle";
            const caption = captions[agent.id];
            return (
              <li key={agent.id}>
                <button
                  type="button"
                  aria-pressed={selectedId === agent.id}
                  onClick={() => onSelect(agent.id)}
                  className={cn(
                    "rounded-full border border-border px-3 py-1 text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    selectedId === agent.id && "bg-accent text-accent-foreground",
                  )}
                >
                  {agent.name} · {activity === "idle" && caption ? CAPTION_LABEL[caption] : ACTIVITY_LABEL[activity]}
                </button>
              </li>
            );
          })}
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
          <div className={cn("relative w-full", fill ? "h-full" : "h-[22rem] sm:h-[min(70dvh,42rem)] sm:min-h-80")}>
            <SceneBoundary
              onError={() => {
                toast.error("3D-Ansicht nicht möglich, das Büro wechselt auf 2D.");
                setView("2d");
              }}
            >
              <OfficeScene agents={agents} states={states} simulation={simulation} selectedId={selectedId} onSelect={onSelect} anchors={anchors} onReady={() => setSceneReady(true)} board={board} />
            </SceneBoundary>
            {sceneReady ? null : (
              <div role="status" className="absolute inset-0 flex items-center justify-center bg-muted text-sm text-muted-foreground">
                Büro wird geladen …
              </div>
            )}
            <FigureLabels agents={agents} states={states} captions={captions} selectedId={selectedId} anchors={anchors} />
          </div>
        ) : view === "2d" ? (
          <div className={cn("bg-muted", fill ? "h-full" : "h-[min(70dvh,42rem)]")}>
            <OfficeMap agents={agents} states={states} simulation={simulation} captions={captions} selectedId={selectedId} onSelect={onSelect} />
          </div>
        ) : (
          <div className="h-80" />
        )}
      </div>
    </div>
  );
}
