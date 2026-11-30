"use client";

import { useEffect, useRef, type RefObject } from "react";
import { cn } from "@ugur/core";
import type { AgentSummary } from "../../types";
import type { Caption } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";
import { CAPTION_LABEL } from "./captions";
import type { LabelAnchors } from "./labels";

interface FigureLabelsProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  captions: Readonly<Record<string, Caption>>;
  selectedId: string | null;
  anchors: RefObject<LabelAnchors>;
}

/**
 * Name, state and speech bubble of every figure as ordinary DOM above the 3D canvas. Text and
 * state come from React; only the position is moved imperatively, once per frame, because it
 * changes faster than React should render. Agents on a pause show only their name, so work stands out.
 */
export function FigureLabels({ agents, states, captions, selectedId, anchors }: FigureLabelsProps) {
  const elements = useRef(new Map<string, HTMLDivElement>());

  useEffect(() => {
    let frame = 0;
    const place = () => {
      for (const [id, element] of elements.current) {
        const anchor = anchors.current?.[id];
        element.style.visibility = anchor?.visible ? "visible" : "hidden";
        if (anchor) element.style.transform = `translate(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
      frame = requestAnimationFrame(place);
    };
    frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  }, [anchors]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {agents.map((agent) => {
        const state = states[agent.id];
        const activity = state?.activity ?? "idle";
        const caption = captions[agent.id];
        const detailed = activity !== "idle" || caption === "handoff" || caption === "toMeeting" || selectedId === agent.id;
        return (
          <div
            key={agent.id}
            ref={(element) => {
              if (element) elements.current.set(agent.id, element);
              else elements.current.delete(agent.id);
            }}
            className={cn("invisible absolute left-0 top-0 flex flex-col items-center gap-1 whitespace-nowrap select-none", detailed && "z-10")}
          >
            {state?.bubble ? <div className="max-w-56 truncate rounded-md border border-border bg-card px-2 py-1 text-xs shadow-sm">{state.bubble}</div> : null}
            {activity === "waiting" ? <span className="text-xl font-bold leading-none text-primary">!</span> : null}
            <div className={cn("rounded px-1.5 py-0.5 text-center", detailed ? "bg-background/90 text-xs shadow-sm" : "bg-background/60 text-[0.6875rem]")}>
              <span className={detailed ? "font-semibold" : "text-muted-foreground"}>{agent.name}</span>
              {detailed && caption ? <span className={cn("ml-1", activity === "error" ? "rounded bg-destructive px-1 text-destructive-foreground" : "text-muted-foreground")}>{CAPTION_LABEL[caption]}</span> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
