import { cn } from "@ugur/core";
import type { AgentActivity } from "../office/agentState";

const DOT: Record<AgentActivity, string> = {
  idle: "border border-muted-foreground",
  working: "bg-room-dev",
  waiting: "bg-room-planning",
  error: "bg-destructive",
};

/** State of an agent as a mark; the word always stands beside it. */
export function ActivityDot({ activity }: { activity: AgentActivity }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[activity], activity === "working" && "motion-safe:animate-pulse")} />;
}
