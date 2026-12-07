/** What an agent does, as the office shows it. */
export type AgentActivity = "idle" | "working" | "waiting" | "error";

/**
 * The events that change what an agent does. Every other event (a handoff, a board update, a check that ran) says
 * something about the work, not about the agent, and leaves its activity alone: treating those as "idle" made a figure
 * leave its desk in the middle of a run. apps/office keeps the same table (agentState.ts); a test compares both.
 */
export const ACTIVITY_BY_EVENT: Readonly<Record<string, AgentActivity>> = {
  user_message: "working",
  thinking: "working",
  model_result: "working",
  tool_call: "working",
  tool_result: "working",
  stage_paused: "working",
  // The search for a free model and a run taken up after a restart: the agent works, it has not stopped.
  model_attempt: "working",
  run_resumed: "working",
  approval_decided: "working",
  approval_requested: "waiting",
  error: "error",
  budget_blocked: "error",
  // The models are busy: the agent waits at rest, the workflow wakes it again (port.ts, MODELS_BUSY).
  models_busy: "idle",
  message: "idle",
  stopped: "idle",
};

/** A coding run on the owner's machine has no model events of its own: its phases say when it starts and ends. */
const LOCAL_PHASES: Readonly<Record<string, AgentActivity>> = { started: "working", progress: "working", committed: "idle", discarded: "idle", lost: "idle" };

/** The event types a query for an agent's current activity has to read. */
export const ACTIVITY_EVENT_TYPES: readonly string[] = [...Object.keys(ACTIVITY_BY_EVENT), "local_implementation"];

/** Events in the middle of a run: they show that the agent works, not since when. */
const CONTINUES: ReadonlySet<string> = new Set(["thinking", "model_result", "model_attempt", "tool_call", "tool_result", "stage_paused", "run_resumed"]);

/** Whether an activity begins with this event, as far as the event alone can tell. */
export function beginsActivity(type: string | null | undefined, phase?: unknown): boolean {
  return Boolean(type) && !CONTINUES.has(type ?? "") && !(type === "local_implementation" && phase === "progress");
}

/** The activity after an event, or null when the event does not change it. */
export function activityOfEvent(type: string | null | undefined, phase?: unknown): AgentActivity | null {
  if (!type) return null;
  if (type === "local_implementation") return LOCAL_PHASES[String(phase)] ?? null;
  return ACTIVITY_BY_EVENT[type] ?? null;
}

/** The `phase` of an event's data. */
export function phaseOf(data: unknown): string | undefined {
  const phase = data && typeof data === "object" ? (data as { phase?: unknown }).phase : undefined;
  return typeof phase === "string" ? phase : undefined;
}

/** The same for data as it is stored, as JSON text. */
export function storedPhaseOf(data: string | null | undefined): string | undefined {
  if (!data) return undefined;
  try {
    return phaseOf(JSON.parse(data));
  } catch {
    return undefined;
  }
}
