"use client";

import { useCallback, useRef, useState } from "react";
import { eventsSince } from "../../actions";
import type { AgentEvent, Approval } from "../../types";
import { useLiveSocket } from "../live/useLiveSocket";

export interface ActivityLine {
  key: string;
  label: string;
  detail?: string;
  state: "running" | "ok" | "failed" | "note";
  /** Pairs a tool call with its result where the event names it (ADR 0049). */
  callId?: string;
}

export interface LiveRun {
  running: boolean;
  status: string;
  streaming: string;
  activity: ActivityLine[];
  approvals: Approval[];
}

interface Options {
  threadId: string;
  origin: string | null;
  initialRunning: boolean;
  initialApprovals: Approval[];
  /** The stored events the page loaded; live events are added to them for the transcript (ADR 0049). */
  initialEvents: AgentEvent[];
  /** Called when a run ends; the page then reloads the stored history. */
  onSettled: () => void;
}

const SETTLED = new Set(["message", "error", "stopped", "budget_blocked"]);
/** A local run (coder on a node) ends with one of these phases instead of a message. */
const LOCAL_ENDED = new Set(["committed", "lost", "discarded"]);

/** A coder on a node is at work: its job started and has not ended yet. Such a run is not a running thread. */
export function localRunActive(events: AgentEvent[]): boolean {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type !== "local_implementation") continue;
    return !LOCAL_ENDED.has(String(event.data?.phase));
  }
  return false;
}

function settles(type: string, data: Record<string, unknown>): boolean {
  return SETTLED.has(type) || (type === "local_implementation" && LOCAL_ENDED.has(String(data.phase)));
}

/**
 * Live view of the thread's current run. Events and streamed text arrive over the shared live
 * socket. The stored history comes from the server; once a run settles the caller reloads it
 * (onSettled) and this state starts empty again.
 */
export function useLiveRun(options: Options) {
  const { threadId, origin, onSettled } = options;
  const [run, setRun] = useState<LiveRun>({
    running: options.initialRunning,
    status: options.initialRunning ? "arbeitet …" : "",
    streaming: "",
    activity: [],
    approvals: options.initialApprovals,
  });
  const [events, setEvents] = useState<AgentEvent[]>(options.initialEvents);
  const lastId = useRef(options.initialEvents.at(-1)?.id ?? 0);
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;

  const apply = useCallback(
    (event: AgentEvent) => {
      if (event.threadId !== threadId || event.id <= lastId.current) return;
      lastId.current = event.id;
      const data = event.data ?? {};
      setEvents((current) => [...current, event]);
      setRun((current) => reduce(current, event.type, data));
      if (settles(event.type, data)) settledRef.current();
    },
    [threadId],
  );

  const { connected } = useLiveSocket(origin, {
    onEvent: apply,
    onDelta: (delta) => {
      if (delta.threadId !== threadId) return;
      setRun((current) => ({ ...current, running: true, streaming: current.streaming + delta.text }));
    },
    onReconnect: async () => (await eventsSince(threadId, lastId.current)).forEach(apply),
  });

  const markRunning = useCallback(() => setRun((current) => ({ ...current, running: true, status: "arbeitet …" })), []);
  const reset = useCallback(
    (running: boolean, approvals: Approval[]) =>
      setRun((current) => ({ ...current, running, status: running ? current.status : "", streaming: "", activity: [], approvals })),
    [],
  );
  /** Fresh stored events replace the live ones; older pages loaded before stay in front of them. */
  const replaceEvents = useCallback((fresh: AgentEvent[]) => {
    const first = fresh[0]?.id ?? Number.POSITIVE_INFINITY;
    const last = fresh.at(-1)?.id ?? 0;
    // Live events newer than the page (they arrived while it loaded) stay behind it.
    setEvents((current) => [...current.filter((event) => event.id < first), ...fresh, ...current.filter((event) => event.id > last)]);
    lastId.current = Math.max(lastId.current, fresh.at(-1)?.id ?? 0);
  }, []);
  const prependEvents = useCallback((older: AgentEvent[]) => {
    setEvents((current) => {
      const first = current[0]?.id ?? Number.POSITIVE_INFINITY;
      return [...older.filter((event) => event.id < first), ...current];
    });
  }, []);
  const dropApproval = useCallback(
    (id: string) => setRun((current) => ({ ...current, approvals: current.approvals.filter((approval) => approval.id !== id) })),
    [],
  );

  return { run, events, connected, markRunning, reset, replaceEvents, prependEvents, dropApproval };
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);
}

function reduce(current: LiveRun, type: string, data: Record<string, unknown>): LiveRun {
  switch (type) {
    case "user_message":
      return { ...current, running: true, status: "arbeitet …" };
    case "thinking":
      return { ...current, running: true, status: `denkt · Schritt ${text(data.step)}` };
    case "model_result": {
      // Text beside tool calls comes stored with the step (ADR 0049): it replaces what streamed in.
      const aside = text(data.text).trim();
      if (!aside) return current;
      const note: ActivityLine = { key: `note-${current.activity.length}`, label: aside, state: "note" };
      return { ...current, streaming: "", activity: [...current.activity, note] };
    }
    case "coder_step":
      return reduceCoder(current, data);
    case "local_implementation":
      if (LOCAL_ENDED.has(text(data.phase))) return { ...current, running: false, status: "", streaming: "" };
      return { ...current, running: true, status: data.phase === "progress" ? `lokal · ${text(data.step)}` : "arbeitet lokal …" };
    case "local_ask":
      // The turn ends with the developer's message, wherever it was written (ADR 0055).
      if (data.phase === "cloud" || data.phase === "failed" || data.phase === "lost") return { ...current, running: true, status: "antwortet aus der Cloud …", streaming: "" };
      return data.phase === "answered" ? current : { ...current, running: true, status: data.phase === "progress" && data.step === "source" ? "Rechner lädt den Quellstand …" : "antwortet auf dem Rechner …" };
    case "stage_paused":
      return { ...current, status: `Etappe ${text(data.stage)} fertig, geht weiter …` };
    case "tool_call": {
      // Text streamed before a tool call is the agent thinking aloud; keep it as a note.
      const note: ActivityLine[] = current.streaming.trim()
        ? [{ key: `note-${current.activity.length}`, label: current.streaming.trim(), state: "note" }]
        : [];
      const line: ActivityLine = { key: `tool-${current.activity.length + note.length}`, label: text(data.tool), detail: text(data.args), state: "running" };
      return { ...current, streaming: "", status: `nutzt ${text(data.tool)}`, activity: [...current.activity, ...note, line] };
    }
    case "tool_result": {
      const index = current.activity.findLastIndex((line) => line.label === text(data.tool) && line.state === "running");
      if (index < 0) return current;
      const activity = current.activity.slice();
      const line = activity[index];
      if (line) activity[index] = { ...line, state: data.ok ? "ok" : "failed", detail: text(data.preview) };
      return { ...current, activity };
    }
    case "approval_requested": {
      const approval: Approval = {
        id: text(data.approvalId),
        agentId: "",
        threadId: null,
        action: text(data.tool),
        summary: text(data.summary),
        risk: data.risk ? text(data.risk) : null,
        warnings: Array.isArray(data.warnings) ? data.warnings.map(text) : [],
        expiresAt: null,
      };
      return { ...current, status: "wartet auf deine Freigabe", approvals: [...current.approvals.filter((a) => a.id !== approval.id), approval] };
    }
    case "policy_allowed": {
      const policy = (data.policy ?? {}) as Record<string, unknown>;
      const line: ActivityLine = { key: `policy-${current.activity.length}`, label: `Automatisch erlaubt: ${text(data.detail)}`, detail: text(policy.reason), state: "note" };
      return { ...current, activity: [...current.activity, line] };
    }
    case "approval_decided":
      return { ...current, running: true, status: "verarbeitet die Freigabe …", approvals: current.approvals.filter((a) => a.id !== text(data.approvalId)) };
    default:
      return SETTLED.has(type) ? { ...current, running: false, status: "" } : current;
  }
}

/** The coder on a node (ADR 0049): its text and tool calls feed the same activity list as a cloud run. */
function reduceCoder(current: LiveRun, data: Record<string, unknown>): LiveRun {
  const base = { ...current, running: true };
  switch (data.kind) {
    case "text":
      return { ...base, streaming: "", activity: [...current.activity, { key: `note-${current.activity.length}`, label: text(data.text), state: "note" }] };
    case "tool_call":
      return {
        ...base,
        streaming: "",
        status: `lokal · nutzt ${text(data.tool)}`,
        activity: [...current.activity, { key: `tool-${current.activity.length}`, label: text(data.tool), detail: text(data.args), state: "running", callId: text(data.callId) }],
      };
    case "tool_result": {
      const index = current.activity.findLastIndex((line) => line.callId === text(data.callId) && line.state === "running");
      const line = current.activity[index];
      if (!line) return base;
      const activity = current.activity.slice();
      activity[index] = { ...line, state: data.ok === false ? "failed" : "ok", detail: text(data.preview) };
      return { ...base, activity };
    }
    case "usage":
      return { ...base, status: `lokal · Schritt ${text(data.step)}` };
    default:
      return base;
  }
}
