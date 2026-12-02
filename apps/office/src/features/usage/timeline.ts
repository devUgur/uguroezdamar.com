import type { RunTrace } from "./types";

/**
 * A run as a timeline: every model and tool call as a bar from its start to its end, in the order they began. The
 * ledger stores when a call ended and how long it took; its start is the difference. Pure, so the picture can be
 * drawn on the server and tested.
 */
export interface TimelineBar {
  key: string;
  kind: "model" | "tool";
  label: string;
  step: number | null;
  /** From the start of the run. */
  startMs: number;
  durationMs: number;
  ok: boolean;
}

export interface Timeline {
  totalMs: number;
  bars: TimelineBar[];
  /** Calls beyond the picture's limit; the list below names all. */
  hidden: number;
}

export const TIMELINE_BARS = 80;

export function timeline(trace: RunTrace, nowMs: number): Timeline {
  const { run } = trace;
  const all: TimelineBar[] = [
    ...trace.modelCalls.map((call) => ({ key: `m${call.id}`, kind: "model" as const, label: call.model, step: call.step, end: call.ts, durationMs: Math.max(0, call.latencyMs ?? 0), ok: call.status === "ok" })),
    ...trace.toolCalls.map((call) => ({ key: `t${call.id}`, kind: "tool" as const, label: call.tool, step: call.step, end: call.ts, durationMs: Math.max(0, call.durationMs ?? 0), ok: Boolean(call.ok) })),
  ]
    .map(({ end, ...bar }) => ({ ...bar, startMs: Math.max(0, end - bar.durationMs - run.startedAt) }))
    .sort((left, right) => left.startMs - right.startMs);
  const last = all.reduce((latest, bar) => Math.max(latest, bar.startMs + bar.durationMs), 0);
  const totalMs = Math.max(1, (run.endedAt ?? (run.status === "running" ? nowMs : run.startedAt + last)) - run.startedAt, last);
  return { totalMs, bars: all.slice(0, TIMELINE_BARS), hidden: Math.max(0, all.length - TIMELINE_BARS) };
}

/** 950 → "1 s", 75 000 → "1 min 15 s": the ticks of the time axis. */
export function span(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  return seconds % 60 ? `${Math.floor(seconds / 60)} min ${seconds % 60} s` : `${seconds / 60} min`;
}
