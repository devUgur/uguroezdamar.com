import type { ApprovalDescription } from "../approvals.ts";
import type { EventType } from "../events.ts";
import { MODELS_BUSY, type ChatMessage, type ToolCall, type ToolSpec, type Usage } from "../models/port.ts";
import type { Tool, ToolContext } from "../tools/port.ts";
import type { PolicyDecision } from "../policy/engine.ts";
import { redact, withoutSecrets } from "../redact.ts";
import { BudgetExhausted, type SubrequestBudget } from "./budget.ts";

/**
 * The think → tool → answer loop, free of Cloudflare APIs so it can be tested with fakes.
 * One call runs one stage: it stops before the subrequest budget runs out and reports how
 * many steps it took, and the runtime schedules the next stage.
 */
export const TOOL_RESULT_CHARS = 20_000;

/**
 * A result longer than the limit is cut, and says so: a silent cut leaves half a JSON document, and the model either
 * trusts a file or diff that ends in the middle or reads it again.
 */
export function clipResult(output: string): string {
  if (output.length <= TOOL_RESULT_CHARS) return output;
  const note = `\n[Gekürzt: ${TOOL_RESULT_CHARS} von ${output.length} Zeichen. Der Rest fehlt; lies gezielter (Abschnitt, Pfad, Filter).]`;
  return output.slice(0, TOOL_RESULT_CHARS - note.length) + note;
}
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
  model(request: { messages: ChatMessage[]; tools: ToolSpec[]; toolChoice?: "auto" | "none" }, onDelta: (text: string) => void): Promise<ModelTurn>;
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
  /**
   * Asked before every model call: what the owner said into the run by voice. The host has stored his words in the
   * history by then; the message returned only steers this one call and is not stored.
   */
  interjection?: () => Promise<ChatMessage | null>;
  /**
   * The model sent the same incomplete call twice although the error named the form (efficiency plan E9): the host
   * may give the rest of the run to a stronger model. Called once per run.
   */
  struggling?: () => void;
  /**
   * Asked before every step: why the run has to end now (its token or cost limit, E11), or null. With a reason the
   * step is the last one: no tools, the model delivers what it has and says what is open.
   */
  overLimit?: () => Promise<string | null>;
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

/**
 * A call repeated with the same arguments brings nothing new (24 identical memory_update calls of a weak model, UGR-11,
 * 05.12.2026). From the third time it is refused with a hint; from the fifth the run goes to its last round.
 */
export const REPEAT_REFUSE = 3;
export const REPEAT_STOP = 5;
/**
 * The same error from different calls is the same dead end (hardening plan H7, after the stuck detector of OpenHands):
 * from the third time in a row the model is told so with the result, from the fifth the run goes to its last round.
 */
/** The same incomplete call this often: the model does not get the form, a stronger one takes over (E9). */
export const SAME_ERROR_RAISE = 2;
const INCOMPLETE = "Rufe das Werkzeug mit vollständigen Argumenten erneut auf.";
export const SAME_ERROR_HINT = 3;
export const SAME_ERROR_STOP = 5;
const SAME_ERROR = "Derselbe Fehler zum wiederholten Mal: Dieser Weg führt nicht weiter. Nimm einen anderen oder liefere dein Ergebnis und nenne das Hindernis.";
const REPEATED =
  "Diesen Aufruf hast du mit denselben Argumenten schon mehrmals gemacht; sein Ergebnis steht oben und ändert sich nicht. Mach mit etwas anderem weiter oder liefere dein Ergebnis.";
/**
 * The last round of a run answers in text (the model is told so and, where the provider allows it, may call no tool):
 * a run that reached its step limit still delivers what it has instead of stopping empty-handed.
 */
const FINAL: ChatMessage = {
  role: "user",
  content:
    "Letzte Runde dieses Laufs: Es gibt keine Werkzeuge mehr. Liefere jetzt dein Ergebnis vollständig und in der Form, die dein Auftrag verlangt, aus dem, was du bisher gelesen hast. Was du nicht mehr prüfen konntest, nennst du ausdrücklich als offen.",
};
const NO_TOOLS_LEFT = JSON.stringify({ error: "In der letzten Runde gibt es keine Werkzeuge mehr." });
/**
 * So often a refused final call (a choice with a wrong action) is offered again. On dev a run needed three more rounds
 * for it (05.12.2026): four seconds in which the owner, who had heard the answer, waited for nothing.
 */
export const FINAL_RETRIES = 2;
/** Not stored: the answer beside the refused call stands, and the round after it only corrects the call. */
const OFFER_AGAIN: ChatMessage = {
  role: "user",
  content:
    "Deine Antwort steht schon und ist bei Ugur angekommen. Schreib sie nicht noch einmal und schreib auch sonst keinen Text: Ruf nur das abgelehnte Werkzeug mit berichtigten Angaben auf. Geht das nicht, antworte leer.",
};

export async function runAgentLoop(deps: LoopDeps): Promise<LoopOutcome> {
  const specs = deps.tools.map((tool) => tool.spec);
  let step = deps.stepsDone;
  let nudges = 0;
  let nudgeNext = false;
  let wrapUp = false;
  // The answer written beside a final call that was refused, and how often that call was offered again.
  let answered = "";
  let offeredAgain = 0;
  const repeats = new Map<string, number>();
  // The error the last calls ended on, and how many in a row.
  let lastError = "";
  let sameErrors = 0;
  let raised = false;

  while (step < deps.maxSteps) {
    if (deps.budget.remaining < STEP_RESERVE) return { kind: "paused", steps: step };
    step += 1;
    await deps.emit({ type: "thinking", data: { step } });
    const over = wrapUp ? null : ((await deps.overLimit?.().catch(() => null)) ?? null);
    if (over) wrapUp = true;
    const last = specs.length > 0 && (wrapUp || step === deps.maxSteps);
    const finalRound: ChatMessage = over ? { role: "user", content: `${over} ${FINAL.content}` } : FINAL;

    let turn: ModelTurn;
    try {
      const cutIn = (await deps.interjection?.()) ?? null;
      // The owner spoke into the run: his words count, not the reminder to do what was announced before them.
      const reminder = [...(last ? [finalRound] : nudgeNext && !cutIn ? [NUDGE] : []), ...(answered && !cutIn ? [OFFER_AGAIN] : []), ...(cutIn ? [cutIn] : [])];
      nudgeNext = false;
      turn = await deps.model(
        { messages: [deps.system, ...(await deps.history.recent()), ...reminder], tools: specs, ...(last ? { toolChoice: "none" as const } : {}) },
        // An answer that stands is not written a second time: nobody reads or hears the round that corrects its call.
        answered ? () => undefined : (text) => deps.delta(step, text),
      );
    } catch (error) {
      if (error instanceof BudgetExhausted) return { kind: "paused", steps: step - 1 };
      const message = error instanceof Error ? error.message : String(error);
      // Busy models are no error: the run waits for them, and the workflow parks the step (workflow/engine.ts).
      await deps.emit({ type: message.startsWith(MODELS_BUSY) ? "models_busy" : "error", data: { step, message } });
      return { kind: "failed", reply: `Das Modell hat nicht geantwortet: ${message}`, steps: step };
    }

    // The round after a refused final call repeats the answer it corrects (seen on dev). The answer is kept once.
    if (answered && turn.message.toolCalls?.length && turn.message.content) turn = { ...turn, message: { ...turn.message, content: null } };
    // Text written next to tool calls is the agent thinking aloud. It is kept with the step, so the transcript still
    // shows it after the run (ADR 0049); a final answer is its own `message` event and is not repeated here.
    const aside = turn.message.toolCalls?.length && typeof turn.message.content === "string" ? turn.message.content.trim() : "";
    await deps.emit({
      type: "model_result",
      data: {
        step,
        model: turn.model,
        ...(turn.usage.cacheReadTokens ? { cacheReadTokens: turn.usage.cacheReadTokens } : {}),
        ...(aside ? { text: preview(aside, ASIDE_CHARS) } : {}),
      },
      tokensIn: turn.usage.inputTokens,
      tokensOut: turn.usage.outputTokens,
      costUsd: turn.costUsd,
    });
    await deps.history.append(turn.message);

    const calls = turn.message.toolCalls ?? [];
    if (last && calls.length && !calls.every((call) => (deps.finalTools ?? []).includes(call.name))) {
      // A provider that ignored the ban: every call gets a result so the conversation stays valid, none runs.
      for (const call of calls) await deps.history.append({ role: "tool", toolCallId: call.id, content: NO_TOOLS_LEFT });
      const content: unknown = turn.message.content;
      const text = (typeof content === "string" ? content : "").trim();
      if (text) {
        await deps.emit({ type: "message", data: { text, step } });
        return { kind: "done", reply: text, steps: step };
      }
      break;
    }
    const final = deps.finalTools ?? [];
    if (calls.length && calls.every((call) => final.includes(call.name))) {
      let refused = false;
      for (const call of calls) {
        const output = await runTool(call, deps, step);
        refused ||= output.startsWith('{"error"');
        await deps.history.append({ role: "tool", toolCallId: call.id, content: clipResult(output) });
      }
      const content: unknown = turn.message.content;
      const text = (typeof content === "string" ? content : content == null ? "" : JSON.stringify(content)).trim();
      // A refused final call (a choice with a wrong action) gets another round: the model reads why and offers again.
      // What it wrote beside the call is the answer and stays it; without the choice, when that never comes right.
      if (refused && offeredAgain < FINAL_RETRIES && !last) {
        offeredAgain += 1;
        answered ||= text;
        continue;
      }
      const reply = answered || text || "Wie soll es weitergehen?";
      await deps.emit({ type: "message", data: { text: reply, step } });
      return { kind: "done", reply, steps: step };
    }
    if (!calls.length) {
      // The reminder is not stored: it only steers the next model call, so the chat shows no message Ugur did not write.
      if (!last && nudges < MAX_NUDGES && specs.length && announcesUndoneWork(turn.message.content ?? "")) {
        nudges += 1;
        nudgeNext = true;
        continue;
      }
      const content: unknown = turn.message.content;
      const reply = (typeof content === "string" ? content : content == null ? "" : JSON.stringify(content)).trim() || answered || "(keine Antwort)";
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
      const key = `${call.name}\u0000${call.arguments}`;
      const seen = (repeats.get(key) ?? 0) + 1;
      repeats.set(key, seen);
      if (seen >= REPEAT_REFUSE) {
        if (seen >= REPEAT_STOP) wrapUp = true;
        await deps.emit({ type: "tool_call", data: { tool: call.name, callId: call.id, args: redact(preview(call.arguments)), step } });
        await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: false, preview: `${seen}. gleicher Aufruf, nicht ausgeführt`, step } });
        await deps.history.append({ role: "tool", toolCallId: call.id, content: JSON.stringify({ error: REPEATED, repeated: seen }) });
        continue;
      }
      let output = await runTool(call, deps, step);
      const failure = errorOf(output);
      sameErrors = failure && failure === lastError ? sameErrors + 1 : failure ? 1 : 0;
      lastError = failure;
      if (sameErrors === SAME_ERROR_RAISE && output.includes(INCOMPLETE) && !raised) {
        raised = true;
        deps.struggling?.();
      }
      if (sameErrors >= SAME_ERROR_HINT) {
        if (sameErrors >= SAME_ERROR_STOP) wrapUp = true;
        output = JSON.stringify({ error: failure, stuck: SAME_ERROR, sameError: sameErrors });
      }
      await deps.history.append({ role: "tool", toolCallId: call.id, content: clipResult(output) });
    }
    if (deferred) return { kind: "paused", steps: step };
  }

  const reply = `Ich habe nach ${deps.maxSteps} Schritten angehalten, damit nichts aus dem Ruder läuft. Sag mir, ob ich weitermachen soll.`;
  await deps.emit({ type: "message", data: { text: reply, step } });
  return { kind: "step_limit", reply, steps: step };
}

/** The error a tool call ended on, "" for a result. An approval that waits is no error. */
function errorOf(output: string): string {
  if (!output.startsWith('{"error"')) return "";
  try {
    const error = (JSON.parse(output) as { error?: unknown }).error;
    return typeof error === "string" ? error : "";
  } catch {
    return "";
  }
}

async function runTool(call: ToolCall, deps: LoopDeps, step: number): Promise<string> {
  const tool = deps.tools.find((candidate) => candidate.spec.name === call.name);
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(call.arguments || "{}") as Record<string, unknown>;
  } catch {
    return JSON.stringify({ error: "Argumente sind kein gültiges JSON." });
  }
  await deps.emit({ type: "tool_call", data: { tool: call.name, callId: call.id, args: redact(preview(withoutSecrets(args))), step } });
  const started = Date.now();
  if (!tool) return JSON.stringify({ error: `Werkzeug "${call.name}" steht dir nicht zur Verfügung.` });
  // An incomplete call never becomes an approval: the model gets the problem and tries again.
  const problem = tool.check?.(args);
  if (problem) {
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: false, preview: problem, step } });
    return JSON.stringify({ error: problem, hint: INCOMPLETE });
  }
  // Nothing to do, nothing to approve. A failing look only means the ordinary way is taken.
  const done = tool.already ? await tool.already(args, deps.context).catch(() => null) : null;
  if (done) {
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: true, preview: preview(done), step, durationMs: Date.now() - started } });
    return JSON.stringify(done);
  }
  // Cannot work yet: the model hears why and does what is missing first, instead of Ugur approving a sure failure.
  const blocked = tool.blocked ? await tool.blocked(args, deps.context).catch(() => null) : null;
  if (blocked) {
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: false, preview: blocked, step, durationMs: Date.now() - started } });
    return JSON.stringify({ error: blocked });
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
    // No credential reaches a model or a log, whatever file or output it stood in (efficiency plan E19).
    const result = withoutSecrets(await tool.run(args, deps.context));
    const resultPreview = redact(preview(result, tool.previewChars));
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: true, preview: resultPreview, step, durationMs: Date.now() - started } });
    return JSON.stringify(result);
  } catch (error) {
    const message = error instanceof BudgetExhausted
      ? "Budget dieser Etappe erschöpft; in der nächsten Etappe erneut versuchen."
      : redact(error instanceof Error ? error.message : String(error));
    await deps.emit({ type: "tool_result", data: { tool: call.name, callId: call.id, ok: false, preview: message, step, durationMs: Date.now() - started } });
    return JSON.stringify({ error: message });
  }
}
