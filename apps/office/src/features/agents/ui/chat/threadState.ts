/** Events after which the agent of a conversation is still at work, as in the API's activity of an agent. */
const WORKING = new Set(["user_message", "thinking", "model_result", "tool_call", "tool_result", "stage_paused", "approval_decided"]);

export interface ThreadMarker {
  label: string;
  /** Background of the dot that stands for it. */
  className: string;
}

/** What a conversation's last event says about it, as a dot: waiting, failed or working; nothing when it rests. */
export function threadMarker(lastEvent: string | null): ThreadMarker | null {
  if (!lastEvent) return null;
  if (lastEvent === "approval_requested") return { label: "wartet auf Freigabe", className: "bg-room-planning" };
  if (lastEvent === "error" || lastEvent === "budget_blocked") return { label: "Fehler", className: "bg-destructive" };
  if (lastEvent === "models_busy") return { label: "wartet auf ein freies Modell", className: "bg-room-planning" };
  if (WORKING.has(lastEvent)) return { label: "arbeitet", className: "bg-room-dev motion-safe:animate-pulse" };
  return null;
}
