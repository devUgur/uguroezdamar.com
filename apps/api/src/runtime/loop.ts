import type { ApprovalDescription } from "../approvals.ts";
import type { EventType } from "../events.ts";
import type { ChatMessage, ToolCall, ToolSpec, Usage } from "../models/port.ts";
import type { Tool, ToolContext } from "../tools/port.ts";
import type { PolicyDecision } from "../policy/engine.ts";
import { BudgetExhausted, type SubrequestBudget } from "./budget.ts";

/**
 * The think → tool → answer loop, free of Cloudflare APIs so it can be tested with fakes.
 * One call runs one stage: it stops before the subrequest budget runs out and reports how
 * many steps it took, and the runtime schedules the next stage.
 */
export const TOOL_RESULT_CHARS = 20_000;
const PREVIEW_CHARS = 600;
/** Text the model writes beside its tool calls, as stored with the step. */
const ASIDE_CHARS = 4_000;
/** External calls a step may need before it starts: the model plus fallbacks, plus a read. */
const STEP_RESERVE = 6;
/** External calls a single tool may need (a commit takes up to six GitHub requests). */
const TOOL_RESERVE = 6;

export interface ModelTurn {
  message: ChatMessage;
  usage: Usage;
  costUsd: number;
  /** provider/model that answered. */
  model: string;
  attempts: string[];
}

export interface LoopEvent {
  type: EventType;
  data?: unknown;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
}

export interface LoopDeps {
  system: ChatMessage;
  /** The thread so far; a store may answer later (shared SQL, ADR 0045). */
  history: { recent(): ChatMessage[] | Promise<ChatMessage[]>; append(message: ChatMessage): void | Promise<void> };
  model(request: { messages: ChatMessage[]; tools: ToolSpec[] }, onDelta: (text: string) => void): Promise<ModelTurn>;
  /** Tools this agent may use. */
  tools: Tool[];
  context: ToolContext;
  budget: SubrequestBudget;
  /** The policy engine (ADR 0040, P2): run the call, ask Ugur, or refuse it. Logs its decision. */
  policy(tool: Tool, args: Record<string, unknown>): Promise<PolicyDecision>;
  requestApproval(tool: string, args: Record<string, unknown>, decision: PolicyDecision): Promise<{ approvalId: string; description: ApprovalDescription }>;
  emit(event: LoopEvent): Promise<void>;
  /** Live-only text of the answer being written; not stored. */
  delta(step: number, text: string): void;
  /** Steps already taken in earlier stages of this run. */
  stepsDone: number;
  /**
   * Tools that only go with an answer (the choice under it, flow-plan K4): a turn that calls nothing else is the final
   * answer. They run, their results are stored so the conversation stays valid, and no further model round follows.
   */
  finalTools?: readonly string[];
  maxSteps: number;
}

export type LoopOutcome =
  | { kind: "done"; reply: string; steps: number }
  | { kind: "paused"; steps: number }
  | { kind: "step_limit"; reply: string; steps: number }
  | { kind: "failed"; reply: string; steps: number };

/** Smaller models sometimes end a turn with "Ich werde jetzt X lesen." and no tool call. */
const ANNOUNCEMENT = /\b(ich werde|ich lese|ich öffne|ich prüfe|ich schaue|ich sehe mir|ich suche|ich liste|ich rufe|lass mich|als nächstes|im nächsten schritt|zunächst werde)\b/i;
const MAX_NUDGES = 2;
const NUDGE: ChatMessage = {
  role: "user",
  content:
    "Du hast eine Aktion angekündigt, aber kein Werkzeug aufgerufen. Führe sie jetzt mit dem passenden Werkzeug aus. Ist nichts mehr zu tun, antworte abschließend ohne Ankündigung.",
};

/** True when the turn ends on an announcement of work that was not done. Questions and finished answers do not count. */
export function announcesUndoneWork(text: unknown): boolean {
  if (typeof text !== "string") return false;
  const tail = text.trim().split(/\n{2,}/).at(-1)?.slice(-300) ?? "";
  return !tail.endsWith("?") && ANNOUNCEMENT.test(tail);
}

export function preview(value: unknown, maxChars = PREVIEW_CHARS): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > maxChars ? `${text.slice(0, maxChars)}…` : text;
}

export async function runAgentLoop(deps: LoopDeps): Promise<LoopOutcome> {
  const specs = deps.tools.map((tool) => tool.spec);
  let step = deps.stepsDone;
  let nudges = 0;
  let nudgeNext = false;

  while (step < deps.maxSteps) {
    if (deps.budget.remaining < STEP_RESERVE) return { kind: "paused", steps: step };
    step += 1;
    await deps.emit({ type: "thinking", data: { step } });

    let turn: ModelTurn;
    try {
      const reminder = nudgeNext ? [NUDGE] : [];
      nudgeNext = false;
      turn = await deps.model({ messages: [deps.system, ...(await deps.history.recent()), ...reminder], tools: specs }, (text) => deps.delta(step, text));
    } catch (error) {
      if (error instanceof BudgetExhausted) return { kind: "paused", steps: step - 1 };
      const message = error instanceof Error ? error.message : String(error);
      await deps.emit({ type: "error", data: { step, message } });
      return { kind: "failed", reply: `Das Modell hat nicht geantwortet: ${message}`, steps: step };
    }

    // Text written next to tool calls is the agent thinking aloud. It is kept with the step, so the transcript still
    // shows it after the run (ADR 0049); a final answer is its own `message` event and is not repeated here.
    const aside = turn.message.toolCalls?.length && typeof turn.message.content === "string" ? turn.message.content.trim() : "";
    await deps.emit({
      type: "model_result",
      data: {
        step,
        model: turn.model,
        attempts: turn.attempts,
        ...(turn.usage.cacheReadTokens ? { cacheReadTokens: turn.usage.cacheReadTokens } : {}),
        ...(aside ? { text: preview(aside, ASIDE_CHARS) } : {}),
      },
      tokensIn: turn.usage.inputTokens,
      tokensOut: turn.usage.outputTokens,
      costUsd: turn.costUsd,
    });
    await deps.history.append(turn.message);

    const calls = turn.message.toolCalls ?? [];
    const final = deps.finalTools ?? [];
    if (calls.length && calls.every((call) => final.includes(call.name))) {
      let refused = false;
      for (const call of calls) {
        const output = await runTool(call, deps, step);
        refused ||= output.startsWith('{"error"');
        await deps.history.append({ role: "tool", toolCallId: call.id, content: output.slice(0, TOOL_RESULT_CHARS) });
      }
      // A refused final call (a choice with a wrong action) gets one more round: the model reads why and offers again.
      if (refused) continue;
      const content: unknown = turn.message.content;
      const reply = (typeof content === "string" ? content : content == null ? "" : JSON.stringify(content)).trim() || "Wie soll es weitergehen?";
      await deps.emit({ type: "message", data: { text: reply, step } });
      return { kind: "done", reply, steps: step };
    }
    if (!calls.length) {
      // The reminder is not stored: it only steers the next model call, so the chat shows no message Ugur did not write.
      if (nudges < MAX_NUDGES && specs.length && announcesUndoneWork(turn.message.content ?? "")) {
        nudges += 1;
        nudgeNext = true;
        continue;
      }
      const content: unknown = turn.message.content;
      const reply = (typeof content === "string" ? content : content == null ? "" : JSON.stringify(content)).trim() || "(keine Antwort)";
      await deps.emit({ type: "message", data: { text: reply, step } });
      return { kind: "done", reply, steps: step };
    }

    let deferred = false;
    for (const call of calls) {
      // Every call needs a result message; once the budget is low the rest wait for the next stage.
      if (deferred || deps.budget.remaining < TOOL_RESERVE) {
        deferred = true;
        await deps.history.append({
          role: "tool",
          toolCallId: call.id,
          content: JSON.stringify({ deferred: true, note: "Neue Etappe: rufe dieses Werkzeug erneut auf." }),
        });
        continue;
      }
      const output = await runTool(call, deps, step);
      await deps.history.append({ role: "tool", toolCallId: call.id, content: output.slice(0, TOOL_RESULT_CHARS) });
    }
    if (deferred) return { kind: "paused", steps: step };
  }

  const reply = `Ich habe nach ${deps.maxSteps} Schritten angehalten, damit nichts aus dem Ruder läuft. Sag mir, ob ich weitermachen soll.`;
  await deps.emit({ type: "message", data: { text: reply, step } });
  return { kind: "step_limit", reply, steps: step };
}

async function runTool(call: ToolCall, deps: LoopDeps, step: number): Promise<string> {
  const tool = deps.tools.find((candidate) => candidate.spec.name === call.name);
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
  } catch {
    return JSON.stringify({ error: "Argumente sind kein gültiges JSON." });
  }
  await deps.emit({ type: "tool_call", data: { tool: call.name, callId: call.id, args: preview(args), step } });
  const started = Date.now();
  if (!tool) return JSON.stringify({ error: `Werkzeug "${call.name}" steht dir nicht zur Verfügung.` });
  // An incomplete call never becomes an approval: the model gets the problem and tries again.
  const problem = tool.check?.(args);
  if (problem) {
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: false, preview: problem, step } });
    return JSON.stringify({ error: problem, hint: "Rufe das Werkzeug mit vollständigen Argumenten erneut auf." });
  }
  // Nothing to do, nothing to approve. A failing look only means the ordinary way is taken.
  const done = tool.already ? await tool.already(args, deps.context).catch(() => null) : null;
  if (done) {
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: true, preview: preview(done), step, durationMs: Date.now() - started } });
    return JSON.stringify(done);
  }
  const verdict = await deps.policy(tool, args);
  const policy = { class: verdict.class, level: verdict.level, reason: verdict.reason, version: verdict.policyVersion };
  if (verdict.decision === "deny") {
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: false, preview: verdict.reason, step, policy } });
    return JSON.stringify({ error: verdict.reason });
  }
  if (verdict.decision === "approve") {
    const { approvalId, description } = await deps.requestApproval(call.name, args, verdict);
    await deps.emit({ type: "approval_requested", data: { approvalId, tool: call.name, step, ...description, policy } });
    return JSON.stringify({
      status: "pending_approval",
      approvalId,
      note: "Ugur entscheidet über diese Aktion. Führe sie nicht erneut aus; sag ihm kurz, was du vorschlägst, und warte.",
    });
  }
  // Allowed without asking: visible in the office and the chat as an automatic decision of the project's policy.
  if (verdict.class !== "read") await deps.emit({ type: "policy_allowed", data: { tool: call.name, step, detail: verdict.detail, policy } });

  try {
    const result = await tool.run(args, deps.context);
    const resultPreview = preview(result, tool.previewChars);
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: true, preview: resultPreview, step, durationMs: Date.now() - started } });
    return JSON.stringify(result);
  } catch (error) {
    const message = error instanceof BudgetExhausted
      ? "Budget dieser Etappe erschöpft; in der nächsten Etappe erneut versuchen."
      : error instanceof Error ? error.message : String(error);
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: false, preview: message, step, durationMs: Date.now() - started } });
    return JSON.stringify({ error: message });
  }
}
