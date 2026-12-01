import { redactOutput } from "./node-job.ts";

/**
 * Reads Claude Code's `--output-format stream-json` line by line (ADR 0049). Every line is one JSON object: the
 * session start, an assistant message (one line per content block), the tool results the CLI fed back, partial
 * stream events with text deltas, and at the end one `result` line. The node turns them into short transcript items
 * the platform stores as `coder_step` events; text deltas only go live. Previews are cut and redacted here, before
 * anything leaves the machine.
 */
export const CODER_TEXT_CHARS = 4_000;
export const CODER_PREVIEW_CHARS = 600;

export type CoderItem =
  | { kind: "text"; step: number; text: string }
  | { kind: "thinking"; step: number; text: string }
  | { kind: "tool_call"; step: number; callId: string; tool: string; args: string }
  | { kind: "tool_result"; step: number; callId: string; ok: boolean; preview: string }
  | { kind: "usage"; step: number; model?: string; tokensIn: number; tokensOut: number; cacheReadTokens: number }
  | { kind: "result"; step: number; ok: boolean; turns: number; durationMs: number; tokensIn: number; tokensOut: number; notionalUsd: number };

export interface CoderLine {
  items: CoderItem[];
  /** Answer text as it is written; never stored. */
  delta?: string;
  /** The CLI's final answer (the `result` line). */
  result?: { text: string; ok: boolean };
  /** The run cannot go on and the CLI would only retry: the node ends it now, with this as the reason. */
  failure?: "limit" | "auth";
}

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

interface Pending {
  id: string;
  model?: string;
  usage?: Usage;
}

export function cut(text: string, max: number): string {
  const clean = redactOutput(text);
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

export function stringify(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    // Tool results come as a list of blocks; only their text is worth showing.
    return value.map((part) => (part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string" ? (part as { text: string }).text : "")).join("\n");
  }
  return value === undefined ? "" : JSON.stringify(value);
}

export function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function tokens(usage: Usage | undefined): { tokensIn: number; tokensOut: number; cacheReadTokens: number } {
  return {
    tokensIn: count(usage?.input_tokens) + count(usage?.cache_creation_input_tokens) + count(usage?.cache_read_input_tokens),
    tokensOut: count(usage?.output_tokens),
    cacheReadTokens: count(usage?.cache_read_input_tokens),
  };
}

/** One parser per run: it numbers the model turns and reports each turn's tokens once, when the turn is complete. */
export class CoderStream {
  private step = 0;
  private current: Pending | null = null;
  private buffer = "";

  /** Feeds raw stdout; returns what the complete lines in it contained. */
  push(chunk: string): CoderLine[] {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    // A single line beyond 4 MB is not a transcript line any more; drop it instead of growing without bound.
    if (this.buffer.length > 4_000_000) this.buffer = "";
    return lines.map((line) => this.line(line)).filter((line) => line.items.length || line.delta || line.result || line.failure);
  }

  /** The rest of the stream once the process ended. */
  end(): CoderLine[] {
    const rest = this.buffer;
    this.buffer = "";
    const lines = rest.trim() ? [this.line(rest)] : [];
    const usage = this.closeTurn();
    if (usage) lines.push({ items: [usage] });
    return lines;
  }

  private closeTurn(): CoderItem | null {
    const turn = this.current;
    this.current = null;
    if (!turn?.usage) return null;
    return { kind: "usage", step: this.step, model: turn.model, ...tokens(turn.usage) };
  }

  line(raw: string): CoderLine {
    const text = raw.trim();
    if (!text.startsWith("{")) return { items: [] };
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return { items: [] };
    }
    const items: CoderItem[] = [];
    // Seen on 01.12.2026 with 2.1.332: a refused key is retried up to ten times, with growing pauses (attempt 8 after 100 seconds)
    // ({"type":"system","subtype":"api_retry","attempt":2,"max_retries":10,"error_status":401,"error":"authentication_failed"}).
    // The second refusal is the answer: a key does not become valid by waiting.
    if (message.type === "system" && message.subtype === "api_retry" && message.error_status === 401 && count(message.attempt) >= 2) {
      const text = `Der Anbieter lehnt die Anmeldung ab (HTTP 401, ${stringify(message.error).slice(0, 60) || "unauthorized"}).`;
      return { items, result: { text, ok: false }, failure: "auth" };
    }
    if (message.type === "stream_event") {
      const event = message.event as { type?: string; delta?: { type?: string; text?: string } } | undefined;
      if (event?.type === "content_block_delta" && event.delta?.type === "text_delta" && typeof event.delta.text === "string") {
        return { items, delta: redactOutput(event.delta.text) };
      }
      return { items };
    }
    if (message.type === "assistant") {
      const body = message.message as { id?: string; model?: string; content?: unknown[]; usage?: Usage } | undefined;
      const id = typeof body?.id === "string" ? body.id : `turn-${this.step + 1}`;
      if (this.current?.id !== id) {
        const usage = this.closeTurn();
        if (usage) items.push(usage);
        this.step += 1;
        this.current = { id, model: typeof body?.model === "string" ? body.model : undefined };
      }
      if (this.current && body?.usage) this.current.usage = body.usage;
      for (const block of body?.content ?? []) {
        if (!block || typeof block !== "object") continue;
        const part = block as { type?: string; text?: string; thinking?: string; id?: string; name?: string; input?: unknown };
        if (part.type === "text" && part.text?.trim()) items.push({ kind: "text", step: this.step, text: cut(part.text, CODER_TEXT_CHARS) });
        else if (part.type === "thinking" && part.thinking?.trim()) items.push({ kind: "thinking", step: this.step, text: cut(part.thinking, CODER_TEXT_CHARS) });
        else if (part.type === "tool_use" && typeof part.name === "string") {
          items.push({ kind: "tool_call", step: this.step, callId: String(part.id ?? ""), tool: part.name.slice(0, 80), args: cut(stringify(part.input ?? {}), CODER_PREVIEW_CHARS) });
        }
      }
      return { items };
    }
    if (message.type === "user") {
      const body = message.message as { content?: unknown[] } | undefined;
      for (const block of Array.isArray(body?.content) ? body.content : []) {
        const part = block as { type?: string; tool_use_id?: string; content?: unknown; is_error?: boolean } | null;
        if (part?.type !== "tool_result") continue;
        items.push({ kind: "tool_result", step: this.step, callId: String(part.tool_use_id ?? ""), ok: part.is_error !== true, preview: cut(stringify(part.content), CODER_PREVIEW_CHARS) });
      }
      return { items };
    }
    if (message.type === "result") {
      const usage = this.closeTurn();
      if (usage) items.push(usage);
      const total = tokens(message.usage as Usage | undefined);
      const ok = message.is_error !== true && message.subtype === "success";
      items.push({
        kind: "result",
        step: this.step,
        ok,
        turns: count(message.num_turns),
        durationMs: count(message.duration_ms),
        tokensIn: total.tokensIn,
        tokensOut: total.tokensOut,
        notionalUsd: typeof message.total_cost_usd === "number" && message.total_cost_usd > 0 ? message.total_cost_usd : 0,
      });
      return { items, result: { text: typeof message.result === "string" ? message.result : "", ok } };
    }
    return { items };
  }
}
