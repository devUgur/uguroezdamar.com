import { loadAgentSettings, stepsOf } from "../agents/settings.ts";
import type { ThreadSummary } from "./context.ts";
import { serverToolsFor } from "../mcp/servers.ts";
import { conversationSkills } from "../skills/runtime.ts";
import { finishRun, recordModelCall, recordToolCall, setRunSeat, startRun } from "../usage/ledger.ts";
import { budgetState } from "../work/limits.ts";
import { anyStrict, effectivePolicy } from "../projects/policy.ts";
import { AGENTS } from "../agents/registry.ts";
import { APPROVAL_TTL_SECONDS, approvalHash, type ApprovalRisk, describeApproval } from "../approvals.ts";
import { CLASSES, onlyReads } from "../policy/catalog.ts";
import type { Env } from "../env.ts";
import type { ThreadHost, ThreadStorePort, SchedulerPort } from "./thread-store.ts";
import { agentLevel, decide, loadProjectPolicy, recordDecision } from "../policy/engine.ts";
import { INTENT_ASKS, intentPrompt, parseIntent, withOrder, type OwnerOrder } from "../policy/intent.ts";
import { ASSISTANT_TOOLS, loadMandate, MANDATE_ACTS_PER_RUN, MANDATE_RESTS, mandateFor, mandateRule, readsForeign, ticketLevel } from "../policy/mandate.ts";
import { batchedLive, type LiveBatch } from "./live-batch.ts";
import { loadGithubApp } from "../github/app-store.ts";
import { emit } from "../events.ts";
import type { ChatMessage } from "../models/port.ts";
import { ModelRouter, type FailedAttempt, type PinnedModel, type RoutedResult } from "../models/router.ts";
import { TALK_ALIAS } from "../models/config.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { BudgetExhausted, SubrequestBudget } from "./budget.ts";
import { HEARTBEAT_MS, HISTORY_LIMIT, MAX_RESUMES, runLimitReason, STALE_RUN_MS, STALL_MS } from "./limits.ts";
import { tierAbove } from "../intelligence/task-intelligence.ts";
import { DeltaBuffer } from "./delta-buffer.ts";
import { finishTaskRun } from "./task-outcome.ts";
import { SUMMARY, ThreadMemory } from "./thread-memory.ts";
import { runAgentLoop, type LoopEvent } from "./loop.ts";
import type { Accepted, AgentRuntimePort, AgentStatus, ChatInput, MachineAnswer, NoticeInput, ResumeInput } from "./port.ts";
import { abandonLocalAsk, type MachinePurpose, startLocalAsk } from "../nodes/ask.ts";
import { DESIGNER } from "../workflow/design.ts";
import { fileMachinePlan, planDraftEmpty } from "../nodes/plan.ts";
import { producedBy } from "../workflow/flows.ts";
import { goalIn } from "../workflow/onboarding.ts";
import { REPORT_SUBMIT, submitToolOf } from "../workflow/report.ts";
import { patchIn } from "../workflow/review.ts";
import { PLANNER } from "../workflow/planning.ts";
import { nodeSeat } from "../work/seats.ts";
import { TOOL_NAMES } from "../tools/names.ts";
import { projectMemories } from "../tools/workspace.ts";
import type { ToolContext } from "../tools/port.ts";
import { toolsByName } from "../tools/registry.ts";
import { conversationRule, DELEGATE, interjectionNote, SITUATION, TEAM_STATUS, voiceRule, WORK_AMEND } from "../tools/team.ts";
import { CHOICES_TOOL, optionsFromSituation, type NextOption } from "../work/choices.ts";
import { reportConversation } from "../work/delegation-report.ts";
import type { NextStep } from "../work/situation.ts";
import { PLAN_REVISE, planConversationTools } from "../tools/work.ts";
import { planConversation } from "../work/plan.ts";

/** What a planner step on a machine writes, by what the step produces (orchestration plan O1); other steps stay in the cloud. */
const MACHINE_PURPOSE: Record<string, MachinePurpose> = { plan: "plan", goal: "goal", patch: "review", design: "design" };
/** Who may hand a step to a machine: the planner its plan, goal and review; the Designer its design (O4). */
const MACHINE_AGENT: Record<MachinePurpose, string> = { plan: PLANNER, goal: PLANNER, review: PLANNER, design: DESIGNER };

export type { ChatInput, ResumeInput } from "./port.ts";
/** Kept here for callers from before the split (ADR 0056, A4). */
export { reviewHasPassingEvidence } from "./task-outcome.ts";


interface ProjectRow {
  id: string;
  name: string;
  repo: string | null;
  status: string;
  /** 'private' projects only talk to models that never train on the content (see models/config.ts). */
  visibility: string;
  /** Explicit data policy, NULL follows visibility (projects/policy.ts). */
  model_policy: string | null;
  write_mode?: string | null;
  default_branch?: string | null;
}

interface RunState {
  tenantId: string;
  threadId: string;
  agentId: string;
  projectId: string;
  taskId?: string;
  steps: number;
  stages: number;
  startedAt: number;
  touchedAt: number;
  /** Row in the usage ledger (runs); missing on runs started before the ledger existed. */
  runId?: string;
  /** First message id of this run: everything from here goes to the model in full (runtime/context.ts). */
  historyFrom?: number;
  /** The run was offered to the machine of its conversation (ADR 0055); a later stage does not offer it again. */
  placed?: boolean;
  /** The question a machine answers for this run. While it is set no stage runs: the run waits for machineAnswer(). */
  machine?: { jobId: string; nodeId: string; deadline: number; purpose?: MachinePurpose };
  /** Why the cloud answers a conversation that belongs to a machine; the answer opens with it. */
  cloudReason?: string;
  /** When the stage in progress began; unset between stages. With an old touchedAt it says the stage was cut off. */
  inStage?: number;
  /** How often the current stage was taken up again after being cut off (MAX_RESUMES). */
  resumes?: number;
  /**
   * The runtime instance that runs the stage. A host keeps one instance per thread (a Durable Object; the Node host's
   * map), so another instance means the one that ran it is gone: the stage is taken up after two missed heartbeats,
   * not after STALL_MS (07.12.2026: six deploys of api-dev in 45 minutes cut off every stage that ran).
   */
  stageHost?: string;
  /** The run was told that a spent budget leaves it the free models only (budget_free); said once per run. */
  freeOnly?: boolean;
}

/** What a tool call cut off with its run gets as its result, so the conversation stays valid and the model knows. */
export const CUT_OFF =
  "Unterbrochen: Die Plattform wurde während dieses Aufrufs neu gestartet. Ob er gewirkt hat, ist offen. Prüfe den Stand (lesen), bevor du ihn wiederholst.";

/** The tool calls of the last assistant message that have no result yet; [] when the conversation went on after it. */
export function openToolCalls(messages: readonly ChatMessage[]): string[] {
  let index = messages.length - 1;
  while (index >= 0 && !(messages[index]?.role === "assistant" && messages[index]?.toolCalls?.length)) index -= 1;
  if (index < 0) return [];
  const after = messages.slice(index + 1);
  if (after.some((message) => message.role !== "tool")) return [];
  const answered = new Set(after.map((message) => message.toolCallId));
  return (messages[index]?.toolCalls ?? []).map((call) => call.id).filter((id) => !answered.has(id));
}

/** How a failed model attempt reads in the live view. */
export function attemptLine(kind: string): string {
  return (
    {
      rate_limit: "Limit erreicht",
      outage: "überlastet",
      timeout: "antwortet nicht",
      not_found: "nicht mehr verfügbar",
      auth: "Schlüssel abgelehnt",
      billing: "kein Guthaben mehr",
      context: "Gespräch zu lang",
      no_tools: "ohne Werkzeuge",
      rejected: "lehnt die Anfrage ab",
      bad_output: "leere Antwort",
    }[kind] ?? "fehlgeschlagen"
  );
}

/** A value with its object keys sorted: two calls with the same arguments in another order compare equal. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted((value as Record<string, unknown>)[key])]));
}

/** The open approval of the conversation for the same tool with the same arguments; null without one. */
export async function openApprovalFor(env: Env, tenantId: string, threadId: string, tool: string, args: Record<string, unknown>): Promise<string | null> {
  const { results } = await env.DB.prepare(
    "SELECT id, details FROM approvals WHERE tenant_id = ? AND thread_id = ? AND action = ? AND status = 'pending' AND (expires_at IS NULL OR expires_at > unixepoch()) ORDER BY created_at",
  ).bind(tenantId, threadId, tool).all<{ id: string; details: string }>();
  const wanted = JSON.stringify(sorted(args));
  const same = results.find((row) => JSON.stringify(sorted((JSON.parse(row.details) as { args?: unknown }).args ?? {})) === wanted);
  return same?.id ?? null;
}

/** How the cloud's answer in a machine's conversation begins, so the owner knows who answered and why. */
export const cloudNotice = (reason: string) => `Aus der Cloud beantwortet: ${reason}`;

const RUN = "run";
const INBOX = "inbox";
/** How the owner talks with this thread at the moment (ADR 0060); see VoiceState. */
const VOICE = "voice";
interface VoiceState {
  /** His last message was spoken: the answer is heard, not read. */
  spoken: boolean;
  /** He spoke into a run: it reads his words at its next step, not after its end. */
  cutIn?: boolean;
  /** The sentence he heard last when he cut in. */
  cutOff?: string;
}
/**
 * Whether the run in progress (or the next one) answers a message of the owner himself (ChatInput.owner). A run that
 * the platform began, with the outcome of an approval or the message of another agent, does not: it works without the
 * owner's mandate (ADR 0073).
 */
const OWN_TOOLS: ReadonlySet<string> = new Set(TOOL_NAMES);
/** The roles whose ticket inherits the owner's order when the Assistent gives work on (work/delegation.ts). */
const ORDER_ROLES: ReadonlySet<string> = new Set(["developer", "devops"]);
const ASKED = "asked";
/** The run read foreign content: the owner's mandate rests until he writes again (policy/mandate.ts, readsForeign). */
const FOREIGN = "foreign";
/** The owner's own last messages, verbatim: what an action under the mandate is checked against (policy/intent.ts). */
const ORDERS = "orders";
/** The event id of the owner's last message in this conversation: the order its runs follow from (work/order.ts, E12). */
const ORDER_ID = "orderId";
/** Notes of the platform that came while a run was going (orchestration plan O2); they follow its answer. */
const NOTICES = "notices";
/** Private repositories whose content entered this thread (legacy: true); see ToolContext.markPrivate. */
type PrivateMark = boolean | string[];
interface Submitted {
  runId: string | null;
  text: string;
}
/** Set once private repository content entered this thread; see ToolContext.markPrivate. */
const PRIVATE_THREAD = "private";
/** What a step handed in with report_submit or patch_submit (tools/submit.ts), with the run it belongs to. */
const SUBMITTED = "submitted";
/**
 * The runtime of one chat thread, implementing AgentRuntimePort. It only needs a ThreadHost (its store and its
 * scheduler, ADR 0045) and Env: a Durable Object hosts it on Cloudflare (cloudflare/agent-object.ts), shared SQL on the
 * Node host. It keeps the thread's conversation in the store and runs the loop in stages: every stage is a wake-up with
 * a fresh subrequest budget (Workers Free: 50 external calls per invocation). chat() and
 * resume() only queue work; results reach the portal as events through the live hub.
 */
export class ThreadRuntime implements AgentRuntimePort {
  private readonly state: ThreadStorePort;
  private readonly scheduler: SchedulerPort;
  private readonly env: Env;
  /** Live messages of this thread go out bundled (runtime/live-batch.ts): one hub request per burst, not per event. */
  private readonly live: LiveBatch;
  /** Summary, working memory and the window a run sees (runtime/thread-memory.ts). */
  private readonly memory: ThreadMemory;

  constructor(host: ThreadHost, env: Env) {
    this.state = host.store;
    this.scheduler = host.scheduler;
    this.live = batchedLive(env);
    this.env = this.live.env;
    this.memory = new ThreadMemory(this.state, this.env);
  }

  async chat(input: ChatInput): Promise<Accepted> {
    const said = await emit(this.env, {
      tenantId: input.tenantId,
      threadId: input.threadId,
      agentId: input.agentId,
      projectId: input.projectId,
      taskId: input.taskId,
      type: "user_message",
      data: { text: input.text, ...(input.voice ? { spoken: true } : {}) },
    });
    // Spoken into a run, or after the owner cut the voice off: the agent is told so at its next step. A typed message
    // ends the speaking; the thread of a ticket never speaks. Stored before the run can begin.
    if (input.voice && !input.taskId) {
      const cutIn = input.voice.cutOff !== undefined || Boolean(await this.activeRun());
      await this.state.put<VoiceState>(VOICE, { spoken: true, ...(cutIn ? { cutIn: true, cutOff: input.voice.cutOff ?? "" } : {}) });
    } else if ((await this.state.get<VoiceState>(VOICE))?.spoken) {
      await this.state.put<VoiceState>(VOICE, { spoken: false });
    }
    // His own words begin or join the run: from here on it acts on his order. Anything else that begins a run takes it away.
    if (input.owner) {
      if (!input.taskId && said.id) await this.state.put(ORDER_ID, said.id);
      await this.state.put(ASKED, true);
      await this.state.delete(FOREIGN);
      // Kept apart from the history: there the platform's notes are "user" messages too, here are only his words.
      if (!input.taskId) {
        const before = (await this.state.messages.recent(12)).reverse().find((message) => message.role === "assistant" && !message.toolCalls?.length && typeof message.content === "string" && message.content.trim());
        await this.state.put(ORDERS, withOrder(await this.state.get<OwnerOrder[]>(ORDERS), input.text, typeof before?.content === "string" ? before.content : null));
      }
    }
    else if (!(await this.activeRun())) await this.state.delete(ASKED);
    return this.enqueue(input.tenantId, input.threadId, input.agentId, input.projectId, input.text, input.taskId);
  }

  /**
   * The owner spoke into the run (see VoiceState): his words go into the history now, between two steps, where a tool
   * call and its result stay together; the note that he cut in is for one model call and is not stored.
   */
  private async interjection(): Promise<ChatMessage | null> {
    const voice = await this.state.get<VoiceState>(VOICE);
    if (!voice?.cutIn) return null;
    const inbox = (await this.state.get<string[]>(INBOX)) ?? [];
    for (const text of inbox) await this.append({ role: "user", content: text });
    if (inbox.length) await this.state.delete(INBOX);
    await this.state.put<VoiceState>(VOICE, { spoken: voice.spoken });
    return { role: "user", content: interjectionNote(voice.cutOff) };
  }

  /**
   * What delegated work did, said by the platform without a model (orchestration plan O2). A note never cuts into a
   * run: while one is going it waits and follows the run's answer, so a tool call and its result stay together.
   */
  async notice(input: NoticeInput): Promise<void> {
    try {
      if (await this.activeRun()) {
        const waiting = (await this.state.get<NoticeInput[]>(NOTICES)) ?? [];
        await this.state.put(NOTICES, [...waiting, input].slice(-10));
        return;
      }
      await this.writeNotice(input);
    } finally {
      await this.live.flush();
    }
  }

  private async writeNotice(input: NoticeInput): Promise<void> {
    await this.append({ role: "assistant", content: input.text });
    await emit(this.env, {
      tenantId: input.tenantId,
      threadId: input.threadId,
      agentId: input.agentId,
      projectId: input.projectId,
      type: "message",
      data: { text: input.text, notice: true, ...(input.next.length ? { next: input.next } : {}) },
    });
  }

  /** The notes that waited for the run that just ended. */
  private async flushNotices(): Promise<void> {
    const waiting = (await this.state.get<NoticeInput[]>(NOTICES)) ?? [];
    if (!waiting.length) return;
    await this.state.delete(NOTICES);
    for (const input of waiting) await this.writeNotice(input);
  }

  /** Called after Ugur decided on an approval: the agent learns the outcome and carries on. */
  async resume(input: ResumeInput): Promise<Accepted> {
    const note = `[System] Freigabe ${input.approvalId} für ${input.tool} wurde ${
      input.approved ? "erteilt und ausgeführt" : "abgelehnt"
    }. Ergebnis: ${input.outcome}`;
    // The outcome of an approval is the platform's note, not a new order of the owner.
    if (!(await this.activeRun())) await this.state.delete(ASKED);
    return this.enqueue(input.tenantId, input.threadId, input.agentId, input.projectId, note, input.taskId);
  }

  async stop(): Promise<void> {
    const run = await this.state.get<RunState>(RUN);
    await this.state.delete([RUN, INBOX]);
    await this.scheduler.cancel();
    if (run) {
      if (run.runId) await finishRun(this.env, run.tenantId ?? OWNER_TENANT, run.runId, "stopped", { steps: run.steps, stages: run.stages, outcome: "gestoppt" });
      await emit(this.env, { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, taskId: run.taskId, type: "stopped", data: { steps: run.steps } });
      if (run.taskId) await finishTaskRun(this.env, run, "cancelled", "Agentenlauf gestoppt. Die Aufgabe kann nach Prüfung erneut gestartet werden.");
    }
  }

  /** True when content this thread has seen must stay with providers that do not evaluate it. */
  private async privateRestricted(tenantId: string): Promise<boolean> {
    const seen = await this.state.get<PrivateMark>(PRIVATE_THREAD);
    if (seen === true) return true;
    return Array.isArray(seen) ? anyStrict(this.env, tenantId, seen) : false;
  }

  async status(tenantId: string = OWNER_TENANT): Promise<AgentStatus> {
    const run = await this.activeRun();
    const base = run ? { running: true, step: run.steps, startedAt: run.startedAt } : { running: false, step: 0 };
    return { ...base, private: await this.privateRestricted(tenantId) };
  }

  /** History and status in one call: viewing a conversation costs one Durable Object request, not two. */
  async view(tenantId: string = OWNER_TENANT): Promise<{ messages: ChatMessage[]; status: AgentStatus }> {
    const [messages, status] = await Promise.all([this.history(), this.status(tenantId)]);
    return { messages, status };
  }

  async history(): Promise<ChatMessage[]> {
    return this.memory.recent(200);
  }

  async reset(): Promise<void> {
    await this.stop();
    await this.state.messages.clear();
    await this.state.delete([PRIVATE_THREAD, SUMMARY, VOICE]);
  }

  /** Messages wait in the inbox until a stage boundary, so tool-call sequences stay intact. */
  private async enqueue(tenantId: string, threadId: string, agentId: string, projectId: string, text: string, taskId?: string): Promise<Accepted> {
    const inbox = (await this.state.get<string[]>(INBOX)) ?? [];
    inbox.push(text);
    await this.state.put(INBOX, inbox);
    if (await this.activeRun()) {
      return { accepted: true, busy: true, message: "Ich arbeite gerade; dein Hinweis fließt in den nächsten Schritt ein." };
    }
    const now = Date.now();
    await this.state.put<RunState>(RUN, await this.openRun({ tenantId, threadId, agentId, projectId, taskId, steps: 0, stages: 0, startedAt: now, touchedAt: now }));
    await this.scheduler.wakeAt(now);
    return { accepted: true };
  }

  /**
   * The run in progress. A cloud run that went quiet is not dropped: dropping it ended it without a word, and the office
   * showed the agent at work for good. It is woken instead; its alarm takes it up again or ends it with the reason
   * (stageAlarm). A machine's run that went quiet ends as before, now with an event.
   */
  private async activeRun(): Promise<RunState | undefined> {
    const run = await this.state.get<RunState>(RUN);
    if (!run) return undefined;
    const quiet = Date.now() - run.touchedAt;
    if (!run.machine && quiet > 2 * STALL_MS) {
      await this.scheduler.wakeAt(Date.now());
      return run;
    }
    if (run.machine && quiet > STALE_RUN_MS) {
      await this.state.delete(RUN);
      const reason = "Agentenlauf ist abgelaufen. Bitte Aufgabe prüfen und erneut starten.";
      if (run.runId) await finishRun(this.env, run.tenantId ?? OWNER_TENANT, run.runId, "failed", { steps: run.steps, stages: run.stages, outcome: "abgelaufen" });
      if (run.taskId) await finishTaskRun(this.env, run, "failed", reason);
      await emit(this.env, { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, taskId: run.taskId, type: "error", data: { message: reason } }).catch(() => undefined);
      return undefined;
    }
    return run;
  }

  /** This instance, for RunState.stageHost. */
  private readonly hostId = crypto.randomUUID();
  /** The newest moment the stage in progress said it is alive; at most once per 15 s, never for a run that ended. */
  private touchedAt = 0;
  private async touch(run: RunState): Promise<void> {
    const now = Date.now();
    if (now - this.touchedAt < 15_000) return;
    this.touchedAt = now;
    const stored = await this.state.get<RunState>(RUN);
    // Stopped or replaced meanwhile: a heartbeat must not bring a run back.
    if (!stored || stored.runId !== run.runId) return;
    await this.state.put<RunState>(RUN, { ...stored, steps: run.steps, touchedAt: now });
  }

  /**
   * A stage that was cut off while it ran (stageAlarm). Alive elsewhere (recent heartbeat): wait for it. Cut off: its
   * open tool calls get a result that says so, and the run goes on from there, at most MAX_RESUMES times in a row;
   * then it ends with the reason, which the workflow reads like any failed pass. True when the alarm is done.
   */
  private async cutOff(run: RunState): Promise<boolean> {
    const quiet = Date.now() - run.touchedAt;
    // Its own instance still beats while the stage runs; another one cannot, once two heartbeats are missed.
    const limit = run.stageHost === this.hostId ? STALL_MS : 2 * HEARTBEAT_MS;
    if (quiet < limit) {
      await this.scheduler.wakeAt(run.touchedAt + limit + 15_000);
      return true;
    }
    const base = { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, taskId: run.taskId };
    const resumes = (run.resumes ?? 0) + 1;
    if (resumes > MAX_RESUMES) {
      const reason = `Der Lauf wurde ${MAX_RESUMES}-mal hintereinander mitten in einer Etappe unterbrochen (Neustart der Plattform) und hat aufgegeben. Er kann neu gestartet werden.`;
      await this.state.delete(RUN);
      if (run.runId) await finishRun(this.env, run.tenantId, run.runId, "failed", { steps: run.steps, stages: run.stages, outcome: reason });
      if (run.taskId) await finishTaskRun(this.env, run, "failed", reason).catch(() => undefined);
      await emit(this.env, { ...base, type: "error", data: { message: reason } }).catch(() => undefined);
      await this.ended(run, "failed", reason).catch(() => undefined);
      return true;
    }
    const open = openToolCalls(await this.memory.recent(40));
    for (const id of open) await this.append({ role: "tool", toolCallId: id, content: JSON.stringify({ error: CUT_OFF }) });
    run.resumes = resumes;
    await emit(this.env, { ...base, type: "run_resumed", data: { step: run.steps, resumes, quietSeconds: Math.round(quiet / 1000), openCalls: open.length } });
    return false;
  }

  async alarm(): Promise<void> {
    try {
      await this.stageAlarm();
    } finally {
      // Whatever the stage left waiting goes out before the host may put this thread to sleep.
      await this.live.flush();
    }
  }

  /**
   * The machine's answer to this conversation's turn (nodes/ask.ts). With an answer the turn ends like a cloud run:
   * message, ledger, next message from the inbox. Without one the cloud takes the turn and says why. An answer for a
   * run that is gone (stopped, timed out) changes nothing.
   */
  async machineAnswer(input: MachineAnswer): Promise<void> {
    try {
      const run = await this.state.get<RunState>(RUN);
      if (!run?.machine || run.machine.jobId !== input.jobId) return;
      const { machine: _machine, ...rest } = run;
      if (!input.ok) {
        await this.toCloud(rest, input.text);
        return;
      }
      let text = input.text;
      // A planning step answered on a machine (ADR 0058, B3): its plan is filed here, or the cloud plans after all.
      if (run.machine.purpose === "plan" && run.taskId) {
        const filed = await fileMachinePlan(this.env, { tenantId: run.tenantId, agentId: run.agentId, projectId: run.projectId, initiativeId: run.taskId }, text);
        if ("reason" in filed) {
          await this.toCloud(rest, filed.reason);
          return;
        }
        text = filed.text;
      }
      // The goal of a project (ADR 0059, Z3): a draft without a sound PRODUCT.md is written by the cloud instead.
      if (run.machine.purpose === "goal") {
        const draft = goalIn(text);
        if (!draft.product) {
          await this.toCloud(rest, `Der Rechner hat keinen verwendbaren Entwurf der PRODUCT.md geliefert: ${draft.problems.join(" ")}`);
          return;
        }
      }
      // A review (ADR 0059, Z4): a patch that cannot be read is written by the cloud; whether it fits the plan Ugur sees.
      if (run.machine.purpose === "review") {
        const found = patchIn(text);
        if (!found.patch) {
          await this.toCloud(rest, `Der Rechner hat keinen lesbaren Patch geliefert: ${found.problems.slice(0, 4).join(" ")}`);
          return;
        }
      }
      const base = { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, taskId: run.taskId };
      await this.append({ role: "assistant", content: text });
      await emit(this.env, { ...base, type: "message", data: { text }, runId: run.runId });
      if (run.runId) await finishRun(this.env, run.tenantId, run.runId, "done", { steps: 1, stages: 1, outcome: text });
      await this.state.delete(RUN);
      await this.scheduler.cancel();
      await this.ended(run, "done", text);
      // A step's run ends its step, as a cloud run does in stageAlarm.
      if (run.taskId && !((await this.state.get<string[]>(INBOX)) ?? []).length) await finishTaskRun(this.env, rest, "done", text);
      await this.startQueued(base);
    } finally {
      await this.live.flush();
    }
  }

  /** The cloud answers a turn its machine could not take; the run is the cloud's from here. */
  private async toCloud(run: RunState, reason: string): Promise<void> {
    if (run.runId) await setRunSeat(this.env, run.tenantId, run.runId, null);
    await emit(this.env, { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, type: "local_ask", data: { phase: "cloud", reason } });
    const now = Date.now();
    await this.state.put<RunState>(RUN, { ...run, placed: true, cloudReason: reason, touchedAt: now });
    await this.scheduler.wakeAt(now);
  }

  /**
   * After a run: the notes that waited for it, and, when this conversation is delegated work, its report to the
   * conversation it came from. A report that fails does not fail the run.
   */
  private async ended(run: RunState, outcome: "done" | "failed", reply: string): Promise<void> {
    await this.flushNotices();
    await reportConversation(this.env, { tenantId: run.tenantId ?? OWNER_TENANT, threadId: run.threadId, outcome, reply }).catch((error: unknown) => {
      console.error("delegation report failed", error instanceof Error ? error.message : error);
    });
  }

  /** Something arrived while a run was finishing: start the next one right away. */
  private async startQueued(base: { tenantId: string; threadId: string; agentId: string; projectId: string; taskId?: string }): Promise<void> {
    if (!((await this.state.get<string[]>(INBOX)) ?? []).length) return;
    const now = Date.now();
    await this.state.put<RunState>(RUN, await this.openRun({ ...base, steps: 0, stages: 0, startedAt: now, touchedAt: now }));
    await this.scheduler.wakeAt(now);
  }

  /**
   * Offers the turn of a conversation to the machine it belongs to: the developer's conversation with a seat, in a
   * project, while that machine is ready and free. True when the machine took it; the run then waits for its answer.
   * Otherwise the run notes the reason and the cloud answers as before.
   */
  private async askMachine(run: RunState): Promise<boolean> {
    run.placed = true;
    if (run.historyFrom === undefined) return false;
    if (run.taskId) return this.planOnMachine(run);
    if (run.agentId !== "developer") return false;
    const thread = await this.env.DB.prepare("SELECT seat_id FROM threads WHERE tenant_id = ? AND id = ?").bind(run.tenantId, run.threadId).first<{ seat_id: string | null }>();
    if (!thread?.seat_id) return false;
    const from = run.historyFrom;
    const spoken = (await this.state.messages.recent(HISTORY_LIMIT)).filter((message) => (message.role === "user" || message.role === "assistant") && message.content && !message.toolCalls?.length);
    const messages = spoken.filter((message) => message.id >= from && message.role === "user").map((message) => message.content ?? "");
    // An approval's outcome is a note of the platform to the cloud agent that asked for it, not a question for the machine.
    if (!messages.length || messages.every((text) => text.startsWith("[System]"))) return false;
    const asked = await startLocalAsk(this.env, {
      tenantId: run.tenantId,
      threadId: run.threadId,
      projectId: run.projectId,
      seatId: thread.seat_id,
      runId: run.runId ?? "",
      strict: await this.privateRestricted(run.tenantId),
      summary: (await this.state.get<ThreadSummary>(SUMMARY))?.text ?? null,
      history: spoken.filter((message) => message.id < from).map((message) => ({ role: message.role as "user" | "assistant", text: message.content ?? "" })),
      messages,
    }).catch((error: unknown): { reason: string } => ({ reason: `Der Rechner ließ sich nicht erreichen: ${error instanceof Error ? error.message : String(error)}` }));
    if ("reason" in asked) {
      run.cloudReason = asked.reason;
      await emit(this.env, { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, type: "local_ask", data: { phase: "cloud", reason: asked.reason } });
      return false;
    }
    run.machine = { jobId: asked.jobId, nodeId: asked.nodeId, deadline: asked.deadline };
    if (run.runId) await setRunSeat(this.env, run.tenantId, run.runId, nodeSeat(asked.nodeId), { coder: asked.coder, account: asked.account });
    await this.state.put<RunState>(RUN, { ...run, touchedAt: Date.now() });
    // A fallback only: the machine reports its answer, its loss and its own timeout by itself.
    await this.scheduler.wakeAt(asked.deadline);
    return true;
  }

  /**
   * Offers the planning step of an initiative to a machine of its project (ADR 0058, B3): the owner's subscription and
   * its strongest model think, the platform files the plan. No machine, a busy one or a revision with tickets already
   * started: the cloud planner runs as before, without a word in the plan.
   */
  private async planOnMachine(run: RunState): Promise<boolean> {
    if (!run.taskId || !run.projectId || (run.agentId !== PLANNER && run.agentId !== DESIGNER)) return false;
    const step = await this.env.DB.prepare(
      "SELECT s.step, r.kind FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id WHERE s.tenant_id = ? AND s.thread_id = ? AND s.status = 'running'",
    ).bind(run.tenantId, run.threadId).first<{ step: string; kind: string }>();
    // A plan (only a fresh draft) or a project's goal; every other step stays in the cloud.
    const purpose = step ? MACHINE_PURPOSE[producedBy(step.kind, step.step) ?? ""] ?? null : null;
    if (!purpose || MACHINE_AGENT[purpose] !== run.agentId || (purpose === "plan" && !(await planDraftEmpty(this.env, run.tenantId, run.taskId)))) return false;
    const from = run.historyFrom ?? 0;
    const prompt = (await this.state.messages.recent(HISTORY_LIMIT))
      .filter((message) => message.id >= from && message.role === "user" && message.content)
      .map((message) => message.content ?? "")
      .join("\n\n");
    if (!prompt) return false;
    const asked = await startLocalAsk(this.env, {
      tenantId: run.tenantId,
      threadId: run.threadId,
      projectId: run.projectId,
      runId: run.runId ?? "",
      strict: await this.privateRestricted(run.tenantId),
      history: [],
      messages: [],
      plan: { prompt, agentId: run.agentId, purpose },
    }).catch((error: unknown): { reason: string } => ({ reason: `Der Rechner ließ sich nicht erreichen: ${error instanceof Error ? error.message : String(error)}` }));
    if ("reason" in asked) {
      if (!("none" in asked && asked.none)) {
        await emit(this.env, { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, type: "local_ask", data: { phase: "cloud", reason: asked.reason, purpose } });
      }
      return false;
    }
    run.machine = { jobId: asked.jobId, nodeId: asked.nodeId, deadline: asked.deadline, purpose };
    if (run.runId) await setRunSeat(this.env, run.tenantId, run.runId, nodeSeat(asked.nodeId), { coder: asked.coder, account: asked.account });
    await this.state.put<RunState>(RUN, { ...run, touchedAt: Date.now() });
    await this.scheduler.wakeAt(asked.deadline);
    return true;
  }

  private async stageAlarm(): Promise<void> {
    const run = await this.state.get<RunState>(RUN);
    if (!run) return;
    if (run.machine) {
      // Woken while a machine has the turn: only its limit ends the wait from this side.
      if (Date.now() < run.machine.deadline) {
        await this.scheduler.wakeAt(run.machine.deadline);
        return;
      }
      const { machine, ...rest } = run;
      await abandonLocalAsk(this.env, run.tenantId ?? OWNER_TENANT, machine.nodeId, machine.jobId);
      await this.toCloud(rest, "Der Rechner hat in der vorgesehenen Zeit nicht geantwortet.");
      return;
    }
    // A stage that began and never ended was cut off; one that is still alive elsewhere is left alone.
    if (run.inStage && (await this.cutOff(run))) return;
    // The GitHub tools need the platform's app (ADR 0046); a stage runs outside any API request.
    await loadGithubApp(this.env);
    // A run stored before tenants existed belongs to the owner; one stored before the ledger gets its row now.
    run.tenantId ??= OWNER_TENANT;
    if (!run.runId) Object.assign(run, await this.openRun(run));
    const base = { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, taskId: run.taskId };
    try {
      run.historyFrom ??= await this.state.messages.nextId();
      const inbox = (await this.state.get<string[]>(INBOX)) ?? [];
      if (inbox.length) {
        for (const text of inbox) await this.append({ role: "user", content: text });
        await this.state.delete(INBOX);
      }

      // A conversation with the developer of a machine runs on that machine when it can (ADR 0055).
      if (!run.placed && (await this.askMachine(run))) return;

      // The stage is marked as running and says it is alive while it runs. If its host dies, the wake-up set here
      // finds it quiet and takes it up again (cutOff); the stage's own end replaces that wake-up.
      const began = Date.now();
      await this.state.put<RunState>(RUN, { ...run, inStage: began, touchedAt: began, stageHost: this.hostId });
      await this.scheduler.wakeAt(began + STALL_MS + 30_000);
      this.touchedAt = began;
      const beat = setInterval(() => void this.touch(run).catch(() => undefined), HEARTBEAT_MS);
      let outcome: Awaited<ReturnType<ThreadRuntime["stage"]>>;
      try {
        outcome = await this.stage(run);
      } finally {
        clearInterval(beat);
      }
      if (outcome.kind === "paused") {
        await this.state.put<RunState>(RUN, { ...run, stages: run.stages + 1, touchedAt: Date.now(), inStage: undefined, resumes: 0 });
        await emit(this.env, { ...base, type: "stage_paused", data: { steps: run.steps, stage: run.stages + 1 } });
        await this.scheduler.wakeAt(Date.now() + 200);
        return;
      }
      // A run that used up its steps is no failure of a model or a tool: the ledger says so (E12).
      if (run.runId) await finishRun(this.env, run.tenantId, run.runId, outcome.kind === "done" ? "done" : outcome.stepLimit ? "step_limit" : "failed", { steps: run.steps, stages: run.stages + 1, outcome: outcome.reply });
      const hasQueuedMessage = ((await this.state.get<string[]>(INBOX)) ?? []).length > 0;
      if (run.taskId && !hasQueuedMessage) await finishTaskRun(this.env, run, outcome.kind === "done" ? "done" : "failed", outcome.reply);
      await this.state.delete(RUN);
      await this.ended(run, outcome.kind === "done" ? "done" : "failed", outcome.reply);
      await this.startQueued(base);
    } catch (error) {
      // No rethrow: a retried alarm would repeat side effects. Report and end the run.
      await this.state.delete(RUN);
      const message = error instanceof Error ? error.message : String(error);
      if (run.runId) await finishRun(this.env, run.tenantId, run.runId, "failed", { steps: run.steps, stages: run.stages + 1, outcome: message });
      if (run.taskId) await finishTaskRun(this.env, run, "failed", message).catch(() => undefined);
      await emit(this.env, { ...base, type: "error", data: { message } }).catch(() => undefined);
      await this.ended(run, "failed", message).catch(() => undefined);
    }
  }

  /** One stage of the loop; updates run.steps in place. */
  private async stage(run: RunState): Promise<{ kind: "paused" } | { kind: "done" | "failed"; reply: string; stepLimit?: boolean }> {
    const { tenantId, threadId, agentId, projectId } = run;
    const base = { tenantId, threadId, agentId, projectId, taskId: run.taskId };
    const definition = AGENTS[agentId];
    if (!definition) throw new Error(`Unbekannter Agent "${agentId}"`);

    const [project, money, thread] = await Promise.all([
      this.env.DB.prepare("SELECT id, name, repo, status, visibility, model_policy, write_mode, default_branch FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<ProjectRow>(),
      // The owner's limits for the day, the project and this ticket, and the agent's own budget (work/limits.ts).
      budgetState(this.env, tenantId, agentId, projectId, run.taskId),
      this.env.DB.prepare("SELECT model, seat_id FROM threads WHERE tenant_id = ? AND id = ?").bind(tenantId, threadId).first<{ model: string | null; seat_id: string | null }>(),
    ]);
    const settings = await loadAgentSettings(this.env, tenantId, agentId);
    // Only a ticket at its own limit stops.
    if (money.stop) {
      await emit(this.env, { ...base, type: "budget_blocked", data: { scope: money.stop.scope, budget: money.stop.limitUsd, spent: money.stop.spentUsd } });
      await emit(this.env, { ...base, type: "message", data: { text: money.stop.message } });
      return { kind: "failed", reply: money.stop.message };
    }
    // A spent day of the agent, the project or the tenant: the agent goes on, but only on models that cost nothing, so
    // the spend does not grow (models/router.ts, freeOnly). Said once per run; a step without a free model waits.
    const freeOnly = money.freeOnly;
    if (freeOnly && !run.freeOnly) {
      run.freeOnly = true;
      await emit(this.env, { ...base, type: "budget_free", data: freeOnly });
    }

    if (project && project.status !== "active") {
      const reply = `Das Projekt „${project.name}“ wurde aus der Projektliste entfernt. Ich arbeite dort nicht weiter; wähle ein anderes Projekt oder registriere das Repository neu.`;
      await emit(this.env, { ...base, type: "message", data: { text: reply } });
      return { kind: "failed", reply };
    }

    // Company scope (no project): no repository; reading needs repo=owner/name, writing needs a project.
    const repo = project?.repo ?? (projectId ? this.env.DEFAULT_REPO : "");
    // The project's autonomy level, read once per stage: a change by Ugur applies from the next stage on.
    const projectPolicy = await loadProjectPolicy(this.env.DB, tenantId, projectId);
    // The owner may have limited this agent below the level of the project (ADR 0054).
    // A ticket the owner ordered through the Assistent works at "max" (ADR 0073); a limit of this agent still narrows it.
    const autonomy = await agentLevel(this.env.DB, tenantId, projectId, agentId, await ticketLevel(this.env.DB, tenantId, run.taskId, projectPolicy.level));
    const writeMode: "dev-first" | "pr-only" = project?.write_mode === "dev-first" ? "dev-first" : "pr-only";
    // The owner's mandate (ADR 0073): in a conversation with the Assistent his order is the approval.
    const ownerMandate = await loadMandate(this.env.DB, tenantId);
    const granted = mandateFor(ownerMandate, { agentId, conversation: !run.taskId && (await this.state.get<boolean>(ASKED)) === true });
    // Two things end it within a run (ADR 0073, section 9): foreign content, and more actions than one message asks for.
    let rests: keyof typeof MANDATE_RESTS | null = granted && (await this.state.get<boolean>(FOREIGN)) === true ? "foreign" : null;
    let acted = 0;
    let ownRepos: Set<string> | null = null;
    if (granted) {
      const [done, projects] = await Promise.all([
        this.env.DB.prepare("SELECT COUNT(*) AS n FROM policy_decisions WHERE tenant_id = ? AND run_id = ? AND decision = 'allow' AND reason LIKE '%Vollmacht%'").bind(tenantId, run.runId).first<{ n: number }>(),
        this.env.DB.prepare("SELECT repo FROM projects WHERE tenant_id = ? AND status = 'active'").bind(tenantId).all<{ repo: string | null }>(),
      ]);
      acted = Number(done?.n ?? 0);
      ownRepos = new Set(projects.results.map((row) => (row.repo ?? "").toLowerCase()).filter(Boolean));
      if (!rests && acted >= MANDATE_ACTS_PER_RUN) rests = "many";
    }
    const mandate = granted;
    const held = () => (rests ? undefined : granted);
    const orders = granted && ownerMandate.verify ? ((await this.state.get<OwnerOrder[]>(ORDERS)) ?? []) : [];
    const checked = new Map<string, string | null>();
    // Whether the call in flight may mark a ticket as the owner's order: his words must cover the work given on.
    let orderCovered = true;
    const budget = new SubrequestBudget();
    const router = await ModelRouter.load(this.env, tenantId);
    const taskIntelligence = run.taskId
      ? await this.env.DB.prepare(
          "SELECT effective_alias, model_tier, reasoning, execution_mode, review_level, escalated, order_id FROM tasks WHERE tenant_id = ? AND id = ?",
        ).bind(tenantId, run.taskId).first<{ effective_alias: string; model_tier: string; reasoning: string; execution_mode: string; review_level: string; escalated: number; order_id: number | null }>()
      : null;
    // The order this run follows from: its ticket's, or the owner's last message in this conversation (E12).
    const orderId = run.taskId ? (taskIntelligence?.order_id ?? null) : ((await this.state.get<number>(ORDER_ID)) ?? null);
    // The planner keeps its own model (ADR 0058, B3): the initiative's classification is about the wish, not the plan.
    const effectiveAlias = definition.modelAlias === "planner-strong" ? definition.modelAlias : taskIntelligence?.effective_alias || definition.modelAlias;
    const effectiveEffort = settings.effort
      ?? (taskIntelligence?.reasoning === "high" ? "high" : taskIntelligence?.reasoning === "low" ? "low" : null);
    const pinned = parsePinned(thread?.model);
    // Private content stays on models that do not evaluate it: always in a private project, in a chat pinned to
    // such a model (a failing model then never falls back to an evaluating provider), and in a thread that has
    // already received private content (marked by a tool, remembered for the whole thread).
    // The project's data policy decides (ADR 0033): private repositories are strict unless the owner opened them.
    let tainted = await this.privateRestricted(tenantId);
    const strictProject = project ? effectivePolicy(project) === "strict" : false;
    const privateContent = () => tainted || strictProject || Boolean(pinned && router.keepsContentPrivate(pinned));
    // The choice under this run's answer (flow-plan K4): what the agent offered, else what the situation said.
    let offered: NextOption[] = [];
    let question: string | undefined;
    let situationSteps: NextStep[] = [];
    const conversation = !run.taskId;
    const context: ToolContext = {
      ...(conversation
        ? {
            offerChoices: (options: NextOption[], asked?: string) => {
              offered = options;
              question = asked;
            },
            noteSituation: (steps: NextStep[]) => {
              situationSteps = steps;
            },
          }
        : {}),
      env: this.env,
      tenantId,
      agentId,
      // Read at each call: a mandate that rests marks no ticket.
      get ownerOrder() {
        return Boolean(held() && ownerMandate.inherit && orderCovered) || undefined;
      },
      taskId: run.taskId,
      orderId,
      threadId,
      projectId,
      repo,
      budget,
      // Text of a third party reached the run (tools/foreign.ts): the mandate rests until the owner writes again.
      markForeign: async () => {
        if (!granted || rests) return;
        rests = "foreign";
        await this.state.put(FOREIGN, true);
      },
      markPrivate: async (repos) => {
        const seen = await this.state.get<PrivateMark>(PRIVATE_THREAD);
        const known = Array.isArray(seen) ? seen : [];
        const next = [...new Set([...known, ...repos.map((repo) => repo.toLowerCase())])];
        // A legacy mark (true) came without names and stays strict.
        await this.state.put(PRIVATE_THREAD, seen === true ? true : next);
        if (!tainted) tainted = seen === true || (await anyStrict(this.env, tenantId, next));
      },
    };
    // Tools of the servers the owner connected for this role (mcp/servers.ts); none where the data policy forbids them.
    const serverTools = await serverToolsFor(this.env, tenantId, agentId, privateContent);
    // Every stage may run in a fresh object instance: the summary comes from storage, not from memory.
    await this.memory.load(tenantId, agentId, projectId);
    if (run.stages === 0 && run.historyFrom !== undefined) {
      await this.memory.summarize({ tenantId, agentId, projectId, threadId, taskId: run.taskId, runId: run.runId, runFrom: run.historyFrom, router, budget, strict: privateContent(), freeOnly: Boolean(freeOnly) });
    }
    // A conversation bound to an initiative that is no step of its planning: Ugur talks with the planner about the plan.
    const planTalk = run.taskId ? await planConversation(this.env, tenantId, run.taskId, threadId, PLAN_REVISE) : null;
    const deltas = new DeltaBuffer(this.env, tenantId, agentId, threadId, thread?.seat_id ?? null);
    // The step the loop is in and the arguments of the tool call in flight, for the usage ledger.
    let step = run.steps;
    const currentStep = () => step + 1;
    const toolArgs = new Map<string, string>();
    const seat = run.taskId ? null : await this.seat(tenantId, thread?.seat_id);
    // The conversation belongs to a machine that cannot answer now: the cloud's answer opens with the reason, in the
    // stored message and in the event, so the owner reads it live and after a reload.
    const notice = seat && run.cloudReason ? cloudNotice(run.cloudReason) : null;
    const noticed = (text: string) => (notice && !text.startsWith(notice) ? `${notice}\n\n${text}` : text);

    // One routed model call with its line in the usage ledger. The role's alias may use the thread's pinned model and
    // the employee's own; the talk model (K2) uses neither, it only answers while nobody chose a model.
    let raisedTier: string | null = null;
    const callModel = async (alias: string, request: Parameters<ModelRouter["chat"]>[1], onDelta: (text: string) => void) => {
      const own = alias === effectiveAlias;
      const started = Date.now();
      let firstToken: number | null = null;
      const strict = privateContent();
      const call = {
        tenantId,
        runId: run.runId,
        agentId,
        projectId,
        threadId,
        taskId: run.taskId,
        step: currentStep(),
        alias,
        strictPolicy: strict,
        plannedTier: taskIntelligence?.model_tier ?? null,
        effectiveAlias,
        escalated: taskIntelligence?.escalated === 1,
      };
      let result: RoutedResult;
      try {
        result = await router.chat(
          alias,
          { ...request, temperature: 0.3, maxTokens: 8192, effort: own ? (effectiveEffort ?? undefined) : undefined },
          {
            budget,
            preferred: own ? (settings.model ?? undefined) : undefined,
            onDelta: (text) => {
              firstToken ??= Date.now() - started;
              onDelta(text);
            },
            // A model that failed after it began writing: what it wrote leaves the browsers' view of the step.
            onRestart: () => deltas.restart(),
            pinned: own && pinned && router.offers(pinned) ? pinned : undefined,
            privateContent: strict,
            // The ticket's class steers how much quality the automatic modes ask for (ADR 0066).
            // A model that twice could not form a call leaves the rest of the run to the best class (E9).
            // A ticket that needed rework runs a class higher in the cloud too, as on a machine (nodes/port.ts, E11).
            tier: own ? (raisedTier ?? (taskIntelligence?.escalated === 1 ? tierAbove(taskIntelligence.model_tier) : taskIntelligence?.model_tier) ?? null) : null,
            // Work on a task (a workflow step, a ticket) needs a model that can work with tools; a weak one loops.
            floor: own && Boolean(run.taskId),
            freeOnly: Boolean(freeOnly),
            // Each model that did not answer is a line of the live view and a sign of life of this stage.
            onAttempt: async (attempt: FailedAttempt) => {
              await this.touch(run);
              await emit(this.env, { ...base, type: "model_attempt", data: { step: currentStep(), model: `${attempt.provider}/${attempt.model}`, kind: attempt.kind, text: attemptLine(attempt.kind) } });
            },
          },
        );
      } catch (error) {
        if (!(error instanceof BudgetExhausted)) {
          await recordModelCall(this.env, { ...call, provider: "router", model: alias, status: "error", latencyMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
        }
        throw error;
      }
      await recordModelCall(this.env, {
        ...call,
        provider: result.target.provider,
        model: result.target.model,
        status: "ok",
        tokensIn: result.usage.inputTokens,
        tokensOut: result.usage.outputTokens,
        cacheReadTokens: result.usage.cacheReadTokens,
        cacheWriteTokens: result.usage.cacheWriteTokens,
        price: result.price,
        priceSource: result.priceSource,
        costUsd: result.costUsd,
        uncachedUsd: result.uncachedUsd,
        latencyMs: Date.now() - started,
        firstTokenMs: firstToken,
        keySource: result.keySource,
        attempts: result.attempts,
      });
      await deltas.flush();
      return {
        message: result.message,
        usage: result.usage,
        costUsd: result.costUsd,
        model: `${result.target.provider}/${result.target.model}`,
        attempts: result.attempts,
      };
    };
    /**
     * The check of an action under the mandate against the owner's own words (hardening plan H2, policy/intent.ts):
     * null when they cover it, else the sentence that says why a card comes instead. The model sees his messages and
     * the call, nothing of the run. Any failure asks him: a check that did not answer covers nothing.
     */
    const uncovered = async (tool: string, detail: string, args: Record<string, unknown>): Promise<string | null> => {
      if (!orders.length) return INTENT_ASKS.silent;
      const key = `${tool}\u0000${JSON.stringify(args)}`;
      const known = checked.get(key);
      if (known !== undefined) return known;
      const started = Date.now();
      const strict = privateContent();
      const call = { tenantId, runId: run.runId, agentId, projectId, threadId, step: currentStep(), alias: "intent-check", strictPolicy: strict };
      let asks: string | null;
      try {
        const result = await router.chat("worker-cheap", { messages: intentPrompt(orders, { tool, detail, args }), temperature: 0, maxTokens: 200 }, { budget, privateContent: strict, freeOnly: Boolean(freeOnly) });
        const verdict = parseIntent(result.message.content);
        asks = !verdict ? INTENT_ASKS.unknown : verdict.covered ? null : INTENT_ASKS.uncovered(verdict.reason);
        await recordModelCall(this.env, {
          ...call, provider: result.target.provider, model: result.target.model, status: "ok",
          tokensIn: result.usage.inputTokens, tokensOut: result.usage.outputTokens, cacheReadTokens: result.usage.cacheReadTokens,
          price: result.price, priceSource: result.priceSource, costUsd: result.costUsd, uncachedUsd: result.uncachedUsd,
          latencyMs: Date.now() - started, keySource: result.keySource, attempts: result.attempts,
        });
      } catch (error) {
        asks = INTENT_ASKS.unknown;
        await recordModelCall(this.env, { ...call, provider: "router", model: "worker-cheap", status: "error", latencyMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) }).catch(() => undefined);
      }
      checked.set(key, asks);
      return asks;
    };
    // A conversation's first step talks on the cheap model when nobody pinned one and the alias has a usable target.
    // The owner talks by voice (ADR 0060): the answer is written to be heard, and its first words leave at once.
    const spoken = !run.taskId && !planTalk && (await this.state.get<VoiceState>(VOICE))?.spoken === true;
    const talkFirst = !run.taskId && !planTalk && run.steps === 0 && !(pinned && router.offers(pinned)) && router.chain(TALK_ALIAS).some((target) => target.available);
    let talked = false;

    // A conversation knows the skills of its role by one line each (ADR 0068, E4); skill_read brings the text. A step
    // of a flow carries its skills in its own prompt (workflow/steps.ts).
    const skillLines = run.taskId
      ? ""
      : await conversationSkills(this.env, tenantId, { agentId, projectId }).catch((error: unknown) => {
          console.error(`skills: Zeilen für ${agentId} nicht lesbar`, error);
          return "";
        });

    // A report step changes nothing (efficiency plan E18): not by its instruction, but because it has no tool for it.
    // A report or a review hands its result in with a tool (audit 16.12.2026, C1); what it hands in is the step's output.
    const submitTool = run.taskId ? await submitToolOf(this.env, tenantId, threadId, agentId) : null;
    const reading = submitTool === REPORT_SUBMIT;
    if (submitTool) {
      context.submitResult = async (text) => {
        await this.state.put<Submitted>(SUBMITTED, { runId: run.runId ?? null, text });
      };
    }

    const outcome = await runAgentLoop({
      system: {
        role: "system",
        content: definition.systemPrompt({
          repo,
          projectName: project?.name ?? projectId,
          memories: definition.useProjectMemory === false ? [] : await projectMemories(this.env.DB, tenantId, projectId),
        }) + (skillLines ? `\n\n${skillLines}` : "") + (run.taskId ? (planTalk ?? "") : conversationRule(seat ? { ...seat, cloudReason: run.cloudReason } : null) + (mandate ? mandateRule(ownerMandate.inherit) : "") + (spoken ? voiceRule() : "")),
      },
      history: {
        recent: () => this.memory.context(run.historyFrom),
        append: (message) => this.append(notice && message.role === "assistant" && !message.toolCalls?.length && typeof message.content === "string" ? { ...message, content: noticed(message.content) } : message),
      },
      model: async (request, onDelta) => {
        // Talking is cheap, working is strong (flow-plan.md, K2): the first step of a conversation goes to the talk
        // model. Its answer counts only when it is plain text; when it wants a tool, the role's model takes the step
        // from the start, so no tool call is ever made by the small model. Its text streams while it is written, in
        // a spoken conversation and in a written one alike: whoever watches sees the answer grow, not appear at once.
        // Where the small model then wanted a tool, a spoken announcement ("ich schau kurz nach") was heard and stays:
        // the role's model does the step without saying its own, and its answer, if that is one, comes when stored.
        // A written one is withdrawn (a reset delta), and the role's model streams the step it writes instead.
        if (talkFirst && !talked) {
          talked = true;
          let held = "";
          const cheap = await callModel(TALK_ALIAS, request, (text) => {
            held += text;
            onDelta(text);
          }).catch((error: unknown) => {
            if (error instanceof BudgetExhausted) throw error;
            return null;
          });
          if (cheap && (cheap.message.toolCalls ?? []).every((call) => call.name === CHOICES_TOOL)) return cheap;
          if (spoken && cheap && held.trim()) {
            const strong = await callModel(effectiveAlias, request, () => undefined);
            // One text per step: beside the strong model's tool calls stands what was said, not a second wording of
            // it that nobody heard ("Ich schau kurz über alle Projekte." said, "... in die Projektlage." stored).
            return strong.message.toolCalls?.length ? { ...strong, message: { ...strong.message, content: held.trim() } } : strong;
          }
          // Written, or the small model failed: what it wrote of the step is void, the role's model writes it anew.
          if (held) deltas.restart();
        }
        return callModel(effectiveAlias, request, onDelta);
      },
      // In a conversation every agent can say what is going on; a run on a ticket does not need to know. In the
      // conversation about a plan the planner reads and sends the plan back; it does not write the draft itself. The
      // developer of a machine can also file what the owner wants built: the ticket then belongs to that machine (tools/work.ts).
      tools: [
        ...toolsByName(planTalk ? planConversationTools(definition.tools) : run.taskId ? [...(reading ? definition.tools.filter(onlyReads) : definition.tools), ...(submitTool ? [submitTool] : [])] : [...new Set([...definition.tools, TEAM_STATUS, SITUATION, ...(planTalk ? [] : [CHOICES_TOOL, DELEGATE, WORK_AMEND]), ...(seat ? ["task_create"] : []), ...(mandate && !planTalk ? ASSISTANT_TOOLS : [])])]),
        // The conversation about a plan only reads and sends the plan back; it gets no tools from outside, as a report.
        ...(planTalk || reading ? [] : serverTools),
      ],
      context,
      budget,
      policy: async (tool, args) => {
        const facts = {
          tool: tool.spec.name,
          args,
          writes: Boolean(tool.requiresApproval),
          needsProject: Boolean(tool.requiresProject),
          repo,
          level: autonomy.level,
          projectLevel: autonomy.projectLevel,
          writeMode,
        };
        let verdict = decide({ ...facts, mandate: held() });
        // What only the mandate lets run is checked against his words first; uncovered, the level decides and says why.
        if (granted && !rests && ownerMandate.verify && verdict.decision === "allow" && verdict.reason.includes("Vollmacht")) {
          const asks = await uncovered(tool.spec.name, verdict.detail ?? tool.spec.name, args);
          if (asks) {
            verdict = decide(facts);
            verdict.reason = `${verdict.reason} ${asks}`;
          }
        }
        // Work given on inherits his order only when his words ask for it; given on it is either way.
        orderCovered = true;
        if (tool.spec.name === DELEGATE && ORDER_ROLES.has(String(args.role)) && verdict.decision === "allow" && held() && ownerMandate.inherit && ownerMandate.verify) {
          orderCovered = !(await uncovered(tool.spec.name, verdict.detail ?? tool.spec.name, args));
        }
        if (granted) {
          // What the mandate would have covered says why it asks now.
          if (rests && verdict.decision === "approve" && granted.includes(verdict.class)) verdict.reason = `${verdict.reason} ${MANDATE_RESTS[rests]}`;
          if (!rests && verdict.decision === "allow" && verdict.reason.includes("Vollmacht") && (acted += 1) >= MANDATE_ACTS_PER_RUN) rests = "many";
          if (!rests && verdict.decision !== "deny" && readsForeign(tool.spec.name, args, { tools: OWN_TOOLS, repos: ownRepos ?? new Set() })) {
            rests = "foreign";
            await this.state.put(FOREIGN, true);
          }
        }
        await recordDecision(this.env.DB, { tenantId, runId: run.runId, threadId, agentId, projectId, tool: tool.spec.name, decision: verdict });
        return verdict;
      },
      requestApproval: async (tool, args, decision) => {
        const described = describeApproval(tool, args, { writeMode, defaultBranch: project?.default_branch ?? undefined });
        // The card names the rule that asked: Ugur sees why this needs him and what a higher level would change.
        // A tool without a wording of its own gets the catalog's: what is done to what, in the owner's words, never the
        // agent's (hardening plan, H3).
        const worded = described.generic && decision.detail && decision.detail !== tool
          ? { summary: decision.detail, risk: (decision.class === "release" ? "release" : CLASSES[decision.class]?.hard ? "security" : null) as ApprovalRisk, warnings: [`Klasse: ${CLASSES[decision.class]?.label ?? decision.class}`] }
          : described;
        const description = { ...worded, warnings: [...worded.warnings, `Regel: ${decision.reason}`] };
        // A later run of the conversation that asks the same again gets the open card, not a second one for Ugur.
        const open = await openApprovalFor(this.env, tenantId, threadId, tool, args);
        if (open) return { approvalId: open, description };
        const approvalId = crypto.randomUUID();
        await this.env.DB.prepare(
          `INSERT INTO approvals (id, tenant_id, agent_id, thread_id, task_id, action, details, summary, risk, warnings, expires_at, args_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch() + ?, ?)`,
        )
          .bind(
            approvalId,
            tenantId,
            agentId,
            threadId,
            run.taskId ?? null,
            tool,
            JSON.stringify({ args, projectId, repo, policy: { class: decision.class, level: decision.level, version: decision.policyVersion } }),
            description.summary,
            description.risk,
            JSON.stringify(description.warnings),
            APPROVAL_TTL_SECONDS,
            await approvalHash(tool, { args, projectId, repo }),
          )
          .run();
        return { approvalId, description };
      },
      emit: async (event: LoopEvent) => {
        await this.touch(run).catch(() => undefined);
        const data = (event.data ?? {}) as Record<string, unknown>;
        if (event.type === "thinking" && typeof data.step === "number") {
          step = data.step - 1;
          // Kept with the heartbeat: a stage taken up after a restart counts on from here, not from its beginning.
          run.steps = Math.max(run.steps, step);
        }
        const next = event.type === "message" && conversation ? (offered.length ? offered : optionsFromSituation(situationSteps)) : [];
        await emit(this.env, {
          ...base,
          ...(event.type === "message" && typeof data.text === "string" ? { ...event, data: { ...data, text: noticed(data.text), ...(next.length ? { next, ...(offered.length && question ? { nextQuestion: question } : {}) } : {}) } } : event),
          runId: run.runId,
        });
        if (event.type === "tool_call") {
          toolArgs.set(String(data.tool), typeof data.args === "string" ? data.args : JSON.stringify(data.args ?? ""));
        } else if (event.type === "tool_result" || event.type === "approval_requested") {
          await recordToolCall(this.env, {
            tenantId,
            runId: run.runId,
            agentId,
            projectId,
            step: typeof data.step === "number" ? data.step : currentStep(),
            tool: String(data.tool ?? "unbekannt"),
            argsPreview: toolArgs.get(String(data.tool)),
            ok: event.type === "approval_requested" ? true : data.ok === true,
            approvalId: typeof data.approvalId === "string" ? data.approvalId : null,
            durationMs: typeof data.durationMs === "number" ? data.durationMs : null,
            resultPreview: typeof data.preview === "string" ? data.preview : typeof data.summary === "string" ? data.summary : null,
          });
        }
      },
      delta: (step, text) => deltas.push(step, text),
      interjection: run.taskId ? undefined : () => this.interjection(),
      struggling: () => { raisedTier = "T4"; },
      overLimit: async () => {
        if (!run.runId) return null;
        const spent = await this.env.DB.prepare("SELECT tokens_in, cost_usd FROM runs WHERE tenant_id = ? AND id = ?").bind(tenantId, run.runId).first<{ tokens_in: number; cost_usd: number }>();
        // No budget event: the office shows that as a failed run, and this one still delivers its last round.
        return spent ? runLimitReason({ tokensIn: spent.tokens_in, costUsd: spent.cost_usd }) : null;
      },
      stepsDone: run.steps,
      maxSteps: stepsOf(settings),
      finalTools: conversation ? [CHOICES_TOOL] : [],
    });
    await deltas.flush();
    run.steps = outcome.steps;
    if (outcome.kind === "paused") return { kind: "paused" };
    // What the step handed in is its result, also when the run ended after it (one sentence too many, the step limit).
    const handed = submitTool ? await this.handedIn(run.runId) : null;
    if (handed) return { kind: "done", reply: handed };
    return outcome.kind === "done" ? { kind: "done", reply: outcome.reply } : { kind: "failed", reply: outcome.reply, ...(outcome.kind === "step_limit" ? { stepLimit: true } : {}) };
  }

  /** The result this run handed in with a tool, once; an older run's is dropped. */
  private async handedIn(runId: string | undefined): Promise<string | null> {
    const stored = await this.state.get<Submitted>(SUBMITTED);
    if (!stored) return null;
    await this.state.delete(SUBMITTED);
    return stored.runId === (runId ?? null) ? stored.text : null;
  }

  /** The machine whose developer this conversation is with; null for the cloud. */
  private async seat(tenantId: string, seatId: string | null | undefined): Promise<{ name: string; online: boolean } | null> {
    if (!seatId) return null;
    const node = await this.env.DB.prepare("SELECT name, status FROM execution_nodes WHERE tenant_id = ? AND id = ?").bind(tenantId, seatId.replace(/^node:/, "")).first<{ name: string; status: string }>();
    return node ? { name: node.name, online: node.status === "online" } : null;
  }

  /** Gives a run its row in the usage ledger. */
  private async openRun(run: RunState): Promise<RunState> {
    const runId = run.runId ?? crypto.randomUUID();
    const kind = !run.taskId ? "chat" : run.agentId === "reviewer" ? "review" : "task";
    const tenantId = run.tenantId ?? OWNER_TENANT;
    const orderId = run.runId
      ? null
      : run.taskId
        ? ((await this.env.DB.prepare("SELECT order_id FROM tasks WHERE tenant_id = ? AND id = ?").bind(tenantId, run.taskId).first<{ order_id: number | null }>().catch(() => null))?.order_id ?? null)
        : ((await this.state.get<number>(ORDER_ID)) ?? null);
    await startRun(this.env, { id: runId, tenantId, agentId: run.agentId, projectId: run.projectId, threadId: run.threadId, taskId: run.taskId, kind, startedAt: run.startedAt, orderId });
    return { ...run, runId };
  }

  private append(message: ChatMessage): Promise<void> {
    return this.state.messages.append(message);
  }

}

/** The keyed values a thread keeps besides its messages; moved along when a thread changes host (R6a). */
export const THREAD_VALUES = [RUN, INBOX, SUMMARY, PRIVATE_THREAD, NOTICES, VOICE, ASKED, FOREIGN, ORDERS, ORDER_ID] as const;

/** The window the portal shows: the last messages, never opening with tool results whose call fell outside it. */
function visibleWindow(messages: ChatMessage[]): ChatMessage[] {
  const window = [...messages];
  while (window.length && window[0]?.role === "tool") window.shift();
  return window;
}

/**
 * History and status of a thread read straight from its store, without its host (ADR 0045, R6a): on Cloudflare this
 * answers a conversation from D1 instead of calling its Durable Object. Read-only: a stale run counts as stopped
 * here; the host itself cleans it up on its next call.
 */
export async function readThreadView(store: ThreadStorePort, env: Env, tenantId: string): Promise<{ messages: ChatMessage[]; status: AgentStatus }> {
  const [stored, run, seen] = await Promise.all([store.messages.recent(200), store.get<RunState>(RUN), store.get<PrivateMark>(PRIVATE_THREAD)]);
  const restricted = seen === true || (Array.isArray(seen) ? await anyStrict(env, tenantId, seen) : false);
  const running = Boolean(run && Date.now() - run.touchedAt <= STALE_RUN_MS);
  const status: AgentStatus = running && run ? { running: true, step: run.steps, startedAt: run.startedAt, private: restricted } : { running: false, step: 0, private: restricted };
  return { messages: visibleWindow(stored.map(({ id: _id, ...message }) => message)), status };
}

function parsePinned(value: string | null | undefined): PinnedModel | undefined {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(value) as Partial<PinnedModel>;
    return typeof parsed.provider === "string" && typeof parsed.model === "string" ? { provider: parsed.provider, model: parsed.model } : undefined;
  } catch {
    return undefined;
  }
}
