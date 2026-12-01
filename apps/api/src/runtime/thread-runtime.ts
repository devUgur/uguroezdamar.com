import { readWorkingMemory } from "../knowledge/store.ts";
import { loadAgentSettings, stepsOf } from "../agents/settings.ts";
import { buildContext, PRIOR_MESSAGES, SUMMARIZE_AFTER, summaryPrompt, type ThreadSummary, unsummarized } from "./context.ts";
import { finishRun, recordModelCall, recordToolCall, setRunSeat, startRun } from "../usage/ledger.ts";
import { budgetBlock } from "../work/limits.ts";
import { spentToday } from "../usage/daily.ts";
import { anyStrict, effectivePolicy } from "../projects/policy.ts";
import { AGENTS } from "../agents/registry.ts";
import { APPROVAL_TTL_SECONDS, describeApproval } from "../approvals.ts";
import type { Env } from "../env.ts";
import type { ThreadHost, ThreadStorePort, SchedulerPort } from "./thread-store.ts";
import { agentLevel, decide, loadProjectPolicy, recordDecision } from "../policy/engine.ts";
import { stepFinished } from "../workflow/engine.ts";
import { liveViewers } from "../live/presence.ts";
import { batchedLive, type LiveBatch } from "./live-batch.ts";
import { loadGithubApp } from "../github/app-store.ts";
import { emit } from "../events.ts";
import type { ChatMessage, ToolCall } from "../models/port.ts";
import { ModelRouter, type PinnedModel, type RoutedResult } from "../models/router.ts";
import { hubObjectName, OWNER_TENANT } from "../tenancy.ts";
import { BudgetExhausted, SubrequestBudget } from "./budget.ts";
import { DELTA_FLUSH_MS, HISTORY_LIMIT, STALE_RUN_MS } from "./limits.ts";
import { runAgentLoop, type LoopEvent } from "./loop.ts";
import type { Accepted, AgentRuntimePort, AgentStatus, ChatInput, MachineAnswer, ResumeInput } from "./port.ts";
import { abandonLocalAsk, startLocalAsk } from "../nodes/ask.ts";
import { nodeSeat } from "../work/seats.ts";
import { projectMemories } from "../tools/workspace.ts";
import type { ToolContext } from "../tools/port.ts";
import { toolsByName } from "../tools/registry.ts";
import { conversationRule, TEAM_STATUS } from "../tools/team.ts";
import { PLAN_REVISE, planConversationTools } from "../tools/work.ts";
import { planConversation } from "../work/plan.ts";

export type { ChatInput, ResumeInput } from "./port.ts";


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
  machine?: { jobId: string; nodeId: string; deadline: number };
  /** Why the cloud answers a conversation that belongs to a machine; the answer opens with it. */
  cloudReason?: string;
}

/** How the cloud's answer in a machine's conversation begins, so the owner knows who answered and why. */
export const cloudNotice = (reason: string) => `Aus der Cloud beantwortet: ${reason}`;

const RUN = "run";
/** Running summary of the thread's earlier messages (runtime/context.ts). */
const SUMMARY = "summary";
const INBOX = "inbox";
/** Private repositories whose content entered this thread (legacy: true); see ToolContext.markPrivate. */
type PrivateMark = boolean | string[];
/** Set once private repository content entered this thread; see ToolContext.markPrivate. */
const PRIVATE_THREAD = "private";
type ReviewVerdict = "pass" | "changes_requested" | "needs_human";

interface ReviewResult {
  verdict: ReviewVerdict;
  summary: string;
  findings: string[];
  evidence: string[];
}

function parseReviewResult(output: string): ReviewResult {
  const fallback: ReviewResult = {
    verdict: "needs_human",
    summary: "Strukturiertes Prüfergebnis fehlt oder ist ungültig; menschliche Prüfung erforderlich.",
    findings: [],
    evidence: [],
  };
  const candidate = output.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1);
  if (!candidate) return fallback;
  try {
    const value: unknown = JSON.parse(candidate);
    if (!value || typeof value !== "object") return fallback;
    const record = value as Record<string, unknown>;
    const verdict = record.verdict;
    if (verdict !== "pass" && verdict !== "changes_requested" && verdict !== "needs_human") return fallback;
    const list = (entry: unknown) => Array.isArray(entry)
      ? entry.filter((item): item is string => typeof item === "string").slice(0, 20).map((item) => item.slice(0, 1_000))
      : [];
    return {
      verdict,
      summary: typeof record.summary === "string" ? record.summary.slice(0, 2_000) : fallback.summary,
      findings: list(record.findings),
      evidence: list(record.evidence),
    };
  } catch {
    return fallback;
  }
}

export function reviewHasPassingEvidence(
  criteria: string | null,
  events: { type: string; data: string | null }[],
  evidence: string[],
): boolean {
  if (!criteria?.trim() || !evidence.length) return false;
  const results = new Map<string, unknown | null>();
  // Real runs of code_verify in this review (node, workstation or CI): commit and state.
  const runs: { state?: string; commit?: string | null }[] = [];
  for (const event of events) {
    if (event.type === "code_verified" && event.data) {
      try {
        runs.push(JSON.parse(event.data) as { state?: string; commit?: string | null });
      } catch {
        // Not evidence.
      }
      continue;
    }
    if (event.type !== "tool_result" || !event.data) continue;
    let tool: string | null = null;
    try {
      const data = JSON.parse(event.data) as Record<string, unknown>;
      tool = typeof data.tool === "string" ? data.tool : null;
      if (tool === "repo_read_pull_request" || tool === "repo_check_status") {
        results.set(tool, data.ok === true && typeof data.preview === "string" ? JSON.parse(data.preview) : null);
      }
    } catch {
      // Truncated or malformed tool output is not evidence for an automatic pass.
      if (tool === "repo_read_pull_request" || tool === "repo_check_status") results.set(tool, null);
    }
  }
  const pull = results.get("repo_read_pull_request") as { truncated?: boolean; head?: { sha?: string }; files?: { patch?: string; patchTruncated?: boolean }[] } | null | undefined;
  const checkResult = results.get("repo_check_status") as { ref?: string; checks?: unknown[] } | null | undefined;
  const checks = checkResult?.checks;
  const head = pull?.head?.sha;
  const diffComplete = Boolean(
    pull && pull.truncated === false && Array.isArray(pull.files) && pull.files.length > 0 &&
    pull.files.every((file) => typeof file.patch === "string" && !file.patchTruncated),
  );
  const green = (list: unknown[]) => list.every((check) => check && typeof check === "object" &&
    (check as Record<string, unknown>).status === "completed" &&
    (check as Record<string, unknown>).conclusion === "success");
  const ciGreen = Boolean(head && checkResult?.ref === head && Array.isArray(checks) && checks.length > 0 && green(checks));
  // A real, green run of exactly the head commit counts like CI (local-developer-plan.md); a red or running CI still blocks.
  const runGreen = Boolean(head && runs.some((run) => run.state === "passed" && run.commit === head));
  const ciNotRed = !Array.isArray(checks) || checks.length === 0 || (checkResult?.ref === head && green(checks));
  return diffComplete && (ciGreen || (runGreen && ciNotRed));
}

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

  constructor(host: ThreadHost, env: Env) {
    this.state = host.store;
    this.scheduler = host.scheduler;
    this.live = batchedLive(env);
    this.env = this.live.env;
  }

  async chat(input: ChatInput): Promise<Accepted> {
    await emit(this.env, {
      tenantId: input.tenantId,
      threadId: input.threadId,
      agentId: input.agentId,
      projectId: input.projectId,
      taskId: input.taskId,
      type: "user_message",
      data: { text: input.text },
    });
    return this.enqueue(input.tenantId, input.threadId, input.agentId, input.projectId, input.text, input.taskId);
  }

  /** Called after Ugur decided on an approval: the agent learns the outcome and carries on. */
  async resume(input: ResumeInput): Promise<Accepted> {
    const note = `[System] Freigabe ${input.approvalId} für ${input.tool} wurde ${
      input.approved ? "erteilt und ausgeführt" : "abgelehnt"
    }. Ergebnis: ${input.outcome}`;
    return this.enqueue(input.tenantId, input.threadId, input.agentId, input.projectId, note, input.taskId);
  }

  async stop(): Promise<void> {
    const run = await this.state.get<RunState>(RUN);
    await this.state.delete([RUN, INBOX]);
    await this.scheduler.cancel();
    if (run) {
      if (run.runId) await finishRun(this.env, run.tenantId ?? OWNER_TENANT, run.runId, "stopped", { steps: run.steps, stages: run.stages, outcome: "gestoppt" });
      await emit(this.env, { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId, taskId: run.taskId, type: "stopped", data: { steps: run.steps } });
      if (run.taskId) await this.finishTaskRun(run, "cancelled", "Agentenlauf gestoppt. Die Aufgabe kann nach Prüfung erneut gestartet werden.");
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
    return this.recent(200);
  }

  async reset(): Promise<void> {
    await this.stop();
    await this.state.messages.clear();
    await this.state.delete([PRIVATE_THREAD, SUMMARY]);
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

  private async activeRun(): Promise<RunState | undefined> {
    const run = await this.state.get<RunState>(RUN);
    if (run && Date.now() - run.touchedAt > STALE_RUN_MS) {
      await this.state.delete(RUN);
      if (run.runId) await finishRun(this.env, run.tenantId ?? OWNER_TENANT, run.runId, "failed", { steps: run.steps, stages: run.stages, outcome: "abgelaufen" });
      if (run.taskId) await this.finishTaskRun(run, "failed", "Agentenlauf ist abgelaufen. Bitte Aufgabe prüfen und erneut starten.");
      return undefined;
    }
    return run;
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
      const base = { tenantId: run.tenantId, threadId: run.threadId, agentId: run.agentId, projectId: run.projectId };
      await this.append({ role: "assistant", content: input.text });
      await emit(this.env, { ...base, type: "message", data: { text: input.text } });
      if (run.runId) await finishRun(this.env, run.tenantId, run.runId, "done", { steps: 1, stages: 1, outcome: input.text });
      await this.state.delete(RUN);
      await this.scheduler.cancel();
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
    if (run.taskId || run.agentId !== "developer" || run.historyFrom === undefined) return false;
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
    if (run.runId) await setRunSeat(this.env, run.tenantId, run.runId, nodeSeat(asked.nodeId));
    await this.state.put<RunState>(RUN, { ...run, touchedAt: Date.now() });
    // A fallback only: the machine reports its answer, its loss and its own timeout by itself.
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

      const outcome = await this.stage(run);
      if (outcome.kind === "paused") {
        await this.state.put<RunState>(RUN, { ...run, stages: run.stages + 1, touchedAt: Date.now() });
        await emit(this.env, { ...base, type: "stage_paused", data: { steps: run.steps, stage: run.stages + 1 } });
        await this.scheduler.wakeAt(Date.now() + 200);
        return;
      }
      if (run.runId) await finishRun(this.env, run.tenantId, run.runId, outcome.kind === "done" ? "done" : "failed", { steps: run.steps, stages: run.stages + 1, outcome: outcome.reply });
      const hasQueuedMessage = ((await this.state.get<string[]>(INBOX)) ?? []).length > 0;
      if (run.taskId && !hasQueuedMessage) await this.finishTaskRun(run, outcome.kind === "done" ? "done" : "failed", outcome.reply);
      await this.state.delete(RUN);
      await this.startQueued(base);
    } catch (error) {
      // No rethrow: a retried alarm would repeat side effects. Report and end the run.
      await this.state.delete(RUN);
      const message = error instanceof Error ? error.message : String(error);
      if (run.runId) await finishRun(this.env, run.tenantId, run.runId, "failed", { steps: run.steps, stages: run.stages + 1, outcome: message });
      if (run.taskId) await this.finishTaskRun(run, "failed", message).catch(() => undefined);
      await emit(this.env, { ...base, type: "error", data: { message } }).catch(() => undefined);
    }
  }

  /** One stage of the loop; updates run.steps in place. */
  private async stage(run: RunState): Promise<{ kind: "paused" } | { kind: "done" | "failed"; reply: string }> {
    const { tenantId, threadId, agentId, projectId } = run;
    const base = { tenantId, threadId, agentId, projectId, taskId: run.taskId };
    const definition = AGENTS[agentId];
    if (!definition) throw new Error(`Unbekannter Agent "${agentId}"`);

    const [project, budgetRow, spentNow, thread] = await Promise.all([
      this.env.DB.prepare("SELECT id, name, repo, status, visibility, model_policy, write_mode, default_branch FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<ProjectRow>(),
      this.env.DB.prepare("/* tenant:platform */ SELECT daily_budget_usd FROM agents WHERE id = ?").bind(agentId).first<{ daily_budget_usd: number }>(),
      spentToday(this.env, tenantId),
      this.env.DB.prepare("SELECT model, seat_id FROM threads WHERE tenant_id = ? AND id = ?").bind(tenantId, threadId).first<{ model: string | null; seat_id: string | null }>(),
    ]);
    const settings = await loadAgentSettings(this.env, tenantId, agentId);
    const dailyBudget = settings.dailyBudgetUsd ?? budgetRow?.daily_budget_usd ?? 0.5;
    const spent = spentNow.byAgent[agentId] ?? 0;
    if (spent >= dailyBudget) {
      const reply = `Mein Tagesbudget von ${dailyBudget.toFixed(2)} $ ist aufgebraucht (${spent.toFixed(2)} $). Ich mache morgen weiter oder du erhöhst das Budget.`;
      await emit(this.env, { ...base, type: "budget_blocked", data: { budget: dailyBudget, spent } });
      await emit(this.env, { ...base, type: "message", data: { text: reply } });
      return { kind: "failed", reply };
    }
    // The owner's limits for the day, the project and this ticket (work/limits.ts).
    const blocked = await budgetBlock(this.env, tenantId, projectId, run.taskId, spentNow);
    if (blocked) {
      await emit(this.env, { ...base, type: "budget_blocked", data: { scope: blocked.scope, budget: blocked.limitUsd, spent: blocked.spentUsd } });
      await emit(this.env, { ...base, type: "message", data: { text: blocked.message } });
      return { kind: "failed", reply: blocked.message };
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
    const autonomy = await agentLevel(this.env.DB, tenantId, projectId, agentId, projectPolicy.level);
    const writeMode = project?.write_mode === "dev-first" ? "dev-first" : "pr-only";
    const budget = new SubrequestBudget();
    const router = await ModelRouter.load(this.env, tenantId);
    const taskIntelligence = run.taskId
      ? await this.env.DB.prepare(
          "SELECT effective_alias, model_tier, reasoning, execution_mode, review_level, escalated FROM tasks WHERE tenant_id = ? AND id = ?",
        ).bind(tenantId, run.taskId).first<{ effective_alias: string; model_tier: string; reasoning: string; execution_mode: string; review_level: string; escalated: number }>()
      : null;
    const effectiveAlias = taskIntelligence?.effective_alias || definition.modelAlias;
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
    const context: ToolContext = {
      env: this.env,
      tenantId,
      agentId,
      taskId: run.taskId,
      threadId,
      projectId,
      repo,
      budget,
      markPrivate: async (repos) => {
        const seen = await this.state.get<PrivateMark>(PRIVATE_THREAD);
        const known = Array.isArray(seen) ? seen : [];
        const next = [...new Set([...known, ...repos.map((repo) => repo.toLowerCase())])];
        // A legacy mark (true) came without names and stays strict.
        await this.state.put(PRIVATE_THREAD, seen === true ? true : next);
        if (!tainted) tainted = seen === true || (await anyStrict(this.env, tenantId, next));
      },
    };
    // Every stage may run in a fresh object instance: the summary comes from storage, not from memory.
    this.summaryCache = (await this.state.get<ThreadSummary>(SUMMARY)) ?? null;
    this.workingMemory = (await readWorkingMemory(this.env, tenantId, agentId, projectId))?.content ?? null;
    if (run.stages === 0 && run.historyFrom !== undefined) {
      await this.summarize({ tenantId, agentId, projectId, threadId, taskId: run.taskId, runId: run.runId, runFrom: run.historyFrom, router, budget, strict: privateContent() });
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

    const outcome = await runAgentLoop({
      system: {
        role: "system",
        content: definition.systemPrompt({
          repo,
          projectName: project?.name ?? projectId,
          memories: definition.useProjectMemory === false ? [] : await projectMemories(this.env.DB, tenantId, projectId),
        }) + (run.taskId ? (planTalk ?? "") : conversationRule(seat ? { ...seat, cloudReason: run.cloudReason } : null)),
      },
      history: {
        recent: () => this.context(run.historyFrom),
        append: (message) => this.append(notice && message.role === "assistant" && !message.toolCalls?.length && typeof message.content === "string" ? { ...message, content: noticed(message.content) } : message),
      },
      model: async (request, onDelta) => {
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
          alias: effectiveAlias,
          strictPolicy: strict,
          plannedTier: taskIntelligence?.model_tier ?? null,
          effectiveAlias,
          escalated: taskIntelligence?.escalated === 1,
        };
        let result: RoutedResult;
        try {
          result = await router.chat(
            effectiveAlias,
            { ...request, temperature: 0.3, maxTokens: 8192, effort: effectiveEffort ?? undefined },
            {
              budget,
              preferred: settings.model ?? undefined,
              onDelta: (text) => {
                firstToken ??= Date.now() - started;
                onDelta(text);
              },
              pinned: pinned && router.offers(pinned) ? pinned : undefined,
              privateContent: strict,
            },
          );
        } catch (error) {
          if (!(error instanceof BudgetExhausted)) {
            await recordModelCall(this.env, { ...call, provider: "router", model: effectiveAlias, status: "error", latencyMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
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
      },
      // In a conversation every agent can say what is going on; a run on a ticket does not need to know. In the
      // conversation about a plan the planner reads and sends the plan back; it does not write the draft itself. The
      // developer of a machine can also file what the owner wants built: the ticket then belongs to that machine (tools/work.ts).
      tools: toolsByName(planTalk ? planConversationTools(definition.tools) : run.taskId ? definition.tools : [...new Set([...definition.tools, TEAM_STATUS, ...(seat ? ["task_create"] : [])])]),
      context,
      budget,
      policy: async (tool, args) => {
        const verdict = decide({
          tool: tool.spec.name,
          args,
          writes: Boolean(tool.requiresApproval),
          needsProject: Boolean(tool.requiresProject),
          repo,
          level: autonomy.level,
          projectLevel: autonomy.projectLevel,
          writeMode,
        });
        await recordDecision(this.env.DB, { tenantId, runId: run.runId, threadId, agentId, projectId, tool: tool.spec.name, decision: verdict });
        return verdict;
      },
      requestApproval: async (tool, args, decision) => {
        const approvalId = crypto.randomUUID();
        const described = describeApproval(tool, args, { writeMode, defaultBranch: project?.default_branch ?? undefined });
        // The card names the rule that asked: Ugur sees why this needs him and what a higher level would change.
        const description = { ...described, warnings: [...described.warnings, `Regel: ${decision.reason}`] };
        await this.env.DB.prepare(
          `INSERT INTO approvals (id, tenant_id, agent_id, thread_id, task_id, action, details, summary, risk, warnings, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch() + ?)`,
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
          )
          .run();
        return { approvalId, description };
      },
      emit: async (event: LoopEvent) => {
        const data = (event.data ?? {}) as Record<string, unknown>;
        if (event.type === "thinking" && typeof data.step === "number") step = data.step - 1;
        await emit(this.env, { ...base, ...(event.type === "message" && typeof data.text === "string" ? { ...event, data: { ...data, text: noticed(data.text) } } : event) });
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
      stepsDone: run.steps,
      maxSteps: stepsOf(settings),
    });
    await deltas.flush();
    run.steps = outcome.steps;
    if (outcome.kind === "paused") return { kind: "paused" };
    return outcome.kind === "done" ? { kind: "done", reply: outcome.reply } : { kind: "failed", reply: outcome.reply };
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
    await startRun(this.env, { id: runId, tenantId: run.tenantId ?? OWNER_TENANT, agentId: run.agentId, projectId: run.projectId, threadId: run.threadId, taskId: run.taskId, kind, startedAt: run.startedAt });
    return { ...run, runId };
  }

  private async finishTaskRun(run: RunState, outcome: "done" | "failed" | "cancelled", output: string): Promise<void> {
    if (!run.taskId) return;
    const review = await this.env.DB.prepare("/* tenant:parent */ SELECT id FROM task_reviews WHERE thread_id = ? AND status = 'running'")
      .bind(run.threadId).first<{ id: string }>();
    if (review) {
      await this.finishTaskReview(run, review.id, outcome, output);
      // A QA step of the delivery workflow: the engine reads the verdict and moves on.
      await stepFinished(this.env, { tenantId: run.tenantId ?? OWNER_TENANT, threadId: run.threadId, outcome, output });
      return;
    }
    // A step of the delivery workflow: the engine decides the task's status and the next role (ADR 0040, P3).
    if (await stepFinished(this.env, { tenantId: run.tenantId ?? OWNER_TENANT, threadId: run.threadId, outcome, output })) return;
    const status = outcome === "done" ? "review" : "blocked";
    const result = await this.env.DB.prepare(
      "/* tenant:parent */ UPDATE tasks SET status = ?, output = ?, updated_at = unixepoch() WHERE id = ? AND status = 'in_progress'",
    ).bind(status, output.slice(0, 5_000), run.taskId).run();
    if (!result.meta.changes) return;
    await emit(this.env, {
      tenantId: run.tenantId,
      taskId: run.taskId,
      projectId: run.projectId,
      type: "task_updated",
      data: { status, agentId: run.agentId, threadId: run.threadId, source: "agent-runtime" },
    });
  }

  private async finishTaskReview(run: RunState, reviewId: string, outcome: "done" | "failed" | "cancelled", output: string): Promise<void> {
    let result = outcome === "done" ? parseReviewResult(output) : null;
    if (result?.verdict === "pass") {
      const [review, events] = await Promise.all([
        this.env.DB.prepare("/* tenant:parent */ SELECT t.acceptance_criteria FROM task_reviews r JOIN tasks t ON t.id = r.task_id WHERE r.id = ? AND r.thread_id = ?")
          .bind(reviewId, run.threadId).first<{ acceptance_criteria: string | null }>(),
        this.env.DB.prepare("SELECT type, data FROM events WHERE tenant_id = ? AND thread_id = ? AND type IN ('tool_result', 'code_verified') ORDER BY id")
          .bind(run.tenantId, run.threadId).all<{ type: string; data: string | null }>(),
      ]);
      if (!reviewHasPassingEvidence(review?.acceptance_criteria ?? null, events.results, result.evidence)) {
        result = {
          ...result,
          verdict: "needs_human",
          summary: "Ein automatisches Bestehen ist nicht ausreichend belegt: Abnahmekriterien, vollständiger PR-Diff oder erfolgreiche abgeschlossene CI-Checks fehlen.",
        };
      }
    }
    const status = outcome === "done" ? "completed" : outcome;
    const verdict = result?.verdict ?? null;
    const nextTaskStatus = outcome !== "done" ? "blocked" : verdict === "changes_requested" ? "in_progress" : "qa";
    const statements = await this.env.DB.batch([
      this.env.DB.prepare(
        `/* tenant:parent */ UPDATE tasks SET status = ?, escalated = CASE WHEN ? = 'changes_requested' THEN 1 ELSE escalated END,
          escalated_at = CASE WHEN ? = 'changes_requested' THEN unixepoch() ELSE escalated_at END, updated_at = unixepoch()
          WHERE id = ? AND status = 'qa' AND EXISTS (
            SELECT 1 FROM task_reviews WHERE id = ? AND status = 'running'
          )`,
      ).bind(nextTaskStatus, verdict, verdict, run.taskId, reviewId),
      this.env.DB.prepare(
        `/* tenant:parent */ UPDATE task_reviews SET status = ?, verdict = ?, summary = ?, findings = ?, evidence = ?, raw_output = ?, error = ?, completed_at = unixepoch()
          WHERE id = ? AND status = 'running'`,
      ).bind(
        status,
        verdict,
        result?.summary ?? (outcome === "done" ? "Prüfergebnis nicht lesbar; menschliche Prüfung erforderlich." : null),
        JSON.stringify(result?.findings ?? []),
        JSON.stringify(result?.evidence ?? []),
        output.slice(0, 12_000),
        outcome === "done" ? null : output.slice(0, 2_000),
        reviewId,
      ),
    ]);
    if (!statements[1]?.meta.changes) return;
    await emit(this.env, {
      tenantId: run.tenantId,
      agentId: run.agentId,
      threadId: run.threadId,
      taskId: run.taskId,
      projectId: run.projectId,
      type: "task_review_completed",
      data: { reviewId, status, verdict, findings: result?.findings ?? [] },
    });
    await emit(this.env, {
      tenantId: run.tenantId,
      threadId: run.threadId,
      taskId: run.taskId,
      projectId: run.projectId,
      type: "task_updated",
      data: { status: nextTaskStatus, reviewerId: run.agentId, reviewId, verdict, source: "qa-runtime" },
    });
  }

  private append(message: ChatMessage): Promise<void> {
    return this.state.messages.append(message);
  }

  /** The thread as the model sees it in this run (runtime/context.ts); runs from before the builder keep the old window. */
  private async context(runFrom: number | undefined): Promise<ChatMessage[]> {
    if (runFrom === undefined) return this.recent(HISTORY_LIMIT);
    const rows = await this.state.messages.window(runFrom, PRIOR_MESSAGES);
    return buildContext(rows, runFrom, this.summaryCache, this.workingMemory);
  }

  private summaryCache: ThreadSummary | null = null;
  private workingMemory: string | null = null;

  /**
   * Folds earlier messages into the thread summary with the cheap role model, once at the start of a run and only when
   * enough has piled up. A failure keeps the old summary; the run goes on either way.
   */
  private async summarize(input: { tenantId: string; agentId: string; projectId: string; threadId: string; taskId?: string; runId?: string; runFrom: number; router: ModelRouter; budget: SubrequestBudget; strict: boolean }): Promise<void> {
    this.summaryCache = (await this.state.get<ThreadSummary>(SUMMARY)) ?? null;
    const rows = await this.state.messages.between(this.summaryCache?.upTo ?? 0, input.runFrom);
    const pending = unsummarized(rows, input.runFrom, this.summaryCache);
    if (pending.length < SUMMARIZE_AFTER) return;
    const started = Date.now();
    try {
      const result = await input.router.chat("worker-cheap", { messages: summaryPrompt(this.summaryCache, pending), temperature: 0.2, maxTokens: 1_200 }, { budget: input.budget, privateContent: input.strict });
      const text = result.message.content?.trim();
      if (text) {
        this.summaryCache = { text: text.slice(0, 4_000), upTo: pending.at(-1)?.id ?? this.summaryCache?.upTo ?? 0 };
        await this.state.put(SUMMARY, this.summaryCache);
      }
      await recordModelCall(this.env, {
        tenantId: input.tenantId, runId: input.runId, agentId: input.agentId, projectId: input.projectId, threadId: input.threadId, taskId: input.taskId,
        step: 0, alias: "context-summary", provider: result.target.provider, model: result.target.model, status: "ok",
        tokensIn: result.usage.inputTokens, tokensOut: result.usage.outputTokens, cacheReadTokens: result.usage.cacheReadTokens,
        price: result.price, priceSource: result.priceSource, costUsd: result.costUsd, uncachedUsd: result.uncachedUsd,
        latencyMs: Date.now() - started, keySource: result.keySource, strictPolicy: input.strict, attempts: result.attempts,
      });
    } catch (error) {
      console.error("thread summary failed", error instanceof Error ? error.message : error);
      await recordModelCall(this.env, {
        tenantId: input.tenantId, runId: input.runId, agentId: input.agentId, projectId: input.projectId, threadId: input.threadId,
        step: 0, alias: "context-summary", provider: "router", model: "worker-cheap", status: "error", latencyMs: Date.now() - started,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private async recent(limit: number): Promise<ChatMessage[]> {
    const messages: ChatMessage[] = (await this.state.messages.recent(limit)).map(({ id: _id, ...message }) => message);
    // A window must not open with tool results whose call fell outside it.
    while (messages.length && messages[0]?.role === "tool") messages.shift();
    return messages;
  }
}

/** The keyed values a thread keeps besides its messages; moved along when a thread changes host (R6a). */
export const THREAD_VALUES = [RUN, INBOX, SUMMARY, PRIVATE_THREAD] as const;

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

/** Collects streamed answer text and sends it to the live hub every DELTA_FLUSH_MS. */
class DeltaBuffer {
  private text = "";
  private step = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly env: Env,
    private readonly tenantId: string,
    private readonly agentId: string,
    private readonly threadId: string,
    /** The seat whose developer answers; null for the cloud and every other agent. */
    private readonly seatId: string | null,
  ) {}

  /** The tenant's own hub: a thread's text never goes to another tenant's browsers (ADR 0049). */
  private get hub(): string {
    return hubObjectName(this.tenantId);
  }

  /** Whether anyone listens; read once per stage from D1. Nobody connected: the text arrives with the final message. */
  private listening: Promise<boolean> | undefined;

  push(step: number, text: string): void {
    this.listening ??= liveViewers(this.env.DB, this.hub).then((viewers) => viewers.sockets > 0, () => true);
    if (step !== this.step && this.text) void this.flush();
    this.step = step;
    this.text += text;
    this.timer ??= setTimeout(() => void this.flush(), DELTA_FLUSH_MS);
  }

  async flush(): Promise<void> {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.text) {
      const message = JSON.stringify({ type: "delta", agentId: this.agentId, threadId: this.threadId, ...(this.seatId ? { seatId: this.seatId } : {}), step: this.step, text: this.text });
      this.text = "";
      this.sending = this.sending
        .then(async () => ((await this.listening) === false ? 0 : this.env.HUB.get(this.hub).broadcast(message)))
        .catch((error) => console.error("delta broadcast failed", error));
    }
    await this.sending;
  }
}
