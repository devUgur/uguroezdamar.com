"use client";

import { createContext, useContext } from "react";
import { cn } from "@ugur/core";
import { Avatar, AvatarBadge, AvatarFallback, AvatarImage } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { roomOfRole, type RoomKind } from "../../world/rooms";
import type { AgentActivity } from "../office/agentState";

/** Pictures of the team by agent id, drawn from the figures of the world. */
export const Portraits = createContext<Readonly<Record<string, string>>>({});

/** Written out, so Tailwind finds the classes. */
const TINT: Record<RoomKind, string> = {
  forum: "bg-room-forum/25",
  command: "bg-room-command/25",
  planning: "bg-room-planning/25",
  dev: "bg-room-dev/25",
  server: "bg-room-server/25",
  qa: "bg-room-qa/25",
  lounge: "bg-room-lounge/25",
  archive: "bg-room-archive/25",
  models: "bg-room-models/25",
};

const MARK: Record<AgentActivity, string> = { idle: "bg-muted-foreground", working: "bg-room-dev", waiting: "bg-room-planning", error: "bg-destructive" };

interface AgentAvatarProps {
  agent: Pick<AgentSummary, "id" | "name" | "role">;
  /** Adds a mark for the activity; the word for it stands beside the avatar. */
  activity?: AgentActivity;
  size?: "sm" | "default" | "lg";
  className?: string;
}

/** The face of an agent as it walks through the office, its initials until the picture is drawn. */
export function AgentAvatar({ agent, activity, size = "default", className }: AgentAvatarProps) {
  const portrait = useContext(Portraits)[agent.id];
  const initials = agent.name
    .split(/[\s-]+/)
    .map((word) => word[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar size={size} aria-hidden className={TINT[roomOfRole(agent.role)]}>
        {portrait ? <AvatarImage src={portrait} alt="" /> : null}
        <AvatarFallback className="bg-transparent text-xs">{initials}</AvatarFallback>
      </Avatar>
      {activity ? <AvatarBadge className={cn("size-2.5", MARK[activity], activity === "working" && "motion-safe:animate-pulse")} /> : null}
    </span>
  );
}
