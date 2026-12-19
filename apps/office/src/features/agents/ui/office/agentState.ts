/** What a figure in the office shows, derived only from the agent's events. */
export type AgentActivity = "idle" | "working" | "waiting" | "error";

export interface AgentLiveState {
  activity: AgentActivity;
  /** When the activity began (ms); 0: not known, long ago. */
  since: number;
  /** Short speech bubble; empty when the agent has nothing to say. */
  bubble: string;
}

/**
 * The events that change what an agent does, as in the API (apps/api/src/office/activity.ts; a test compares both).
 * Any other event says something about the work and leaves the activity alone.
 */
export const ACTIVITY_BY_EVENT: Readonly<Record<string, AgentActivity>> = {
  user_message: "working",
  thinking: "working",
  model_result: "working",
  tool_call: "working",
  tool_result: "working",
  stage_paused: "working",
  model_attempt: "working",
  run_resumed: "working",
  approval_decided: "working",
  approval_requested: "waiting",
  error: "error",
  budget_blocked: "error",
  models_busy: "idle",
  message: "idle",
  stopped: "idle",
};

const LOCAL_PHASES: Readonly<Record<string, AgentActivity>> = { started: "working", progress: "working", committed: "idle", discarded: "idle", lost: "idle" };

/** The activity after an event, or null when the event does not change it. */
export function activityOf(eventType: string | null, phase?: unknown): AgentActivity | null {
  if (!eventType) return null;
  if (eventType === "local_implementation") return LOCAL_PHASES[String(phase)] ?? null;
  return ACTIVITY_BY_EVENT[eventType] ?? null;
}

/** A state nobody ended (a crashed run, an old error) does not hold a figure at its desk for days. */
const STALE_AFTER_MS: Partial<Record<AgentActivity, number>> = { working: 60 * 60_000, error: 30 * 60_000, waiting: 24 * 60 * 60_000 };

/** `seenAt`: when the agent was last heard of (ms), 0 if not known. */
export function currentActivity(activity: AgentActivity, seenAt: number, now: number): AgentActivity {
  const limit = STALE_AFTER_MS[activity];
  return limit !== undefined && seenAt > 0 && now - seenAt > limit ? "idle" : activity;
}

function short(text: unknown, length = 42): string {
  const value = typeof text === "string" ? text.replace(/\s+/g, " ").trim() : "";
  return value.length > length ? `${value.slice(0, length - 1)}…` : value;
}

/** The bubble for one event; undefined keeps the current one. */
export function bubbleOf(eventType: string, data: Record<string, unknown>): string | undefined {
  switch (eventType) {
    case "user_message":
      return "Neuer Auftrag";
    case "thinking":
      return "denkt …";
    case "tool_call":
      return short(data.tool);
    case "approval_requested":
      return "Freigabe nötig!";
    case "message":
      return short(data.text);
    case "error":
      return "Fehler";
    case "budget_blocked":
      return "Budget aufgebraucht";
    case "stopped":
      return "gestoppt";
    default:
      return undefined;
  }
}

export const ACTIVITY_LABEL: Record<AgentActivity, string> = {
  idle: "bereit",
  working: "arbeitet",
  waiting: "wartet auf Freigabe",
  error: "Fehler",
};
