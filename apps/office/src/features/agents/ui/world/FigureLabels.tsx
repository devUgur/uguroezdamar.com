"use client";

import { memo, type RefObject } from "react";
import { cn } from "@ugur/core";
import type { AgentSummary } from "../../types";
import type { OfficeSimulation } from "../../world/simulation";
import type { ShownBubble } from "../bubbles/bubbles";
import { SpeechBubbles } from "../bubbles/SpeechBubbles";
import type { AgentLiveState } from "../office/agentState";
import { CAPTION_LABEL } from "./captions";
import type { LabelElements } from "./labels";
import { useCaption } from "./useOfficeSimulation";

interface LabelProps {
  agent: AgentSummary;
  state: AgentLiveState | undefined;
  simulation: OfficeSimulation;
  selected: boolean;
  elements: RefObject<LabelElements>;
  /** Rising speech bubbles; undefined while they are switched off, and the short bubble of the state is shown. */
  bubbles: readonly ShownBubble[] | undefined;
  /** Only the bubbles: the names are switched off. */
  nameless: boolean;
}

const NONE: readonly ShownBubble[] = [];

/** Agents on a pause show only their name, so work stands out. */
const Label = memo(function Label({ agent, state, simulation, selected, elements, bubbles, nameless }: LabelProps) {
  const caption = useCaption(simulation, agent.id);
  const activity = state?.activity ?? "idle";
  const detailed = activity !== "idle" || caption === "handoff" || caption === "toMeeting" || selected;
  return (
    <div
      ref={(element) => {
        if (element) elements.current.set(agent.id, element);
        else elements.current.delete(agent.id);
      }}
      className={cn("invisible absolute left-0 top-0 flex flex-col items-center gap-1 whitespace-nowrap will-change-transform select-none", detailed && "z-10")}
    >
      {bubbles ? <SpeechBubbles bubbles={bubbles} /> : null}
      {!bubbles && state?.bubble ? <div className="max-w-56 truncate rounded-md border border-border bg-card px-2 py-1 text-xs shadow-sm">{state.bubble}</div> : null}
      {activity === "waiting" ? <span className="text-xl font-bold leading-none text-primary">!</span> : null}
      <div className={cn("rounded px-1.5 py-0.5 text-center", nameless && "hidden", detailed ? "bg-background/90 text-xs shadow-sm" : "bg-background/60 text-[0.6875rem]")}>
        <span className={detailed ? "font-semibold" : "text-muted-foreground"}>{agent.name}</span>
        {detailed && caption ? <span className={cn("ml-1", activity === "error" ? "rounded bg-destructive px-1 text-destructive-foreground" : "text-muted-foreground")}>{CAPTION_LABEL[caption]}</span> : null}
      </div>
    </div>
  );
});

interface FigureLabelsProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  selectedId: string | null;
  elements: RefObject<LabelElements>;
  /** Everybody, only who works or waits, or nobody. */
  mode: "all" | "work" | "none";
  /** Speech bubbles by person; null while they are switched off. */
  bubbles: Readonly<Record<string, readonly ShownBubble[]>> | null;
}

/** Name, state and speech bubble of every figure as ordinary DOM above the 3D canvas; the scene moves them. */
export function FigureLabels({ agents, states, simulation, selectedId, elements, mode, bubbles }: FigureLabelsProps) {
  const named = (id: string) => mode === "all" || (mode === "work" && (id === selectedId || (states[id]?.activity ?? "idle") !== "idle"));
  // Whoever speaks is shown, also when names are off: then only the bubbles.
  const shown = agents.filter(({ id }) => named(id) || bubbles?.[id]?.length);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {shown.map((agent) => (
        <Label
          key={agent.id}
          agent={agent}
          state={states[agent.id]}
          simulation={simulation}
          selected={selectedId === agent.id}
          elements={elements}
          bubbles={bubbles ? (bubbles[agent.id] ?? NONE) : undefined}
          nameless={!named(agent.id)}
        />
      ))}
    </div>
  );
}
