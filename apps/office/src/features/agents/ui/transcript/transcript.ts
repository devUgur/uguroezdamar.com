import { CODER_LABELS as SEAT_CODER_LABELS } from "../../../../lib/seat";
import type { AgentEvent, NextOption, Origin } from "../../types";
import { noteOf } from "./notes";

/**
 * The transcript of a thread (ADR 0049): every stored event of a run, read as a conversation the way a coding CLI
 * shows it. Cloud runs and the coder on a node become the same entries: a step with its model and tokens, the text
 * written in it, tool calls with their arguments and results, and notes about approvals, checks and errors.
 */
export type ToolState = "running" | "ok" | "failed" | "approval";

export type TranscriptEntry =
  | { key: string; kind: "user"; text: string }
  | { key: string; kind: "step"; step: number; local: boolean; model?: string; tokensIn: number; tokensOut: number; cacheReadTokens: number; costUsd: number; done: boolean }
  | { key: string; kind: "text"; text: string; final: boolean; /** Of a final answer: when it was written and who produced it. */ at?: number; by?: Origin; /** The choice under a final answer (flow-plan K4). */ next?: NextOption[]; nextQuestion?: string }
  | { key: string; kind: "thinking"; text: string }
  | { key: string; kind: "tool"; tool: string; callId?: string; args: string; result?: string; state: ToolState; durationMs?: number }
  | { key: string; kind: "note"; text: string; tone: "info" | "error"; threadId?: string };

export interface TranscriptTotals {
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  steps: number;
  tools: number;
}

const str = (value: unknown): string => (typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

type Step = Extract<TranscriptEntry, { kind: "step" }>;
type Tool = Extract<TranscriptEntry, { kind: "tool" }>;

/** The newest entry that matches, searching back only within the current turn (up to the last user message). */
function findBack<T extends TranscriptEntry>(entries: TranscriptEntry[], match: (entry: TranscriptEntry) => entry is T): T | undefined {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (!entry || entry.kind === "user") return undefined;
    if (match(entry)) return entry;
  }
  return undefined;
}

const stepOf = (step: number, local: boolean) => (entry: TranscriptEntry): entry is Step => entry.kind === "step" && entry.step === step && entry.local === local;
const openTool = (tool: string, callId: string | undefined) => (entry: TranscriptEntry): entry is Tool =>
  entry.kind === "tool" && (callId && entry.callId ? entry.callId === callId : entry.tool === tool && entry.state === "running");

function step(entries: TranscriptEntry[], event: AgentEvent, number: number, local: boolean): Step {
  const found = findBack(entries, stepOf(number, local));
  if (found) return found;
  const created: Step = { key: `step-${event.id}`, kind: "step", step: number, local, tokensIn: 0, tokensOut: 0, cacheReadTokens: 0, costUsd: 0, done: false };
  entries.push(created);
  return created;
}

function startTool(entries: TranscriptEntry[], event: AgentEvent, tool: string, callId: string | undefined, args: string): void {
  entries.push({ key: `tool-${event.id}`, kind: "tool", tool, callId: callId || undefined, args, state: "running" });
}

function endTool(entries: TranscriptEntry[], tool: string, callId: string | undefined, ok: boolean, result: string, durationMs?: number): void {
  const found = findBack(entries, openTool(tool, callId || undefined));
  if (!found) return;
  found.state = ok ? "ok" : "failed";
  found.result = result;
  found.durationMs = durationMs;
}

/** Applies one event; entries are rebuilt from scratch on every change, so mutation stays inside this module. */
function apply(entries: TranscriptEntry[], event: AgentEvent): void {
  const data = event.data ?? {};
  switch (event.type) {
    case "user_message":
      entries.push({ key: `user-${event.id}`, kind: "user", text: str(data.text) });
      return;
    case "thinking":
      step(entries, event, num(data.step), false);
      return;
    case "model_result": {
      const current = step(entries, event, num(data.step), false);
      Object.assign(current, { model: str(data.model) || undefined, tokensIn: num(event.tokensIn), tokensOut: num(event.tokensOut), cacheReadTokens: num(data.cacheReadTokens), costUsd: num(event.costUsd), done: true });
      if (str(data.text).trim()) entries.push({ key: `aside-${event.id}`, kind: "text", text: str(data.text), final: false });
      return;
    }
    case "tool_call":
      startTool(entries, event, str(data.tool), str(data.callId), str(data.args));
      return;
    case "tool_result":
      endTool(entries, str(data.tool), str(data.callId), data.ok === true, str(data.preview), num(data.durationMs) || undefined);
      return;
    case "approval_requested": {
      const found = findBack(entries, openTool(str(data.tool), undefined));
      if (found) found.state = "approval";
      break;
    }
    case "message":
      entries.push({ key: `answer-${event.id}`, kind: "text", text: str(data.text), final: true, at: event.ts, ...(data.by && typeof data.by === "object" ? { by: data.by as Origin } : {}), ...(Array.isArray(data.next) && data.next.length ? { next: data.next as NextOption[], ...(typeof data.nextQuestion === "string" ? { nextQuestion: data.nextQuestion } : {}) } : {}) });
      return;
    case "coder_step":
      applyCoder(entries, event, data);
      return;
    default:
      break;
  }
  const note = noteOf(event.type, data);
  if (note) entries.push({ key: `note-${event.id}`, kind: "note", ...note });
}

/** Names of the plans a machine works with (apps/api/src/nodes/port.ts). */
const CODER_LABELS: Record<string, string> = SEAT_CODER_LABELS;

/** One item of the coder on a node: the same shapes as a cloud step, marked local. */
function applyCoder(entries: TranscriptEntry[], event: AgentEvent, data: Record<string, unknown>): void {
  const number = num(data.step);
  switch (data.kind) {
    case "text":
    case "thinking":
      step(entries, event, number, true);
      if (data.kind === "text") entries.push({ key: `coder-${event.id}`, kind: "text", text: str(data.text), final: false });
      else entries.push({ key: `coder-${event.id}`, kind: "thinking", text: str(data.text) });
      return;
    case "tool_call":
      step(entries, event, number, true);
      startTool(entries, event, str(data.tool), str(data.callId), str(data.args));
      return;
    case "tool_result":
      endTool(entries, "", str(data.callId), data.ok !== false, str(data.preview));
      return;
    case "usage":
      Object.assign(step(entries, event, number, true), { model: str(data.model) || undefined, tokensIn: num(event.tokensIn), tokensOut: num(event.tokensOut), cacheReadTokens: num(data.cacheReadTokens), done: true });
      return;
    case "result": {
      const seconds = Math.round(num(data.durationMs) / 1000);
      const notional = num(data.notionalUsd);
      const price = notional ? `, entspricht ca. ${notional.toFixed(2)} $ (über das Abo)` : "";
      entries.push({ key: `coder-${event.id}`, kind: "note", tone: data.ok === false ? "error" : "info", text: `${CODER_LABELS[str(data.coder)] ?? "Claude Code"} fertig: ${num(data.turns)} Züge in ${seconds} s${price}` });
      return;
    }
    default:
      return;
  }
}

export function buildTranscript(events: AgentEvent[]): { entries: TranscriptEntry[]; totals: TranscriptTotals } {
  const entries: TranscriptEntry[] = [];
  const totals: TranscriptTotals = { tokensIn: 0, tokensOut: 0, costUsd: 0, steps: 0, tools: 0 };
  for (const event of events) {
    apply(entries, event);
    totals.tokensIn += num(event.tokensIn);
    totals.tokensOut += num(event.tokensOut);
    totals.costUsd += num(event.costUsd);
  }
  for (const entry of entries) {
    if (entry.kind === "step") totals.steps += 1;
    if (entry.kind === "tool") totals.tools += 1;
  }
  return { entries, totals };
}

/** 1234 → "1,2k", for token counts in a narrow header. */
export function compactTokens(value: number): string {
  if (value < 1_000) return String(value);
  if (value < 1_000_000) return `${(value / 1_000).toLocaleString("de-DE", { maximumFractionDigits: value < 10_000 ? 1 : 0 })}k`;
  return `${(value / 1_000_000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Mio.`;
}
