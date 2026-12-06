"use client";

import { memo } from "react";
import { PanelRightOpenIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { AgentAvatar } from "./AgentAvatar";

interface InspectorPillProps {
  /** Who is selected in the world. */
  agent: AgentSummary | null;
  state: AgentLiveState | undefined;
  ticket: string | undefined;
  onOpen: () => void;
}

/** What is left of the inspector while it is closed: who is selected, in one line, and the way to the rest. */
export const InspectorPill = memo(function InspectorPill({ agent, state, ticket, onOpen }: InspectorPillProps) {
  if (!agent) return null;
  const activity = state?.activity ?? "idle";
  return (
    <Button type="button" variant="outline" onClick={onOpen} aria-label={`${agent.name} im Inspector öffnen`} className="pointer-events-auto h-auto max-w-72 gap-3 rounded-xl bg-background p-1.5 shadow-lg @md/stage:py-2 @md/stage:pr-3 @md/stage:pl-2">
      <AgentAvatar agent={agent} activity={activity} size="lg" />
      {/* Where the stage is narrow, the face alone says who it is; the name is in its label. */}
      <span className="hidden min-w-0 text-left leading-tight @md/stage:grid">
        <span className="truncate font-medium">{agent.name}</span>
        <span className="truncate text-xs font-normal text-muted-foreground">{ticket ?? ACTIVITY_LABEL[activity]}</span>
      </span>
      <PanelRightOpenIcon className="ml-1 hidden text-muted-foreground @md/stage:block" />
    </Button>
  );
});
