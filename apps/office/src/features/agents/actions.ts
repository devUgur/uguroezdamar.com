"use server";

import { revalidatePath } from "next/cache";
import { AgentsApiError, agentsApi, agentsApiOrigin, isAgentsApiId } from "@/src/adapters/agents-api";
import { getCurrentSession } from "@/src/adapters/session";
import { isMode, type Mode } from "@/src/lib/mode";
import { fetchOfficeBoard } from "./queries";
import { addressOf } from "./person";
import type { AgentConfig, AgentEvent, AgentMemory, AgentSettings, AgentSettingsForm, AgentSummary, ChatView, EnvironmentOverview, ModelCatalog, AutonomyLevel, ModelChoice, NewTask, OfficeBoard, OfficePlan, OfficeSnapshot, OrderTrail, SentTo, TaskEnvironments, TaskPatch, Thread, ThreadDetail, TimelineEntry } from "./types";

export interface ActionResult {
  ok: boolean;
  error?: string;
  message?: string;
}

/** Server Actions are public endpoints: each one checks the session itself. */
async function actor(): Promise<string> {
  const session = await getCurrentSession();
  if (!session) throw new Error("Nicht angemeldet.");
  return session.email;
}

/**
 * Owner rights come from the portal at sign-in (ADR 0039) and live in the office session. The owner is "Ugur", as the
 * whole platform calls him; that is the name an acceptance shows instead of his address. Others keep their address.
 */
async function organizationAccess(): Promise<{ actor: string; canManage: boolean; name: string | null }> {
  const session = await getCurrentSession();
  if (!session) throw new Error("Nicht angemeldet.");
  return { actor: session.email, canManage: session.canManage, name: session.canManage ? OWNER_NAME : null };
}

const OWNER_NAME = "Ugur";

function failure(error: unknown): ActionResult {
  return { ok: false, error: error instanceof Error ? error.message : "Unbekannter Fehler" };
}

function isProjectId(value: string): boolean {
  return /^[a-z0-9-]{1,60}$/.test(value);
}

function assertThread(threadId: string): void {
  if (!isAgentsApiId(threadId)) throw new Error("Ungültiger Thread.");
}

/** All open conversations, newest first. */
export async function loadThreads(): Promise<Thread[]> {
  return agentsApi<Thread[]>("/api/threads", await actor());
}

/** A new conversation with the chief, in a project or on the company level. */
export async function startThread(projectId: string | null): Promise<ActionResult & { threadId?: string }> {
  try {
    if (projectId !== null && !isProjectId(projectId)) throw new Error("Ungültiges Projekt.");
    const thread = await agentsApi<Thread>("/api/threads", await actor(), { method: "POST", body: projectId ? { projectId } : {} });
    return { ok: true, threadId: thread.id };
  } catch (error) {
    return failure(error);
  }
}

export async function sendMessage(threadId: string, text: string): Promise<ActionResult> {
  try {
    assertThread(threadId);
    const trimmed = text.trim();
    if (!trimmed) return { ok: false, error: "Leere Nachricht." };
    const result = await agentsApi<{ accepted: boolean; busy?: boolean; message?: string }>(
      `/api/threads/${threadId}/chat`,
      await actor(),
      { method: "POST", body: { text: trimmed.slice(0, 20_000) } },
    );
    return { ok: result.accepted, message: result.message };
  } catch (error) {
    return failure(error);
  }
}

export async function stopThread(threadId: string): Promise<ActionResult> {
  try {
    assertThread(threadId);
    await agentsApi(`/api/threads/${threadId}/stop`, await actor(), { method: "POST" });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function chooseModel(threadId: string, model: ModelChoice | null): Promise<ActionResult> {
  try {
    assertThread(threadId);
    await agentsApi(`/api/threads/${threadId}`, await actor(), { method: "PATCH", body: { model } });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** null moves the chat to the company level (no repository). */
export async function chooseProject(threadId: string, projectId: string | null): Promise<ActionResult> {
  try {
    assertThread(threadId);
    if (projectId !== null && !isProjectId(projectId)) return { ok: false, error: "Ungültiges Projekt." };
    const thread = await agentsApi<{ notice?: string }>(`/api/threads/${threadId}`, await actor(), { method: "PATCH", body: { projectId } });
    return { ok: true, message: thread.notice };
  } catch (error) {
    return failure(error);
  }
}

export async function archiveThread(threadId: string): Promise<ActionResult> {
  try {
    assertThread(threadId);
    await agentsApi(`/api/threads/${threadId}`, await actor(), { method: "DELETE" });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function decideApproval(approvalId: string, decision: "approve" | "reject"): Promise<ActionResult> {
  try {
    if (!isAgentsApiId(approvalId)) throw new Error("Ungültige Freigabe.");
    const result = await agentsApi<{ ok: boolean; outcome: string }>(`/api/approvals/${approvalId}`, await actor(), {
      method: "POST",
      body: { decision },
    });
    return { ok: decision === "reject" || result.ok, message: result.outcome };
  } catch (error) {
    return failure(error);
  }
}

async function chatView(threadId: string, who: string): Promise<ChatView> {
  const [detail, catalog] = await Promise.all([
    agentsApi<ThreadDetail>(`/api/threads/${threadId}`, who),
    agentsApi<ModelCatalog>("/api/models", who),
  ]);
  return { detail, catalog, liveOrigin: agentsApiOrigin() };
}

/** Configuration shown in the office's inspector. Names and states only, never secret values. */
export async function loadAgentConfig(agentId: string): Promise<AgentConfig> {
  const who = await actor();
  if (!/^[a-z0-9-]{1,40}$/.test(agentId)) throw new Error("Unbekannter Agent.");
  return agentsApi<AgentConfig>(`/api/agents/${agentId}/config`, who);
}

/** "cloud" is the developer without a machine: his conversations carry no seat. */
function assertSeat(seatId: string | null): void {
  if (seatId !== null && !/^node:[A-Za-z0-9-]{1,60}$/.test(seatId)) throw new Error("Unbekannter Arbeitsplatz.");
}

/** The newest open conversation with an agent in a scope; a developer at a machine has conversations of his own. */
function conversation(threads: Thread[], agentId: string, projectId: string | null, seatId: string | null): Thread | undefined {
  return threads.find((thread) => thread.agentId === agentId && thread.projectId === projectId && (thread.seatId ?? null) === seatId && !thread.taskId);
}

/**
 * The agent's newest open thread in the office's current scope, or a new one there: where the inspector's conversation begins.
 * The scope comes from the office navigation (company or one project), never from a picker in the chat.
 */
export async function openAgentChat(agentId: string, fresh = false, projectId: string | null = null, seatId: string | null = null): Promise<ChatView> {
  const who = await actor();
  if (!/^[a-z0-9-]{1,40}$/.test(agentId)) throw new Error("Unbekannter Agent.");
  if (projectId !== null && !isProjectId(projectId)) throw new Error("Ungültiges Projekt.");
  assertSeat(seatId);
  const agents = await agentsApi<AgentSummary[]>("/api/agents", who);
  if (!agents.some((entry) => entry.id === agentId)) throw new Error("Unbekannter Agent.");
  const existing = fresh ? undefined : conversation(await agentsApi<Thread[]>("/api/threads", who), agentId, projectId, seatId);
  const threadId = existing?.id ?? (await agentsApi<Thread>("/api/threads", who, { method: "POST", body: { agentId, projectId, seatId } })).id;
  return chatView(threadId, who);
}

/** At most this many agents get one message at once. */
const MOST_RECIPIENTS = 12;
/** Takes what is meant for everybody and decides who works on it. */
const LEAD = "chef";

/** Each one learns, in one line, who else got the message, so the team does not do the same work twice. */
function forGroup(text: string, names: string[], self: string): string {
  const others = names.filter((name) => name !== self);
  return others.length ? `${text}\n\n(Ging auch an: ${others.join(", ")}.)` : text;
}

/** For the whole team: one run of the chef, who answers or hands on, instead of one run per agent. */
function forTeam(text: string, team: string[], inProject: boolean): string {
  const handOn = inProject
    ? "betrifft es laufende Arbeit, ergänze sie mit work_amend; braucht es neue Arbeit des Teams, starte initiative_start"
    : "braucht es das Team, sag Ugur, wen er ansprechen soll";
  return `${text}\n\n(An das ganze Team gerichtet. Du verteilst: beantworte selbst, was du kannst; ${handOn}. Team: ${team.join(", ")}.)`;
}

/**
 * The central input of the office. Each recipient gets the message in its newest conversation in the scope, the same
 * one the inspector follows, so its answer is found there; an agent without one gets a new conversation. A busy agent
 * reads it at its next step.
 *
 * Tokens decide the routing: every recipient is a run of its own with prompt, tools and context. So "everybody" goes
 * to the chef alone, who answers or plans with the team; only agents chosen by name get a copy each.
 */
export async function sendToAgents(target: "all" | string[], projectId: string | null, text: string, spoken?: { cutOff?: string }): Promise<SentTo[]> {
  const who = await actor();
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Leere Nachricht.");
  // Said in a spoken conversation (ADR 0060): the agent answers to be heard, and learns where it was cut off.
  const voice = spoken === undefined ? {} : { spoken: true, ...(typeof spoken?.cutOff === "string" ? { cutOff: spoken.cutOff.slice(0, 300) } : {}) };
  if (projectId !== null && !isProjectId(projectId)) throw new Error("Ungültiges Projekt.");
  if (target !== "all" && !(Array.isArray(target) && target.every((id) => typeof id === "string"))) throw new Error("Ungültige Empfänger.");
  const [agents, threads] = await Promise.all([agentsApi<AgentSummary[]>("/api/agents", who), agentsApi<Thread[]>("/api/threads", who)]);
  const lead = agents.find((agent) => agent.id === LEAD) ?? agents[0];
  const wanted = target === "all" ? (lead ? [lead.id] : []) : [...new Set(target)];
  if (!wanted.length || wanted.length > MOST_RECIPIENTS) throw new Error("Ungültige Empfänger.");
  const recipients = wanted.map((to) => {
    const { agentId, seatId } = addressOf(to);
    assertSeat(seatId);
    const agent = agents.find((entry) => entry.id === agentId);
    if (!agent) throw new Error("Unbekannter Agent.");
    return { to, seatId, agent };
  });
  const names = recipients.map(({ agent }) => agent.name);
  const team = agents.filter((agent) => agent.id !== lead?.id).map((agent) => agent.name);
  const message = (agent: AgentSummary) => (target === "all" ? forTeam(trimmed, team, projectId !== null) : forGroup(trimmed, names, agent.name));

  const results = await Promise.all(
    recipients.map(async ({ to, seatId, agent }): Promise<SentTo> => {
      try {
        const existing = conversation(threads, agent.id, projectId, seatId);
        const threadId = existing?.id ?? (await agentsApi<Thread>("/api/threads", who, { method: "POST", body: { agentId: agent.id, projectId, seatId } })).id;
        const body = { text: message(agent).slice(0, 20_000), ...voice };
        const result = await agentsApi<{ accepted: boolean; busy?: boolean; message?: string }>(`/api/threads/${threadId}/chat`, who, { method: "POST", body });
        return { to, ok: result.accepted, threadId, message: result.message, busy: result.busy === true };
      } catch (error) {
        return { to, ok: false, error: error instanceof Error ? error.message : "Unbekannter Fehler" };
      }
    }),
  );
  return results;
}

export async function loadChat(threadId: string): Promise<ChatView> {
  assertThread(threadId);
  return chatView(threadId, await actor());
}

/**
 * A spoken conversation with a human voice (ADR 0060): where the voice service is and a ticket for one conversation
 * with this person of the office. The browser then talks to the service directly; the audio never passes this server.
 */
export async function openVoice(to: string, language: string, lane: "chat" | "agent" = "chat"): Promise<{ url: string; ticket: string } | { error: string }> {
  try {
    const who = await organizationAccess();
    const { agentId, seatId } = addressOf(to);
    assertSeat(seatId);
    if (!/^[a-z]{2}$/.test(language)) throw new Error("Ungültige Sprache.");
    if (lane !== "chat" && lane !== "agent") throw new Error("Unbekannte Art von Gespräch.");
    const body = { agentId, language, lane };
    const { url, ticket } = await agentsApi<{ url: string; ticket: string }>("/api/voice/session", who.actor, { method: "POST", body, name: who.name, quiet: true });
    return { url, ticket };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Das Gespräch konnte nicht beginnen." };
  }
}

/** One-time ticket for the live WebSocket; valid for 60 seconds, consumed on connect. */
export async function liveTicket(): Promise<string> {
  const { ticket } = await agentsApi<{ ticket: string }>("/api/live-ticket", await actor(), { method: "POST" });
  return ticket;
}

/** What became of one message of the owner: its tickets, pull requests and runs. */
export async function loadOrderTrail(orderId: number): Promise<{ ok: true; trail: OrderTrail } | { ok: false; error: string }> {
  try {
    if (!Number.isSafeInteger(orderId) || orderId < 1) throw new Error("Ungültiger Auftrag.");
    return { ok: true, trail: await agentsApi<OrderTrail>(`/api/usage/orders/${orderId}`, await actor()) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Die Spur ließ sich nicht laden." };
  }
}

/** Current shared figure positions; the caller's 3D camera never leaves this browser. */
export async function loadOfficeState(): Promise<{ ok: true; snapshot: OfficeSnapshot } | { ok: false; error: string }> {
  try {
    return { ok: true, snapshot: await agentsApi<OfficeSnapshot>("/api/office/state", await actor()) };
  } catch (error) {
    if (!(error instanceof AgentsApiError)) {
      console.error("office snapshot load failed", error);
      return { ok: false, error: "Der Bürostatus konnte nicht geladen werden." };
    }
    const message = error.status === 404
      ? "Der API-Worker kennt den Büro-Endpunkt noch nicht. Bitte API-Dev aktualisieren."
      : error.status === 401 || error.status === 403
        ? "Die API hat den Bürostatus-Zugriff abgelehnt. API-Zugang prüfen."
        : error.status === 502 || error.status === 503
          ? error.message
          : `Bürostatus konnte nicht geladen werden (HTTP ${error.status}).`;
    console.error("office snapshot load failed", error.status, error.message);
    return { ok: false, error: message };
  }
}

/** Events of a thread after a given id, to catch up after the live connection dropped. */
export async function eventsSince(threadId: string, sinceId: number): Promise<AgentEvent[]> {
  assertThread(threadId);
  return agentsApi<AgentEvent[]>(`/api/events?thread=${threadId}&since=${Math.max(0, Math.floor(sinceId))}`, await actor());
}

/** The page of a thread's events before a given id, for the older part of a long transcript (ADR 0049). */
export async function eventsBefore(threadId: string, beforeId: number): Promise<AgentEvent[]> {
  assertThread(threadId);
  return agentsApi<AgentEvent[]>(`/api/events?thread=${threadId}&before=${Math.max(1, Math.floor(beforeId))}&limit=200`, await actor());
}

/** What agents did, newest page first asked for: everybody's, one agent's or one workplace's (ADR 0051). */
export async function loadActivity(of: { agentId?: string; seatId?: string; projectId?: string | null }, beforeId?: number): Promise<AgentEvent[]> {
  const who = await actor();
  const query = new URLSearchParams({ agents: "1", limit: "200" });
  if (of.agentId && /^[a-z0-9-]{1,40}$/.test(of.agentId)) query.set("agent", of.agentId);
  if (of.seatId && /^(?:cloud|node:[A-Za-z0-9-]{1,60})$/.test(of.seatId)) query.set("seat", of.seatId);
  // A project narrows it to that project's work; without one it is the whole company's.
  if (of.projectId) {
    if (!isProjectId(of.projectId)) throw new Error("Ungültiges Projekt.");
    query.set("project", of.projectId);
  }
  if (beforeId) query.set("before", String(Math.max(1, Math.floor(beforeId))));
  const events = await agentsApi<AgentEvent[]>(`/api/events?${query}`, who);
  // An API from before these filters answers with everything. The autopilot's moves belong to a project, not an agent:
  // they are part of everybody's history, not of one agent's or one workplace's.
  const autopilot = (event: AgentEvent) => event.type === "autopilot" && !of.agentId && !of.seatId;
  return events.filter((event) => (event.agentId || autopilot(event)) && (!of.agentId || event.agentId === of.agentId) && (!of.projectId || event.projectId === of.projectId));
}

/** Settings form of an agent: its stored settings, the models it may use and whether the viewer may change them. */
export async function loadAgentSettings(agentId: string): Promise<AgentSettingsForm> {
  const access = await organizationAccess();
  if (!/^[a-z0-9-]{1,40}$/.test(agentId)) throw new Error("Unbekannter Agent.");
  const [settings, catalog] = await Promise.all([
    agentsApi<AgentSettings>(`/api/agents/${agentId}/settings`, access.actor),
    agentsApi<ModelCatalog>("/api/models", access.actor),
  ]);
  return { settings, catalog, canManage: access.canManage };
}

/** Only the owner sets an agent's model, reasoning effort, step limit and budget. */
export async function saveAgentSettings(
  agentId: string,
  input: { model: ModelChoice | null; effort: AgentSettings["effort"]; maxSteps: number | null; dailyBudgetUsd: number | null; version: number },
): Promise<ActionResult & { settings?: AgentSettings }> {
  try {
    const access = await organizationAccess();
    if (!access.canManage) return { ok: false, error: "Nur der Owner darf Mitarbeiter einstellen." };
    if (!/^[a-z0-9-]{1,40}$/.test(agentId)) return { ok: false, error: "Unbekannter Agent." };
    const settings = await agentsApi<AgentSettings>(`/api/agents/${agentId}/settings`, access.actor, { method: "PUT", body: input, scopes: ["organization:write"] });
    revalidatePath("/");
    return { ok: true, settings };
  } catch (error) {
    return failure(error);
  }
}

/** Background refresh of the office board after live events; the page itself is not reloaded. */
export async function refreshOfficeBoard(): Promise<OfficeBoard> {
  return fetchOfficeBoard(await actor());
}

const TASK_ID = /^[0-9a-f-]{36}$/i;

/** Everything recorded about one ticket, oldest first. */
export async function loadTaskTimeline(taskId: string): Promise<{ ok: true; entries: TimelineEntry[] } | { ok: false; error: string }> {
  try {
    if (!TASK_ID.test(taskId)) throw new Error("Ungültige Aufgabe.");
    return { ok: true, entries: await agentsApi<TimelineEntry[]>(`/api/tasks/${taskId}/timeline`, await actor()) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Der Verlauf ließ sich nicht laden." };
  }
}

/** Board: status, assignee, priority or the owner's acceptance. The API enforces the allowed transitions. */
export async function updateTask(taskId: string, patch: TaskPatch): Promise<ActionResult> {
  try {
    if (!TASK_ID.test(taskId)) return { ok: false, error: "Ungültige Aufgabe." };
    const access = await organizationAccess();
    await agentsApi(`/api/tasks/${taskId}`, access.actor, { method: "PATCH", body: patch, name: access.name });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/**
 * A step from the choice under an answer that the platform runs itself (flow-plan K4): a project's goal, a ticket's
 * delivery or a sprint.
 * Everything else is sent to the agent as Ugur's message; null means "not one of these".
 */
export async function runNextStep(action: { kind: string; projectId: string; targetId?: string; on?: string }): Promise<ActionResult | null> {
  const platform = await runPlatformStep(action);
  if (platform) return platform;
  if (action.kind === "goal") {
    // The goal workflow (ADR 0059, Z3): the product owner drafts PRODUCT.md with an inventory; Ugur approves it by PR.
    if (!isProjectId(action.projectId)) return { ok: false, error: "Ungültiges Projekt." };
    try {
      await agentsApi(`/api/projects/${encodeURIComponent(action.projectId)}/goal`, await actor(), { method: "POST", body: { note: "" } });
      return { ok: true };
    } catch (error) {
      return failure(error);
    }
  }
  if (action.kind !== "start_task" && action.kind !== "start_sprint") return null;
  const id = action.targetId ?? "";
  if (!TASK_ID.test(id)) return { ok: false, error: "Ungültiges Ziel." };
  // A ticket from the choice goes to the team (developer, then reviewer, ADR 0059), not to one agent alone.
  if (action.kind === "start_task") return startDelivery(id);
  try {
    await agentsApi(`/api/sprints/${id}`, await actor(), { method: "PATCH", body: { status: "active" } });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/**
 * The steps of the platform's notes about handed-on work (orchestration plan O2): a ticket's step runs again, the
 * quick job goes on as a team ticket, the work is cancelled, or the plan is approved. Null for every other kind.
 */
async function runPlatformStep(action: { kind: string; targetId?: string; on?: string }): Promise<ActionResult | null> {
  const id = action.targetId ?? "";
  if (action.kind === "retry") return retryDelivery(id);
  if (action.kind === "team") return deliveryCall(id, "/team");
  if (action.kind === "approve_plan") return approveInitiative(id);
  if (action.kind !== "cancel") return null;
  if (action.on === "ticket") return cancelDelivery(id);
  try {
    if (!TASK_ID.test(id)) return { ok: false, error: "Ungültiges Vorhaben." };
    await agentsApi(`/api/initiatives/${id}/cancel`, await actor(), { method: "POST" });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** Starts a ready task with its assigned agent, or the team without one (O2); a waiting first step has no conversation yet. */
export async function startTask(taskId: string): Promise<ActionResult & { threadId?: string }> {
  try {
    if (!TASK_ID.test(taskId)) return { ok: false, error: "Ungültige Aufgabe." };
    const result = await agentsApi<{ threadId: string | null }>(`/api/tasks/${taskId}/run`, await actor(), { method: "POST" });
    return { ok: true, ...(result.threadId ? { threadId: result.threadId } : {}) };
  } catch (error) {
    return failure(error);
  }
}

/** Hands a task in code review to the independent QA reviewer. */
export async function startTaskReview(taskId: string): Promise<ActionResult & { threadId?: string }> {
  try {
    if (!TASK_ID.test(taskId)) return { ok: false, error: "Ungültige Aufgabe." };
    const result = await agentsApi<{ threadId: string }>(`/api/tasks/${taskId}/review`, await actor(), { method: "POST" });
    return { ok: true, threadId: result.threadId };
  } catch (error) {
    return failure(error);
  }
}

export async function createTask(input: NewTask): Promise<ActionResult> {
  try {
    if (!isProjectId(input.projectId)) return { ok: false, error: "Ungültiges Projekt." };
    await agentsApi("/api/tasks", await actor(), { method: "POST", body: input });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

const LEVELS: AutonomyLevel[] = ["manual", "balanced", "high", "max"];

/** How a project runs (structure plan S1): the API writes the autopilot's switch and the level together. Only the owner. */
export async function setProjectMode(projectId: string, mode: Mode): Promise<ActionResult> {
  try {
    const access = await organizationAccess();
    if (!access.canManage) return { ok: false, error: "Nur der Owner legt die Betriebsart fest." };
    if (!isProjectId(projectId) || !isMode(mode)) return { ok: false, error: "Ungültige Angabe." };
    await agentsApi(`/api/projects/${projectId}/mode`, access.actor, { method: "PUT", body: { mode }, scopes: ["organization:write"] });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Holds one employee below the level of a project, in every project (projectId null) or in one; level null removes the
 * limit (ADR 0054). Only the owner; the API checks the version.
 */
export async function setAgentLimit(agentId: string, projectId: string | null, level: AutonomyLevel | null, version: number): Promise<ActionResult> {
  try {
    const access = await organizationAccess();
    if (!access.canManage) return { ok: false, error: "Nur der Owner legt Grenzen fest." };
    if (!/^[a-z0-9-]{1,60}$/.test(agentId) || (projectId !== null && !isProjectId(projectId)) || (level !== null && !LEVELS.includes(level))) return { ok: false, error: "Ungültige Angabe." };
    await agentsApi(`/api/agents/${agentId}/policy`, access.actor, { method: "PUT", body: { projectId, level, version }, scopes: ["organization:write"] });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** The team takes a ready task: developer, then QA reviewer, then Ugur's acceptance (ADR 0040, P3). */
export async function startDelivery(taskId: string): Promise<ActionResult> {
  return deliveryCall(taskId, "");
}

/** Lets the step that waits for Ugur run again. */
export async function retryDelivery(taskId: string): Promise<ActionResult> {
  return deliveryCall(taskId, "/retry");
}

export async function cancelDelivery(taskId: string): Promise<ActionResult> {
  return deliveryCall(taskId, "/cancel");
}

/**
 * Ugur's "okay, weiter" for a ticket whose QA passed: the platform merges its pull request, closes the ticket and the
 * sprint moves on. Merging is the owner's, so only he may ask for it; the API refuses it otherwise and says why.
 */
export async function acceptDelivery(taskId: string): Promise<ActionResult & { merged?: boolean }> {
  try {
    if (!TASK_ID.test(taskId)) return { ok: false, error: "Ungültige Aufgabe." };
    const access = await organizationAccess();
    if (!access.canManage) return { ok: false, error: "Nur der Owner darf mergen und abschließen." };
    const result = await agentsApi<{ merged: boolean; note: string | null }>(`/api/tasks/${taskId}/delivery/complete`, access.actor, { method: "POST", scopes: ["github:write"], name: access.name });
    return result.merged ? { ok: true, merged: true } : { ok: false, error: result.note ?? "Nicht gemergt." };
  } catch (error) {
    return failure(error);
  }
}

async function deliveryCall(taskId: string, suffix: "" | "/retry" | "/cancel" | "/team"): Promise<ActionResult> {
  try {
    if (!TASK_ID.test(taskId)) return { ok: false, error: "Ungültige Aufgabe." };
    await agentsApi(`/api/tasks/${taskId}/delivery${suffix}`, await actor(), { method: "POST" });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** Ugur describes a wish; the team plans it (ADR 0041). */
/** `design`: Ugur's choice whether the Designer draws it first (O4); left out, the project's profile decides. */
export async function createInitiative(input: { projectId: string; title: string; brief: string; design?: boolean }): Promise<ActionResult> {
  try {
    if (!isProjectId(input.projectId)) return { ok: false, error: "Ungültiges Projekt." };
    const design = typeof input.design === "boolean" ? { design: input.design } : {};
    await agentsApi("/api/initiatives", await actor(), { method: "POST", body: { projectId: input.projectId, title: input.title.trim().slice(0, 200), brief: input.brief.trim().slice(0, 10_000), ...design } });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

export async function answerInitiative(initiativeId: string, answers: { id: string; answer: string }[]): Promise<ActionResult> {
  try {
    if (!TASK_ID.test(initiativeId)) return { ok: false, error: "Ungültiges Vorhaben." };
    await agentsApi(`/api/initiatives/${initiativeId}/answers`, await actor(), { method: "POST", body: { answers } });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** The plan as Ugur reads it: sprints with goal, tickets, criteria and dependencies. Null when it could not be loaded. */
export async function loadInitiativePlan(initiativeId: string): Promise<OfficePlan | null> {
  if (!TASK_ID.test(initiativeId)) return null;
  try {
    return await agentsApi<OfficePlan>(`/api/initiatives/${initiativeId}/plan`, await actor(), { quiet: true });
  } catch {
    return null;
  }
}

/** The conversation with the planner about this plan; it belongs to the initiative and is found again on every visit. */
export async function openInitiativeChat(initiativeId: string): Promise<ActionResult & { threadId?: string }> {
  try {
    if (!TASK_ID.test(initiativeId)) return { ok: false, error: "Ungültiges Vorhaben." };
    const result = await agentsApi<{ threadId: string }>(`/api/initiatives/${initiativeId}/conversation`, await actor(), { method: "POST" });
    return { ok: true, threadId: result.threadId };
  } catch (error) {
    return failure(error);
  }
}

/** Sends the plan back to the planner with what should change; the planning step runs again. */
export async function reviseInitiative(initiativeId: string, changes: string): Promise<ActionResult> {
  try {
    if (!TASK_ID.test(initiativeId)) return { ok: false, error: "Ungültiges Vorhaben." };
    const text = changes.trim();
    if (text.length < 10) return { ok: false, error: "Beschreibe in ein, zwei Sätzen, was sich ändern soll." };
    await agentsApi(`/api/initiatives/${initiativeId}/revise`, await actor(), { method: "POST", body: { changes: text.slice(0, 4_000) } });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/**
 * Approves what waits: the design (O4), which goes to GitHub as a pull request, or the plan, whose first sprint becomes
 * active and whose later sprints follow by themselves.
 */
export async function approveInitiative(initiativeId: string): Promise<ActionResult> {
  try {
    if (!TASK_ID.test(initiativeId)) return { ok: false, error: "Ungültiges Vorhaben." };
    const access = await organizationAccess();
    await agentsApi(`/api/initiatives/${initiativeId}/approve`, access.actor, { method: "POST", scopes: access.canManage ? ["github:write"] : [] });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** Applies the review's patch to the plan (ADR 0059, Z4); the next sprint starts with it. */
export async function approveReview(initiativeId: string): Promise<ActionResult> {
  try {
    if (!TASK_ID.test(initiativeId)) return { ok: false, error: "Ungültiges Vorhaben." };
    await agentsApi(`/api/initiatives/${initiativeId}/review/approve`, await actor(), { method: "POST" });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** Goes on without the review's patch: the next sprint starts as planned. */
export async function skipReview(initiativeId: string): Promise<ActionResult> {
  try {
    if (!TASK_ID.test(initiativeId)) return { ok: false, error: "Ungültiges Vorhaben." };
    await agentsApi(`/api/initiatives/${initiativeId}/review/skip`, await actor(), { method: "POST" });
    return { ok: true };
  } catch (error) {
    return failure(error);
  }
}

/** Dev and production links of every project, for the project cards (ADR 0063, E2); empty when the API cannot say. */
export async function loadEnvironmentOverview(): Promise<EnvironmentOverview[]> {
  try {
    return (await agentsApi<{ projects: EnvironmentOverview[] }>("/api/environments", await actor(), { quiet: true })).projects;
  } catch {
    return [];
  }
}

/** Where a ticket's work is deployed (R8) and its previews; null when the API cannot say. */
export async function loadTaskEnvironments(taskId: string): Promise<TaskEnvironments | null> {
  if (!isAgentsApiId(taskId)) return null;
  try {
    const answer = await agentsApi<TaskEnvironments>(`/api/tasks/${taskId}/environments`, await actor(), { quiet: true });
    // An API from before the ticket's previews answers without them.
    return { apps: answer.apps ?? [], previews: answer.previews ?? [] };
  } catch {
    return null;
  }
}

/** An employee's memory in a project with its kept versions (GET /api/agents/:id/memory/:project). */
export async function loadMemory(agentId: string, projectId: string): Promise<AgentMemory | null> {
  if (!/^[a-z0-9-]{1,60}$/.test(agentId) || !isProjectId(projectId)) return null;
  try {
    return await agentsApi<AgentMemory>(`/api/agents/${agentId}/memory/${projectId}`, await actor());
  } catch {
    return null;
  }
}

/**
 * The owner corrects what an employee remembers about a project. A new version, checked against the one he read: if
 * the agent wrote meanwhile, nothing is overwritten unseen. Only the owner.
 */
export async function saveMemory(agentId: string, projectId: string, content: string, version: number): Promise<ActionResult> {
  try {
    const access = await organizationAccess();
    if (!access.canManage) return { ok: false, error: "Nur der Owner ändert das Gedächtnis eines Mitarbeiters." };
    if (!/^[a-z0-9-]{1,60}$/.test(agentId) || !isProjectId(projectId) || typeof content !== "string" || !Number.isInteger(version)) return { ok: false, error: "Ungültige Angabe." };
    await agentsApi(`/api/agents/${agentId}/memory/${projectId}`, access.actor, { method: "PUT", body: { content, version }, scopes: ["organization:write"] });
    return { ok: true, message: "Gespeichert. Der Mitarbeiter liest die neue Fassung in seinem nächsten Lauf." };
  } catch (error) {
    return failure(error);
  }
}
