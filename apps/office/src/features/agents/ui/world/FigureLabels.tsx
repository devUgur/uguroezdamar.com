"use client";

import { memo, useMemo, type RefObject } from "react";
import { AudioLinesIcon, EarIcon } from "lucide-react";
import { cn } from "@ugur/core";
import type { WaitReason } from "../../../../lib/wait";
import type { AgentSummary, OfficeScope } from "../../types";
import type { OfficeSimulation } from "../../world/simulation";
import type { ShownBubble } from "../bubbles/bubbles";
import { SpeechBubbles } from "../bubbles/SpeechBubbles";
import { ProjectName } from "../projects/marks";
import type { AgentLiveState } from "../office/agentState";
import { useTalkPresence, type TalkPart } from "../talk/presence";
import { CAPTION_LABEL } from "./captions";
import type { NameTags } from "../hud/stagePrefs";
import { wearsName, type LabelElements } from "./labels";
import { useCaption } from "./useOfficeSimulation";

interface LabelProps {
  agent: AgentSummary;
  state: AgentLiveState | undefined;
  simulation: OfficeSimulation;
  selected: boolean;
  /** Under the pointer: named like whoever is selected. */
  hovered: boolean;
  elements: RefObject<LabelElements>;
  /** Rising speech bubbles; undefined while they are switched off, and the short bubble of the state is shown. */
  bubbles: readonly ShownBubble[] | undefined;
  /** Names by person, for whoever a bubble is said to. */
  names: Readonly<Record<string, string>>;
  /** A click on a bubble. */
  onOpen?: (bubble: ShownBubble) => void;
  /** Only the newest few short lines over the head. */
  compact: boolean;
  /** Only the bubbles: the names are switched off. */
  nameless: boolean;
  /** The project of the ticket at hand. */
  projectId: string | null;
  /** That project is not the one of the scope. */
  elsewhere: boolean;
  /** The owner talks with this person aloud: whether they speak or listen at this moment. */
  talk: TalkPart | null;
  /** Why they have no work; shown while they are free and chosen or under the pointer (masterplan R3). */
  reason: WaitReason | null;
}

const NONE: readonly ShownBubble[] = [];

/** Agents on a pause show only their name, so work stands out. */
const Label = memo(function Label({ agent, state, simulation, selected, hovered, elements, bubbles, names, onOpen, compact, nameless, projectId, elsewhere, talk, reason }: LabelProps) {
  const caption = useCaption(simulation, agent.id);
  const activity = state?.activity ?? "idle";
  const detailed = activity !== "idle" || caption === "handoff" || caption === "toMeeting" || selected || hovered || talk !== null;
  const why = activity === "idle" && (selected || hovered) && !talk ? reason : null;
  // Compact: one line over every head, so neighbours do not cover each other; whoever is chosen or under the pointer
  // shows the few before it, too.
  const lines = bubbles && compact && !selected && !hovered ? bubbles.slice(-1) : bubbles;
  return (
    <div
      ref={(element) => {
        if (element) elements.current.set(agent.id, element);
        else elements.current.delete(agent.id);
      }}
      className={cn("invisible absolute left-0 top-0 flex flex-col items-center gap-1 whitespace-nowrap will-change-transform select-none", detailed && "z-10", elsewhere && !selected && "opacity-45")}
    >
      {lines ? <SpeechBubbles bubbles={lines} speaker={agent} names={names} onOpen={onOpen} compact={compact} /> : null}
      {!bubbles && state?.bubble ? <div className="max-w-56 truncate rounded-md border border-border bg-card px-2 py-1 text-xs shadow-sm">{state.bubble}</div> : null}
      {activity === "waiting" ? <span className="text-xl font-bold leading-none text-primary">!</span> : null}
      {talk ? (
        <span className={cn("flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium shadow-sm", talk === "talk" ? "bg-primary text-primary-foreground" : "border border-border bg-card text-muted-foreground")}>
          {talk === "talk" ? <AudioLinesIcon className="size-3 motion-safe:animate-pulse" /> : <EarIcon className="size-3" />}
          {talk === "talk" ? "spricht mit dir" : "hört dir zu"}
        </span>
      ) : null}
      <div className={cn("rounded px-1.5 py-0.5 text-center", nameless && "hidden", detailed ? "bg-background/90 text-xs shadow-sm" : "bg-background/60 text-[0.6875rem]")}>
        <span className={detailed ? "font-semibold" : "text-muted-foreground"}>{agent.name}</span>
        {detailed && caption && !talk ? <span className={cn("ml-1", activity === "error" ? "rounded bg-destructive px-1 text-destructive-foreground" : "text-muted-foreground")}>{CAPTION_LABEL[caption]}</span> : null}
        {projectId && activity !== "idle" ? <ProjectName id={projectId} className="flex max-w-40 justify-center text-[0.6875rem] text-muted-foreground" /> : null}
        {why ? (
          <span className="mt-0.5 block w-56 whitespace-normal text-[0.6875rem] leading-snug text-muted-foreground">
            <span className="font-medium text-foreground">{why.label}</span>
            <span className="line-clamp-3">{why.text}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
});

interface FigureLabelsProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  selectedId: string | null;
  /** The figure under the pointer, or null. */
  hoveredId: string | null;
  elements: RefObject<LabelElements>;
  /** Who wears a name tag (Settings → Darstellung). */
  mode: NameTags;
  /** Speech bubbles by person; null while they are switched off. */
  bubbles: Readonly<Record<string, readonly ShownBubble[]>> | null;
  /** The project everybody works in, by person. */
  work: Readonly<Record<string, string | null>>;
  /** Why whoever is free has no work, by person. */
  reasons?: Readonly<Record<string, WaitReason>>;
  scope: OfficeScope;
  /** A click on somebody's bubble: where it leads is the bubble's (`goalOf`). */
  onBubble?: (bubble: ShownBubble) => void;
  /** Only the newest few short lines over a head. */
  compact?: boolean;
}

/** Name, state and speech bubble of every figure as ordinary DOM above the 3D canvas; the scene moves them. */
export function FigureLabels({ agents, states, simulation, selectedId, hoveredId, elements, mode, bubbles, work, reasons, scope, onBubble, compact = false }: FigureLabelsProps) {
  const talk = useTalkPresence();
  const named = (id: string) => wearsName({ mode, selected: id === selectedId, hovered: id === hoveredId, busy: (states[id]?.activity ?? "idle") !== "idle" });
  // Whoever speaks or waits for the owner is shown also without a name: then only the bubbles or the "!".
  const shown = agents.filter(({ id }) => named(id) || bubbles?.[id]?.length || states[id]?.activity === "waiting" || talk?.partner === id);
  // A developer at a seat is also found by his role, which is how the API names him.
  const names = useMemo(() => Object.fromEntries(agents.flatMap(({ id, name }) => [[id.split("@")[0] ?? id, name], [id, name]])), [agents]);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {shown.map((agent) => (
        <Label
          key={agent.id}
          agent={agent}
          state={states[agent.id]}
          simulation={simulation}
          selected={selectedId === agent.id}
          hovered={hoveredId === agent.id}
          elements={elements}
          bubbles={bubbles ? (bubbles[agent.id] ?? NONE) : undefined}
          names={names}
          onOpen={onBubble}
          compact={compact}
          nameless={!named(agent.id) && talk?.partner !== agent.id}
          projectId={work[agent.id] ?? null}
          talk={talk?.partner === agent.id ? talk.part : null}
          reason={reasons?.[agent.id] ?? null}
          elsewhere={Boolean(scope && work[agent.id] && work[agent.id] !== scope && (states[agent.id]?.activity ?? "idle") !== "idle")}
        />
      ))}
    </div>
  );
}
