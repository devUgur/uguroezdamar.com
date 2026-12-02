"use client";

import { useEffect, useRef, type RefObject } from "react";
import { cn } from "@ugur/core";
import type { AgentSummary } from "../../types";
import type { Floorplan } from "../../world/floorplan";
import { hexCorners } from "../../world/hex";
import type { RoomKind } from "../../world/rooms";
import type { Activity, OfficeSimulation } from "../../world/simulation";
import type { AgentLiveState } from "../office/agentState";
import { CAPTION_LABEL } from "./captions";
import { useCaption } from "./useOfficeSimulation";

interface OfficeMapProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

/** Pixels per meter in the drawing. */
const SCALE = 40;

/** Written out, so Tailwind finds the classes. */
const ROOM_FILL: Record<RoomKind, string> = {
  forum: "fill-room-forum/10 stroke-room-forum",
  command: "fill-room-command/15 stroke-room-command",
  planning: "fill-room-planning/15 stroke-room-planning",
  dev: "fill-room-dev/15 stroke-room-dev",
  server: "fill-room-server/15 stroke-room-server",
  qa: "fill-room-qa/15 stroke-room-qa",
  lounge: "fill-room-lounge/15 stroke-room-lounge",
  archive: "fill-room-archive/15 stroke-room-archive",
  models: "fill-room-models/15 stroke-room-models",
};

const degrees = (yaw: number) => (-yaw * 180) / Math.PI;

function Rooms({ plan }: { plan: Floorplan }) {
  return (
    <>
      {plan.rooms.map((room) => (
        <g key={room.id}>
          <polygon points={hexCorners(room.center).map(({ x, z }) => `${x * SCALE},${z * SCALE}`).join(" ")} className={cn("stroke-2", ROOM_FILL[room.kind])} />
          <text x={room.center.x * SCALE} y={(room.center.z + 2.4) * SCALE} textAnchor="middle" className="fill-muted-foreground font-serif text-base">
            {room.label}
          </text>
        </g>
      ))}
      {plan.doorways.map((door) => (
        <rect key={`${door.x},${door.z}`} x={-30} y={-9} width={60} height={18} className="fill-background" transform={`translate(${door.x * SCALE} ${door.z * SCALE}) rotate(${degrees(door.yaw)})`} />
      ))}
      {plan.obstacles.map((box, index) => (
        <rect
          key={index}
          x={(-box.width * SCALE) / 2}
          y={(-box.depth * SCALE) / 2}
          width={box.width * SCALE}
          height={box.depth * SCALE}
          rx={5}
          className="fill-card stroke-foreground/30"
          transform={`translate(${box.x * SCALE} ${box.z * SCALE}) rotate(${degrees(box.yaw)})`}
        />
      ))}
    </>
  );
}

interface MapFigureProps {
  agent: AgentSummary;
  activity: Activity;
  simulation: OfficeSimulation;
  selected: boolean;
  figures: RefObject<Map<string, SVGGElement>>;
  onSelect: (id: string) => void;
}

function MapFigure({ agent, activity, simulation, selected, figures, onSelect }: MapFigureProps) {
  const caption = useCaption(simulation, agent.id);
  return (
    <g
      ref={(element) => {
        if (element) figures.current.set(agent.id, element);
        else figures.current.delete(agent.id);
      }}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${agent.name}${caption ? `, ${CAPTION_LABEL[caption]}` : ""}`}
      className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
      onClick={() => onSelect(agent.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") onSelect(agent.id);
      }}
    >
      <circle r={13} className={cn("stroke-background stroke-2", activity === "error" ? "fill-destructive" : activity === "idle" ? "fill-muted-foreground" : "fill-primary", selected && "stroke-ring stroke-4")} />
      <text y={-20} textAnchor="middle" className="fill-foreground text-sm">
        {agent.name}
      </text>
      {activity === "waiting" ? (
        <text y={6} textAnchor="middle" className="fill-primary-foreground text-base font-bold">
          !
        </text>
      ) : null}
    </g>
  );
}

/** The office from above, for browsers without 3D: the same plan and the same simulation, drawn flat. */
export function OfficeMap({ agents, states, simulation, selectedId, onSelect }: OfficeMapProps) {
  const figures = useRef(new Map<string, SVGGElement>());
  const { plan } = simulation;

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const draw = () => {
      if (reduced) simulation.settle(Date.now());
      else simulation.advance(Date.now());
      for (const [id, element] of figures.current) {
        const view = simulation.view(id);
        element.style.display = view ? "" : "none";
        if (view) element.setAttribute("transform", `translate(${(view.position.x * SCALE).toFixed(1)} ${(view.position.z * SCALE).toFixed(1)})`);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [simulation]);

  const { minX, maxX, minZ, maxZ } = plan.bounds;
  const box = [minX - 0.5, minZ - 0.5, maxX - minX + 1, maxZ - minZ + 1].map((value) => value * SCALE);
  return (
    <svg viewBox={box.join(" ")} className="h-full max-h-full w-full select-none" role="group" aria-label="Agenten-Büro">
      <Rooms plan={plan} />
      {agents.map((agent) => (
        <MapFigure key={agent.id} agent={agent} activity={states[agent.id]?.activity ?? "idle"} simulation={simulation} selected={selectedId === agent.id} figures={figures} onSelect={onSelect} />
      ))}
    </svg>
  );
}
