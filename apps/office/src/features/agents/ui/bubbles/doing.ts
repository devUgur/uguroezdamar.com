import type { AgentEvent } from "../../types";
import { actionLine } from "./actions";
import { busyLine, cut, LOCAL_PHASE, type BubbleGoal, type BubbleTone } from "./bubbles";

/**
 * What somebody does at this moment, in one short line: the newest thing they started, kept until the next. Unlike the
 * bubbles it knows no filter and no queue; the list "Gerade aktiv" shows it for everybody who works.
 */
export interface Doing {
  text: string;
  tone: BubbleTone;
  goal: BubbleGoal;
  threadId: string | null;
  /** When it began (ms). */
  at: number;
}

type Draft = Pick<Doing, "text" | "tone" | "goal">;

const DOING_CHARS = 90;

/** What an event says somebody does now; null: it changes nothing (a tool's result, usage). */
export function doingOfEvent(type: string, data: Record<string, unknown>): Draft | null {
  const tool = (name: unknown, args: unknown): Draft => (name === "ask_owner" ? { text: "fragt dich etwas", tone: "alert", goal: "thread" } : { text: actionLine(name, args), tone: "tool", goal: "log" });
  switch (type) {
    case "user_message":
      return String(data.text ?? "").startsWith("[System]") ? null : { text: "liest deinen Auftrag", tone: "speech", goal: "thread" };
    case "thinking":
      return { text: "denkt nach", tone: "speech", goal: "log" };
    case "model_attempt":
      return { text: "sucht ein freies Modell", tone: "tool", goal: "log" };
    case "run_resumed":
      return { text: "macht nach einem Neustart weiter", tone: "tool", goal: "log" };
    case "tool_call":
      return tool(data.tool, data.args);
    case "coder_step":
      if (data.kind === "tool_call") return tool(data.tool, data.args);
      return data.kind === "text" ? { text: "schreibt", tone: "speech", goal: "thread" } : null;
    case "message":
      return { text: "hat geantwortet", tone: "speech", goal: "thread" };
    case "approval_requested":
      return { text: cut(`wartet auf deine Freigabe: ${String(data.summary ?? data.tool ?? "")}`, DOING_CHARS), tone: "alert", goal: "approvals" };
    case "error":
      return { text: cut(`Fehler: ${String(data.message ?? "unbekannt")}`, DOING_CHARS), tone: "alert", goal: "log" };
    case "budget_blocked":
      return { text: "Budget aufgebraucht", tone: "alert", goal: "log" };
    case "models_busy":
      return { text: busyLine(data.message), tone: "tool", goal: "log" };
    case "stopped":
      return { text: "gestoppt", tone: "alert", goal: "log" };
    case "local_implementation": {
      const text = LOCAL_PHASE[String(data.phase)];
      return text ? { text, tone: "tool", goal: "log" } : null;
    }
    default:
      return null;
  }
}

/** `doing` after `event` of `speaker`; the same object when nothing changed. */
export function doingAfter(doing: Readonly<Record<string, Doing>>, event: AgentEvent, speaker: string, now: number): Readonly<Record<string, Doing>> {
  const draft = doingOfEvent(event.type, event.data ?? {});
  if (!draft) return doing;
  const before = doing[speaker];
  if (before?.text === draft.text && before.goal === draft.goal) return doing;
  return { ...doing, [speaker]: { ...draft, threadId: event.threadId ?? before?.threadId ?? null, at: now } };
}

/** Somebody writes an answer: said once, not for every piece of text. */
export function writingNow(doing: Readonly<Record<string, Doing>>, speaker: string, threadId: string | null, now: number): Readonly<Record<string, Doing>> {
  const before = doing[speaker];
  if (before?.text === "schreibt eine Antwort") return doing;
  return { ...doing, [speaker]: { text: "schreibt eine Antwort", tone: "speech", goal: threadId ? "thread" : "log", threadId: threadId ?? before?.threadId ?? null, at: now } };
}
