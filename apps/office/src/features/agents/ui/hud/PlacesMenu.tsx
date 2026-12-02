"use client";

import { memo, useState, type RefObject } from "react";
import { cn } from "@ugur/core";
import { BrainIcon, ChartColumnIcon, ChevronUpIcon, DatabaseIcon, FolderGit2Icon, HouseIcon, MapPinIcon, NavigationIcon, PlugIcon, ServerIcon, ShieldCheckIcon, SquareKanbanIcon, type LucideIcon } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { ROOM_DUTIES, roomOfRole, type RoomKind } from "../../world/rooms";
import type { OfficeSimulation } from "../../world/simulation";
import type { CameraApi } from "../world/CameraRig";
import { AgentAvatar } from "./AgentAvatar";

/** What one can do in a room besides looking at it. */
export type PlaceAction = "board" | "projects" | "usage" | "approvals" | "machines" | "tools" | "models" | "data";

interface PlacesMenuProps {
  simulation: OfficeSimulation;
  agents: AgentSummary[];
  camera: RefObject<CameraApi | null>;
  onSelect: (id: string) => void;
  onAction: (action: PlaceAction) => void;
}

/** Written out, so Tailwind finds the classes. */
const DOT: Record<RoomKind, string> = {
  forum: "bg-room-forum",
  command: "bg-room-command",
  planning: "bg-room-planning",
  dev: "bg-room-dev",
  server: "bg-room-server",
  qa: "bg-room-qa",
  lounge: "bg-room-lounge",
  archive: "bg-room-archive",
  models: "bg-room-models",
};

const ACTIONS: Partial<Record<RoomKind, { action: PlaceAction; label: string; icon: LucideIcon }[]>> = {
  command: [{ action: "approvals", label: "Freigaben", icon: ShieldCheckIcon }],
  planning: [{ action: "board", label: "Tafel öffnen", icon: SquareKanbanIcon }],
  dev: [
    { action: "projects", label: "Projekte", icon: FolderGit2Icon },
    { action: "machines", label: "Rechner verbinden", icon: ServerIcon },
  ],
  server: [
    { action: "tools", label: "Dienste anschließen", icon: PlugIcon },
    { action: "data", label: "Daten", icon: DatabaseIcon },
    { action: "usage", label: "Verbrauch", icon: ChartColumnIcon },
  ],
  archive: [{ action: "projects", label: "Projekte", icon: FolderGit2Icon }],
  models: [{ action: "models", label: "Modelle", icon: BrainIcon }],
};

/** The rooms: each opens what is there, who is there, and flies to it. */
export const PlacesMenu = memo(function PlacesMenu({ simulation, agents, camera, onSelect, onAction }: PlacesMenuProps) {
  // Who is where changes all the time; the menu shows the moment it was opened.
  const [present, setPresent] = useState<Readonly<Record<string, string>>>({});
  const { rooms } = simulation.plan;
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) setPresent(Object.fromEntries(agents.map((agent) => [agent.id, simulation.roomOf(agent.id) ?? ""])));
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="h-9 py-0 shadow-sm">
          <MapPinIcon data-icon="inline-start" />
          Räume
          <ChevronUpIcon data-icon="inline-end" className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={() => camera.current?.overview()}>
            <HouseIcon />
            Ganzes Büro
            <DropdownMenuShortcut>Pos1</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {rooms.map((room) => {
            const here = agents.filter((agent) => present[agent.id] === room.id);
            const owners = agents.filter((agent) => roomOfRole(agent.role) === room.kind);
            const extras = ACTIONS[room.kind] ?? [];
            const fly = () => camera.current?.flyTo(room.center);
            return (
              <DropdownMenuSub key={room.id}>
                <DropdownMenuSubTrigger onClick={fly}>
                  <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", DOT[room.kind])} />
                  <span className="flex-1 truncate">{room.label}</span>
                  {here.length ? <span className="font-mono text-xs text-muted-foreground">{here.length}</span> : null}
                </DropdownMenuSubTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuSubContent className="w-64">
                    <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{ROOM_DUTIES[room.kind]}</DropdownMenuLabel>
                    {owners.length ? <p className="px-2 pb-1.5 text-xs">Zuständig: {owners.map((agent) => agent.name).join(", ")}</p> : null}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={fly}>
                      <NavigationIcon />
                      Hinfliegen
                    </DropdownMenuItem>
                    {extras.map((extra) => (
                      <DropdownMenuItem key={extra.action} onSelect={() => onAction(extra.action)}>
                        <extra.icon />
                        {extra.label}
                      </DropdownMenuItem>
                    ))}
                    {here.length ? (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Gerade hier</DropdownMenuLabel>
                        {here.map((agent) => (
                          <DropdownMenuItem key={agent.id} onSelect={() => onSelect(agent.id)}>
                            <AgentAvatar agent={agent} size="sm" />
                            <span className="truncate">{agent.name}</span>
                          </DropdownMenuItem>
                        ))}
                      </>
                    ) : null}
                  </DropdownMenuSubContent>
                </DropdownMenuPortal>
              </DropdownMenuSub>
            );
          })}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
