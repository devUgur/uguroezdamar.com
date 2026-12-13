"use client";

import { useCallback, useRef, useState } from "react";
import { eventsSince } from "../../actions";
import type { AgentEvent, Approval } from "../../types";
import { useLiveSocket } from "../live/useLiveSocket";
import { toolWords } from "../transcript/toolWords";

export interface ActivityLine {
  key: string;
  label: string;
  detail?: string;
  /** "said": the words of the agent, shown as the message they become; "note": a remark of the platform. */
  state: "running" | "ok" | "failed" | "note" | "said";
  /** Pairs a tool call with its result where the event names it (ADR 0049). */
  callId?: string;
  /** A remark that points to another conversation: where the work goes on. */
  threadId?: string;
  /** The event it comes from: stored history that reaches this far holds it, and the live line goes. */
  at: number;
}

export interface LiveRun {
  running: boolean;
  status: string;
  /** Text being written at this moment; with the event that stores it, it becomes a line of `activity`. */
  streaming: string;
  /** The newest event known when `streaming` began. */
  streamingFrom: number;
  activity: ActivityLine[];
  /** How many lines there have been: the next one is known by this number. */
  lines: number;
  approvals: Approval[];
}

export const NO_RUN: LiveRun = { running: false, status: "", streaming: "", streamingFrom: 0, activity: [], lines: 0, approvals: [] };

type Lines = Pick<LiveRun, "activity" | "lines">;

/** One more line. Its key is its number, so the text being written keeps its place when it is stored. */
function add(current: Lines, line: Omit<ActivityLine, "key">): Lines {
  return { activity: [...current.activity, { ...line, key: `line-${current.lines}` }], lines: current.lines + 1 };
}

/** The run as the lines it shows: what happened, and at the end the text that is still being written. */
export function liveLines(run: Pick<LiveRun, "activity" | "lines" | "streaming">): ActivityLine[] {
  return run.streaming.trim() ? add(run, { label: run.streaming, state: "said", at: Number.POSITIVE_INFINITY }).activity : run.activity;
}

/** The live layer with `text` as words of the agent, stored by the event `at`: it takes the place of what was written. */
function said(current: LiveRun, text: string, at: number): Lines & Pick<LiveRun, "streaming"> {
  const words = text.trim();
  return { streaming: "", ...(words ? add(current, { label: words, state: "said", at }) : { activity: current.activity, lines: current.lines }) };
}

export interface Stored {
  running: boolean;
  approvals: Approval[];
  /** The newest stored event the fresh history holds. */
  covered: number;
  /** The newest event that came live. */
  seen: number;
}

/**
 * Fresh stored history arrived: whatever of the live layer it holds goes, the rest stays. A run that began after the
 * history was read (a second message sent right away) keeps its lines and its text, and text of a step that is not
 * stored yet stays while the run goes on.
 */
export function settle(current: LiveRun, stored: Stored): LiveRun {
  const running = stored.running || (stored.seen > stored.covered && current.running);
  const keepText = current.streamingFrom > stored.covered || (stored.running && stored.covered <= stored.seen);
  return {
    running,
    status: running ? current.status : "",
    streaming: keepText ? current.streaming : "",
    streamingFrom: current.streamingFrom,
    activity: current.activity.filter((line) => line.at > stored.covered),
    lines: current.lines,
    approvals: stored.approvals,
  };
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

const SETTLED = new Set(["message", "error", "stopped", "budget_blocked", "models_busy"]);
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
  const [run, setRun] = useState<LiveRun>({ ...NO_RUN, running: options.initialRunning, status: options.initialRunning ? "arbeitet …" : "", approvals: options.initialApprovals });
  const [events, setEvents] = useState<AgentEvent[]>(options.initialEvents);
  const lastId = useRef(options.initialEvents.at(-1)?.id ?? 0);
  /** Ids already applied: events can arrive out of order (a bundle waits up to a second, others go at once). */
  const applied = useRef(new Set(options.initialEvents.map((event) => event.id)));
  const settledRef = useRef(onSettled);
  settledRef.current = onSettled;

  const apply = useCallback(
    (event: AgentEvent) => {
      if (event.threadId !== threadId || applied.current.has(event.id)) return;
      applied.current.add(event.id);
      lastId.current = Math.max(lastId.current, event.id);
      const data = event.data ?? {};
      setEvents((current) => insertById(current, event));
      setRun((current) => reduceRun(current, event));
      if (settles(event.type, data)) settledRef.current();
    },
    [threadId],
  );

  // Catches up on what happened since the page was read: on the first open (the page may be seconds old) and after
  // every reconnect.
  const catchUp = useCallback(async () => (await eventsSince(threadId, lastId.current)).forEach(apply), [threadId, apply]);

  const { connected, polling } = useLiveSocket(origin, {
    onEvent: apply,
    onDelta: (delta) => {
      if (delta.threadId !== threadId) return;
      const seen = lastId.current;
      setRun((current) => streamed(current, delta.text, Boolean(delta.reset), seen));
    },
    onOpen: catchUp,
    onReconnect: catchUp,
  });

  const markRunning = useCallback(() => setRun((current) => ({ ...current, running: true, status: "arbeitet …" })), []);
  /**
   * Fresh stored history replaces what it holds of the live layer. Its events replace the live ones; older pages loaded
   * before stay in front of them.
   */
  const sync = useCallback((running: boolean, approvals: Approval[], fresh: AgentEvent[]) => {
    const first = fresh[0]?.id ?? Number.POSITIVE_INFINITY;
    const last = fresh.at(-1)?.id ?? 0;
    const seen = lastId.current;
    setRun((current) => settle(current, { running, approvals, covered: last, seen }));
    // Live events newer than the page (they arrived while it loaded) stay behind it.
    setEvents((current) => [...current.filter((event) => event.id < first), ...fresh, ...current.filter((event) => event.id > last)]);
    for (const event of fresh) applied.current.add(event.id);
    lastId.current = Math.max(seen, last);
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

  return { run, events, connected, polling, markRunning, sync, prependEvents, dropApproval };
}

/** `event` in its place by id: one that arrives late goes before the newer ones it was overtaken by. */
export function insertById(events: AgentEvent[], event: AgentEvent): AgentEvent[] {
  if (!events.length || (events.at(-1)?.id ?? 0) < event.id) return [...events, event];
  if (events.some((known) => known.id === event.id)) return events;
  const index = events.findIndex((known) => known.id > event.id);
  return [...events.slice(0, index), event, ...events.slice(index)];
}

/** Streamed text added to the live layer; a reset drops what this step streamed so far. */
export function streamed(current: LiveRun, text: string, reset: boolean, seen: number): LiveRun {
  const before = reset ? "" : current.streaming;
  return { ...current, running: true, streaming: before + text, streamingFrom: before ? current.streamingFrom : seen };
}

/** The model without its provider's long path: "nvidia/moonshotai/kimi-k3.1-pro" → "kimi-k3.1-pro". */
function shortModel(value: unknown): string {
  return text(value).split("/").at(-1) ?? "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);
}

/** The live layer after one event of the thread. */
export function reduceRun(current: LiveRun, event: Pick<AgentEvent, "id" | "type" | "data">): LiveRun {
  const { id: at, type } = event;
  const data = event.data ?? {};
  switch (type) {
    case "user_message":
      return { ...current, running: true, status: "arbeitet …" };
    case "thinking":
      // A new step: what the last one wrote without ending in an answer stays as its words.
      return { ...current, ...said(current, current.streaming, at), running: true, status: `denkt · Schritt ${text(data.step)}` };
    case "model_result": {
      // Text beside tool calls comes stored with the step (ADR 0049): it takes the place of what streamed in. Without
      // it the text of the step is the answer, which the `message` right after stores.
      const aside = text(data.text).trim();
      // Which model took the step; after a search it replaces the line about the models that did not answer.
      const status = data.model ? `Schritt ${text(data.step)} · ${shortModel(data.model)}` : current.status;
      // The stored text is cut to a preview; what streamed in whole stays until the history holds the full words.
      const words = current.streaming.trim().length > aside.length ? current.streaming : aside;
      return aside ? { ...current, status, ...said(current, words, at) } : { ...current, status };
    }
    case "message":
      // The answer is stored: it stays as the last line until the history that holds it has loaded.
      return { ...current, ...said(current, text(data.text) || current.streaming, at), running: false, status: "" };
    case "coder_step":
      return reduceCoder(current, data, at);
    case "local_implementation":
      if (LOCAL_ENDED.has(text(data.phase))) return { ...current, running: false, status: "", streaming: "" };
      return { ...current, running: true, status: data.phase === "progress" ? `lokal · ${text(data.step)}` : "arbeitet lokal …" };
    case "local_ask":
      // The turn ends with the developer's message, wherever it was written (ADR 0055).
      if (data.phase === "cloud" || data.phase === "failed" || data.phase === "lost") return { ...current, running: true, status: "antwortet aus der Cloud …", streaming: "" };
      return data.phase === "answered" ? current : { ...current, running: true, status: data.phase === "progress" && data.step === "source" ? "Rechner lädt den Quellstand …" : "antwortet auf dem Rechner …" };
    case "stage_paused":
      return { ...current, status: `Etappe ${text(data.stage)} fertig, geht weiter …` };
    case "model_attempt":
      // The step looks for a model that answers: each one that did not is named, so a long search is not silence.
      return { ...current, running: true, status: `sucht ein freies Modell · ${shortModel(data.model)} ${text(data.text)}, nächstes …` };
    case "workflow_handoff": {
      // The step is over; the next one of the flow works in its own conversation.
      const before = said(current, current.streaming, at);
      return {
        ...current,
        running: false,
        status: "",
        streaming: "",
        ...add(before, { label: `Weiter im nächsten Schritt: ${text(data.label) || text(data.step)}`, state: "note", threadId: data.nextThreadId ? text(data.nextThreadId) : undefined, at }),
      };
    }
    case "run_resumed":
      return {
        ...current,
        running: true,
        status: "macht nach einem Neustart weiter …",
        ...add(current, { label: `Nach einem Neustart der Plattform weitergemacht (Schritt ${text(data.step)})`, state: "note", at }),
      };
    case "tool_call": {
      // Text streamed before a tool call is the agent thinking aloud; it stays as its words.
      const before = said(current, current.streaming, at);
      const callId = data.callId ? text(data.callId) : undefined;
      return { ...current, streaming: "", status: toolWords(text(data.tool)).label, ...add(before, { label: text(data.tool), detail: text(data.args), state: "running", callId, at }) };
    }
    case "tool_result": {
      // Paired by the call's id: two calls of the same tool in one step each get their own result.
      const callId = data.callId ? text(data.callId) : undefined;
      const index = current.activity.findLastIndex((line) => line.state === "running" && (callId && line.callId ? line.callId === callId : line.label === text(data.tool)));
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
      // The call waits for the decision and gets no result before it: its line says so instead of running on.
      const index = current.activity.findLastIndex((line) => line.state === "running" && line.label === approval.action);
      const activity = current.activity.slice();
      const line = activity[index];
      if (line) activity[index] = { ...line, state: "note", detail: "wartet auf deine Freigabe" };
      return { ...current, activity, status: "wartet auf deine Freigabe", approvals: [...current.approvals.filter((a) => a.id !== approval.id), approval] };
    }
    case "policy_allowed": {
      const policy = (data.policy ?? {}) as Record<string, unknown>;
      return { ...current, ...add(current, { label: `Automatisch erlaubt: ${text(data.detail)}`, detail: text(policy.reason), state: "note", at }) };
    }
    case "approval_decided":
      return { ...current, running: true, status: "verarbeitet die Freigabe …", approvals: current.approvals.filter((a) => a.id !== text(data.approvalId)) };
    default:
      return SETTLED.has(type) ? { ...current, running: false, status: "" } : current;
  }
}

/** The coder on a node (ADR 0049): its text and tool calls feed the same activity list as a cloud run. */
function reduceCoder(current: LiveRun, data: Record<string, unknown>, at: number): LiveRun {
  const base = { ...current, running: true };
  switch (data.kind) {
    case "text":
      return { ...base, ...said(current, text(data.text), at) };
    case "tool_call":
      return {
        ...base,
        streaming: "",
        status: `lokal · nutzt ${text(data.tool)}`,
        ...add(current, { label: text(data.tool), detail: text(data.args), state: "running", callId: text(data.callId), at }),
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
