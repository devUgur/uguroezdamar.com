import { describeAgent } from "./agents/describe.ts";
import { agentProfile } from "./agents/profile.ts";
import { handleAgentSettings } from "./agents/settings.ts";
import { AGENTS } from "./agents/registry.ts";
import { authorize, type Caller } from "./auth.ts";
import type { Env } from "./env.ts";
import { voiceTurn } from "./runtime/port.ts";
import { emit, recentEvents } from "./events.ts";
import { ModelRouter } from "./models/router.ts";
import { handleModels, PROVIDERS_WRITE } from "./models/routes.ts";
import { continueAfterApproval, followUpIn } from "./nodes/implement.ts";
import { isNodeCoder, NODE_CODERS } from "./nodes/port.ts";
import { answersOf, withOrigins } from "./origin.ts";
import { effectivePlacement, effectivePolicy, MODEL_POLICIES, PLACEMENTS, setProjectCoder, setProjectPlacement, setProjectPolicy, setProjectProfile, type ModelPolicy, type Placement } from "./projects/policy.ts";
import { checkProfileChange } from "./profiles/change.ts";
import { approvalSettled, resumeWaitingSteps } from "./workflow/engine.ts";
import { GithubAccessError } from "./github/app.ts";
import { completeConnect, startConnect } from "./github/connect.ts";
import { githubStatus } from "./github/credentials.ts";
import { handleInbox } from "./github/inbox.ts";
import type { BackgroundPort } from "./platform/ports.ts";
import { handleGithubWebhook } from "./github/webhook.ts";
import { handlePlugins } from "./plugins/routes.ts";
import { handleFactory } from "./factory/routes.ts";
import { handleVariables, handleVariablesExport } from "./variables/routes.ts";
import { handleVariablesWorkflow } from "./variables/workflow.ts";
import { wakeAutopilot } from "./work/wake.ts";
import { listRepositories, ProjectError, registerProject, unregisterProject } from "./projects/repositories.ts";
import { handleProjects } from "./projects/routes.ts";
import { ACTIVITY_EVENT_TYPES, activityOfEvent, beginsActivity, storedPhaseOf } from "./office/activity.ts";
import { organizationCatalog } from "./organization/catalog.ts";
import { handleOrganizationManagement } from "./organization/manage.ts";
import { SubrequestBudget } from "./runtime/budget.ts";
import { hubObjectName, officeObjectName, threadObjectName } from "./tenancy.ts";
import { liveTicket, readLiveTicket } from "./live/ticket.ts";
import { toolByName } from "./tools/registry.ts";
import { commitWaitingFor } from "./tools/github.ts";
import { handleRegression } from "./evaluation/regression.ts";
import { handleRetrieval } from "./evaluation/retrieval.ts";
import { handleMemory } from "./knowledge/memory.ts";
import { handleKnowledge } from "./knowledge/routes.ts";
import { handleUsage } from "./usage/routes.ts";
import { handleLimits } from "./work/limits.ts";
import { handleData } from "./data/routes.ts";
import { CLOUD_SEAT, handleSeats, localJobRunning, seatExists } from "./work/seats.ts";
import { handleQuota } from "./usage/plan-policy.ts";
import { handleGoal } from "./projects/goal.ts";
import { handleAutopilot } from "./work/autopilot-routes.ts";
import { handleNotify } from "./notify/routes.ts";
import { infraUsage } from "./usage/infra.ts";
import { sharedThreadView } from "./runtime/shared-view.ts";
import { approvalPreview } from "./approval-preview.ts";
import { completeAppRegistration, handleGithubAppRoutes } from "./github/app-routes.ts";
import { loadGithubApp } from "./github/app-store.ts";
import { completeUserAuthorization } from "./github/user-auth.ts";
import { listPreviews } from "./workstation/previews.ts";
import { handleSprints } from "./work/sprints.ts";
import { handleTasks } from "./work/tasks.ts";
import { ensureProjectKeys, handleKeys } from "./trace/keys.ts";
import { handleEnvironments, platformSchema } from "./environments/routes.ts";
import { handleGit } from "./trace/routes.ts";
import { HandoffError, issueHandoff, redeemHandoff } from "./handoff.ts";
import { handlePolicies } from "./policy/routes.ts";
import { handleSkills } from "./skills/routes.ts";
import { handleInitiatives } from "./work/initiatives.ts";
import { situationOf } from "./work/situation.ts";
import { answersSeen, unreadAnswers } from "./work/delegation-report.ts";
import { handleMcp } from "./mcp/server.ts";
import { handleToolServers, serverToolByName } from "./mcp/servers.ts";
import { createMcpToken, listMcpDevices, revokeMcpToken } from "./mcp/tokens.ts";
import { handleNodeLinks, handlePublicNodeLinkPoll, handlePublicNodeLinkStart } from "./nodes/link.ts";
import { handleNodes, handlePublicNodeEnroll, handlePublicNodeSource, handlePublicNodeState } from "./nodes/routes.ts";
import { handleModelGateway } from "./nodes/model-gateway.ts";
import { nodeSessionName } from "./nodes/port.ts";
import { handleVoice } from "./voice/routes.ts";

// Containers of the agents (ADR 0036). Exported so activation is configuration only; unused until wrangler.jsonc binds them.

const DEFAULT_PROJECT = "uguroezdamar";
const DEFAULT_AGENT = "chef";
const ID = "[0-9a-f-]{36}";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function projectFailure(error: unknown): Response {
  if (error instanceof ProjectError) return json({ error: error.message }, error.status);
  throw error;
}

async function body<T>(request: Request): Promise<Partial<T>> {
  try {
    return (await request.json()) as Partial<T>;
  } catch {
    return {};
  }
}

function threadStub(env: Env, tenantId: string, threadId: string) {
  return env.AGENTS.get(threadObjectName(tenantId, threadId));
}

interface ThreadRow {
  id: string;
  agent_id: string;
  project_id: string | null;
  task_id: string | null;
  seat_id?: string | null;
  title: string | null;
  model: string | null;
  created_by: string | null;
  created_at: number;
  updated_at: number;
  last_event?: string | null;
}

function toThread(row: ThreadRow) {
  return {
    id: row.id,
    agentId: row.agent_id,
    // No project: the conversation is on the company level, without a repository (plan stage 4, office scope).
    projectId: row.project_id ?? null,
    taskId: row.task_id,
    // The machine whose developer this conversation is with; null: the cloud.
    seatId: row.seat_id ?? null,
    title: row.title,
    model: row.model ? (JSON.parse(row.model) as { provider: string; model: string }) : null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastEvent: row.last_event ?? null,
  };
}

async function loadThread(env: Env, tenantId: string, id: string): Promise<ThreadRow | null> {
  return env.DB.prepare("SELECT * FROM threads WHERE tenant_id = ? AND id = ? AND archived = 0").bind(tenantId, id).first<ThreadRow>();
}

/** The last event that says what an agent does; events about its work (handoffs, checks, board updates) do not. */
const LATEST_ACTIVITY_EVENT = `SELECT x.id FROM events x
  WHERE x.tenant_id = ?1 AND x.agent_id = a.id AND x.type IN (${ACTIVITY_EVENT_TYPES.map((_, index) => `?${index + 2}`).join(", ")})
  ORDER BY x.id DESC LIMIT 1`;

async function officeSnapshot(env: Env, tenantId: string) {
  const { results } = await env.DB.prepare(
    `SELECT a.id, e.id AS event_id, e.ts, e.type, e.data
       FROM agents a LEFT JOIN events e ON e.tenant_id = ?1 AND e.id = (${LATEST_ACTIVITY_EVENT})
      WHERE a.active = 1 ORDER BY a.created_at`,
  )
    .bind(tenantId, ...ACTIVITY_EVENT_TYPES)
    .all<{ id: string; event_id: number | null; ts: number | null; type: string | null; data: string | null }>();
  return env.OFFICE.get(officeObjectName(tenantId)).configure(
    results
      .filter((row) => AGENTS[row.id])
      .map((row) => ({
        agentId: row.id,
        activity: activityOfEvent(row.type, storedPhaseOf(row.data)) ?? "idle",
        since: beginsActivity(row.type, storedPhaseOf(row.data)) ? Number(row.ts ?? 0) : 0,
        seenAt: Number(row.ts ?? 0),
        lastEventId: Number(row.event_id ?? 0),
      })),
  );
}

interface ApprovalRow {
  id: string;
  agent_id: string;
  thread_id: string | null;
  task_id: string | null;
  action: string;
  details: string;
  status: string;
  expires_at: number | null;
  created_at: number;
}

async function pendingApprovals(env: Env, tenantId: string, threadId?: string) {
  const { results } = await env.DB.prepare(
    // The conversation's seat says at which machine the developer asked; the office names it (ADR 0051).
    `SELECT a.id, a.agent_id, a.thread_id, a.task_id, a.action, a.summary, a.risk, a.warnings, a.expires_at, a.created_at, a.details, t.seat_id
       FROM approvals a LEFT JOIN threads t ON t.tenant_id = a.tenant_id AND t.id = a.thread_id
      WHERE a.tenant_id = ? AND a.status = 'pending' AND (a.expires_at IS NULL OR a.expires_at > unixepoch()) AND (? IS NULL OR a.thread_id = ?)
      ORDER BY a.created_at DESC LIMIT 50`,
  )
    .bind(tenantId, threadId ?? null, threadId ?? null)
    .all<Record<string, unknown>>();
  return results.map((row) => ({
    id: String(row.id),
    agentId: String(row.agent_id),
    threadId: row.thread_id ? String(row.thread_id) : null,
    taskId: row.task_id ? String(row.task_id) : null,
    seatId: row.seat_id ? String(row.seat_id) : null,
    action: String(row.action),
    summary: row.summary ? String(row.summary) : null,
    risk: row.risk ? String(row.risk) : null,
    warnings: row.warnings ? (JSON.parse(String(row.warnings)) as string[]) : [],
    expiresAt: row.expires_at === null ? null : Number(row.expires_at),
    createdAt: Number(row.created_at),
    // Project, repository and a short preview, so the office inbox can decide without opening the conversation.
    ...approvalPreview(String(row.action), row.details ? String(row.details) : null),
  }));
}

/** Whether an open commit approval of the same conversation writes the branch this pull request approval needs. */
async function commitWaitingForPull(env: Env, tenantId: string, row: ApprovalRow): Promise<boolean> {
  const branch = (JSON.parse(row.details) as { args?: { branch?: unknown } }).args?.branch;
  return typeof branch === "string" && commitWaitingFor(env, tenantId, row.thread_id, branch);
}

async function decideApproval(env: Env, caller: Caller, id: string, approve: boolean): Promise<Response> {
  const row = await env.DB.prepare("SELECT * FROM approvals WHERE tenant_id = ? AND id = ?").bind(caller.tenantId, id).first<ApprovalRow>();
  if (!row) return json({ error: "Freigabe nicht gefunden" }, 404);
  if (row.status !== "pending") return json({ error: `Bereits entschieden: ${row.status}` }, 409);
  if (row.expires_at && row.expires_at * 1000 < Date.now()) {
    await env.DB.prepare("/* tenant:parent */ UPDATE approvals SET status = 'expired' WHERE id = ? AND status = 'pending'").bind(id).run();
    if (row.thread_id) await approvalSettled(env, caller.tenantId, row.thread_id);
    return json({ error: "Freigabe abgelaufen; der Agent muss sie neu vorschlagen." }, 410);
  }

  // A pull request needs its branch, and the branch comes from the commit: while that commit still waits, the yes to
  // the pull request would only end in GitHub's "head invalid".
  if (approve && row.action === "repo_open_pull_request" && (await commitWaitingForPull(env, caller.tenantId, row))) {
    return json({ error: "Zu diesem Branch wartet noch ein Commit auf deine Freigabe. Gib zuerst den Commit frei, dann den Pull Request." }, 409);
  }

  // Claim it first so a double click cannot run the action twice.
  const claimed = await env.DB.prepare("/* tenant:parent */ UPDATE approvals SET status = ?, decided_at = unixepoch() WHERE id = ? AND status = 'pending'")
    .bind(approve ? "approved" : "rejected", id)
    .run();
  if (!claimed.meta.changes) return json({ error: "Bereits entschieden" }, 409);

  const details = JSON.parse(row.details) as { args: Record<string, unknown>; projectId: string; repo: string };
  let outcome = `Abgelehnt von ${caller.actor}.`;
  let ok = false;
  let carried: unknown = null;
  if (approve) {
    // A built-in tool, or one of a server the owner connected (mcp/servers.ts).
    const tool = toolByName(row.action) ?? (await serverToolByName(env, caller.tenantId, row.action).catch(() => undefined));
    try {
      if (!tool) throw new Error(`Werkzeug ${row.action} existiert nicht mehr.`);
      const budget = new SubrequestBudget();
      const result = await tool.run(details.args, { env, tenantId: caller.tenantId, agentId: row.agent_id, threadId: row.thread_id ?? undefined, taskId: row.task_id ?? undefined, projectId: details.projectId, repo: details.repo, budget });
      outcome = JSON.stringify(result);
      carried = result;
      ok = true;
    } catch (error) {
      outcome = `Fehler: ${error instanceof Error ? error.message : String(error)}`;
      await env.DB.prepare("/* tenant:parent */ UPDATE approvals SET status = 'failed' WHERE id = ?").bind(id).run();
    }
  }

  await emit(env, {
    tenantId: caller.tenantId,
    agentId: row.agent_id,
    threadId: row.thread_id ?? undefined,
    taskId: row.task_id ?? undefined,
    projectId: details.projectId,
    type: "approval_decided",
    data: { approvalId: id, tool: row.action, approved: approve, ok, by: caller.actor, outcome: outcome.slice(0, 600) },
  });

  // Decided: the step no longer waits for Ugur, whoever goes on with it now (the agent below, or the silence limit).
  if (row.thread_id) await approvalSettled(env, caller.tenantId, row.thread_id);

  // A node's delivery that waited for this yes is finished by the platform; no agent has to be woken for it.
  const follow = approve && ok ? followUpIn(JSON.parse(row.details)) : null;
  if (follow) {
    await continueAfterApproval(env, caller.tenantId, follow, row.action, carried);
    return json({ approved: approve, ok, outcome });
  }

  // An archived conversation stays quiet: the decision is recorded, the agent is not woken up again.
  const live = row.thread_id
    ? await env.DB.prepare("SELECT 1 FROM threads WHERE tenant_id = ? AND id = ? AND archived = 0").bind(caller.tenantId, row.thread_id).first()
    : null;
  if (row.thread_id && live) {
    await threadStub(env, caller.tenantId, row.thread_id).resume({
      tenantId: caller.tenantId,
      threadId: row.thread_id,
      agentId: row.agent_id,
      projectId: details.projectId,
      taskId: row.task_id ?? undefined,
      approvalId: id,
      tool: row.action,
      approved: approve,
      outcome: outcome.slice(0, 4000),
    });
  }
  return json({ approved: approve, ok, outcome });
}

async function handleThreads(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const method = request.method;

  if (path === "/api/threads" && method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT t.*, (SELECT type FROM events e WHERE e.tenant_id = t.tenant_id AND e.thread_id = t.id ORDER BY e.id DESC LIMIT 1) AS last_event
         FROM threads t WHERE t.tenant_id = ? AND t.archived = 0 ORDER BY t.updated_at DESC LIMIT 100`,
    )
      .bind(caller.tenantId)
      .all<ThreadRow>();
    return json(results.map(toThread));
  }

  if (path === "/api/threads" && method === "POST") {
    const input = await body<{ agentId: string; projectId: string | null; seatId: string | null; title: string; model: { provider: string; model: string } | null }>(request);
    const agentId = input.agentId && AGENTS[input.agentId] ? input.agentId : DEFAULT_AGENT;
    const activeAgent = await env.DB.prepare("SELECT 1 FROM agents WHERE id = ? AND active = 1").bind(agentId).first();
    if (!activeAgent) return json({ error: "Der ausgewählte Agent ist nicht aktiv." }, 409);
    if (input.projectId) {
      const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, input.projectId).first();
      if (!project) return json({ error: "Unbekanntes oder entferntes Projekt" }, 400);
    }
    // Only the developer has several seats; the cloud's is the conversation without one.
    const seatId = input.seatId && input.seatId !== CLOUD_SEAT ? input.seatId : null;
    if (seatId && (agentId !== "developer" || !(await seatExists(env, caller.tenantId, seatId)))) return json({ error: "Unbekannter Arbeitsplatz" }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, seat_id, title, model, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, caller.tenantId, agentId, input.projectId || null, seatId, input.title?.slice(0, 120) ?? null, input.model ? JSON.stringify(input.model) : null, caller.actor)
      .run();
    const row = await loadThread(env, caller.tenantId, id);
    return json(row ? toThread(row) : { id }, 201);
  }

  const match = path.match(new RegExp(`^/api/threads/(${ID})(?:/(chat|stop))?$`));
  if (!match) return null;
  const threadId = match[1] ?? "";
  const action = match[2];
  const thread = await loadThread(env, caller.tenantId, threadId);
  if (!thread) return json({ error: "Thread nicht gefunden" }, 404);
  const stub = threadStub(env, caller.tenantId, threadId);
  // History and status come from D1 when the thread's state lives there (ADR 0045, R6a): no Durable Object request.
  // A thread that has not moved yet is asked once; that call moves it.
  let viewOnce: ReturnType<typeof stub.view> | undefined;
  const threadView = () =>
    (viewOnce ??= sharedThreadView(env, caller.tenantId, threadObjectName(caller.tenantId, threadId)).then((shared) => shared ?? stub.view(caller.tenantId)));
  const threadStatus = async () => (await threadView()).status;

  if (!action && method === "GET") {
    const [{ messages, status }, approvals] = await Promise.all([threadView(), pendingApprovals(env, caller.tenantId, threadId)]);
    const events = await recentEvents(env, { tenantId: caller.tenantId, threadId, limit: 200 });
    // The conversation is what the model reads; when and by whom each answer was written is in the event log (origin.ts).
    const answers = await answersOf(env, caller.tenantId, threadId);
    // Opening the conversation reads the answers of the work it handed on (orchestration plan O2): off the bell.
    await answersSeen(env, caller.tenantId, threadId).catch((error: unknown) => console.error("answers seen failed", error instanceof Error ? error.message : error));
    const { results: projects } = await env.DB.prepare("SELECT id, name, repo, visibility, model_policy FROM projects WHERE tenant_id = ? AND status = 'active' ORDER BY name")
      .bind(caller.tenantId)
      .all();
    return json({
      thread: toThread(thread),
      messages: withOrigins(messages, answers),
      status,
      approvals,
      events,
      projects: projects.map((row) => ({ ...row, model_policy: undefined, modelPolicy: effectivePolicy(row as { visibility: string; model_policy: string | null }) })),
    });
  }

  if (!action && method === "PATCH") {
    const input = await body<{ title: string; projectId: string | null; model: { provider: string; model: string } | null }>(request);
    if (input.projectId !== undefined) {
      if (input.projectId !== null) {
        const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, input.projectId).first();
        if (!project) return json({ error: "Unbekanntes oder entferntes Projekt" }, 400);
      }
      if ((await threadStatus()).running) return json({ error: "Der Bereich lässt sich nicht wechseln, solange der Agent arbeitet." }, 409);
    }
    const router = await ModelRouter.load(env, caller.tenantId);
    if (input.model && !router.offers(input.model)) return json({ error: "Unbekanntes Modell" }, 400);
    // A private repository never goes to a provider that may evaluate it: refuse that choice instead of skipping it later.
    const projectId = input.projectId !== undefined ? input.projectId : thread.project_id;
    const target = projectId
      ? await env.DB.prepare("SELECT name, visibility, model_policy FROM projects WHERE tenant_id = ? AND id = ?")
          .bind(caller.tenantId, projectId)
          .first<{ name: string; visibility: string; model_policy: string | null }>()
      : null;
    const isPrivate = (target ? effectivePolicy(target) === "strict" : false) || (await threadStatus()).private === true;
    const currentModel = thread.model ? (JSON.parse(thread.model) as { provider: string; model: string }) : null;
    let model = input.model !== undefined ? input.model : currentModel;
    let notice: string | undefined;
    if (isPrivate && model && router.trainsOnData(model.provider)) {
      const label = router.catalog().providers.find((provider) => provider.id === model?.provider)?.label ?? model.provider;
      if (input.model) {
        return json({ error: `${label} darf Eingaben auswerten und ist für dieses Projekt gesperrt („${target?.name ?? projectId}“ hat die strenge Datenrichtlinie). Wähle ein Modell ohne Datenauswertung, z. B. Claude oder OpenAI, oder stelle die Richtlinie des Projekts auf „offen“.` }, 400);
      }
      // Switched to a private project with an evaluating model chosen: back to the automatic choice.
      model = null;
      notice = `${label} ist für dieses Projekt gesperrt (strenge Datenrichtlinie); der Chat nutzt wieder die automatische Modellwahl.`;
    }
    if (model && input.model) await router.warmUp(model);
    const modelChanged = input.model !== undefined || model !== currentModel;
    await env.DB.prepare(
      `/* tenant:parent */ UPDATE threads SET title = COALESCE(?, title), project_id = CASE WHEN ? THEN ? ELSE project_id END, model = CASE WHEN ? THEN ? ELSE model END, updated_at = unixepoch() WHERE id = ?`,
    )
      .bind(input.title?.slice(0, 120) ?? null, input.projectId !== undefined ? 1 : 0, input.projectId ?? null, modelChanged ? 1 : 0, model ? JSON.stringify(model) : null, threadId)
      .run();
    return json({ ...toThread((await loadThread(env, caller.tenantId, threadId)) ?? thread), ...(notice ? { notice } : {}) });
  }

  if (!action && method === "DELETE") {
    await stub.stop();
    // Proposals of a deleted conversation are withdrawn; nobody can approve them into a stopped agent.
    await env.DB.batch([
      env.DB.prepare("/* tenant:parent */ UPDATE threads SET archived = 1, updated_at = unixepoch() WHERE id = ?").bind(threadId),
      env.DB.prepare("UPDATE approvals SET status = 'rejected', decided_at = unixepoch() WHERE tenant_id = ? AND thread_id = ? AND status = 'pending'").bind(caller.tenantId, threadId),
    ]);
    await approvalSettled(env, caller.tenantId, threadId);
    return json({ ok: true });
  }

  if (action === "chat" && method === "POST") {
    const input = await body<{ text: string; spoken?: unknown; cutOff?: unknown }>(request);
    const text = input.text?.trim();
    if (!text) return json({ error: "Leere Nachricht" }, 400);
    const activeAgent = await env.DB.prepare("SELECT 1 FROM agents WHERE id = ? AND active = 1").bind(thread.agent_id).first();
    if (!activeAgent) return json({ error: "Der Agent dieser Unterhaltung ist deaktiviert." }, 409);
    // A machine works on this step right now: a run of the cloud in the same conversation would end it under its hands.
    if (thread.task_id && (await localJobRunning(env, caller.tenantId, threadId))) {
      return json({ error: "Hier arbeitet gerade ein Rechner; sein Lauf nimmt keine Nachrichten an. Frag den Entwickler in seinem eigenen Gespräch." }, 409);
    }
    // The first message names the thread.
    await env.DB.prepare("/* tenant:parent */ UPDATE threads SET title = COALESCE(title, ?), updated_at = unixepoch() WHERE id = ?")
      .bind(text.replace(/\s+/g, " ").slice(0, 80), threadId)
      .run();
    return json(
      await stub.chat({ tenantId: caller.tenantId, threadId, agentId: thread.agent_id, projectId: thread.project_id ?? "", taskId: thread.task_id ?? undefined, text: text.slice(0, 20_000), ...voiceTurn(input) }),
    );
  }

  if (action === "stop" && method === "POST") {
    await stub.stop();
    return json({ ok: true });
  }

  return null;
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;

  if (path === "/api/health") return json({ ok: true, env: env.API_ENV || "production" });
  // Browsers cannot send headers on a WebSocket: the ticket names its tenant's hub, and that hub checks the secret.
  if (path === "/api/live") {
    const ticket = readLiveTicket(url.searchParams.get("ticket"));
    if (!ticket) return new Response("Ticket ungültig oder abgelaufen", { status: 401 });
    const forwarded = new URL(request.url);
    forwarded.searchParams.set("ticket", ticket.secret);
    forwarded.searchParams.set("hub", ticket.hub);
    return env.HUB.get(ticket.hub).fetch(new Request(forwarded, request));
  }

  // GitHub sends the browser here after the app was installed (the app's Setup URL). No service token: the
  // signed, single-use state names the tenant, and GitHub itself is asked about the installation.
  if (path === "/api/github/setup" && method === "GET") {
    const result = await completeConnect(env, Number(url.searchParams.get("installation_id")), url.searchParams.get("state") ?? "");
    // Installing also signs the user in (request_oauth_on_install, ADR 0046): the code becomes the tenant's user access.
    const code = url.searchParams.get("code");
    if (!result.error && code) result.notice = [result.notice, await completeUserAuthorization(env, url.searchParams.get("state") ?? "", code)].filter(Boolean).join(" ");
    if (!result.returnTo) return json({ error: result.error }, 400);
    const target = new URL(result.returnTo);
    target.searchParams.set(result.error ? "error" : "notice", result.error ?? result.notice ?? "");
    return new Response(null, { status: 302, headers: { location: target.toString(), "cache-control": "no-store" } });
  }

  // Public, single-use device pairing. Its 256-bit code is short-lived and never grants API or repository access.
  if (path === "/api/nodes/enroll" && method === "POST") return handlePublicNodeEnroll(request, env);
  // Connecting a machine by approval in the browser: the machine asks and collects without a login (nodes/link.ts).
  if (path === "/api/nodes/link") return handlePublicNodeLinkStart(request, env);
  if (path === "/api/nodes/link/poll") return handlePublicNodeLinkPoll(request, env);
  // A machine asks whether its identities still count: the Office may have removed its workplace (nodes/routes.ts).
  if (path === "/api/nodes/state") return handlePublicNodeState(request, env);
  if (path === "/api/nodes/connect" && method === "GET" && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
    const nodeId = url.searchParams.get("nodeId") ?? "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nodeId)) return json({ error: "Node nicht gefunden." }, 404);
    const sessions = env.NODE_SESSIONS;
    if (!sessions) return json({ error: "Node-Verbindung ist nicht eingerichtet." }, 503);
    return sessions.get(nodeSessionName(nodeId)).fetch(request);
  }
  // The source archive of one node job (L1); its one-time token is the only authority.
  const nodeSource = path.match(/^\/api\/nodes\/jobs\/([0-9a-f-]{36})\/source$/i);
  if (nodeSource && method === "GET") return handlePublicNodeSource(request, env, nodeSource[1] ?? "");
  // The platform's models for a CLI in that job's container (D2): the same one-time token, only for the coder "platform".
  const nodeModel = path.match(/^\/api\/nodes\/jobs\/([0-9a-f-]{36})\/model(\/v1\/messages(?:\/count_tokens)?)$/i);
  if (nodeModel && method === "POST") return handleModelGateway(request, env, nodeModel[1] ?? "", nodeModel[2] ?? "");

  // GitHub's return after registering the platform's app (ADR 0046): public, the signed state is the proof.
  if (path === "/api/github/app/created" && method === "GET") return completeAppRegistration(env, url);

  // The platform as an MCP server for Claude Code and Claude Desktop (ADR 0058, B6): a device's own token is its authority.
  if (path === "/api/mcp") return handleMcp(request, env);
  // The vault for a CI job (ADR 0065): a read token is the authority for one project and one stage.
  if (path === "/api/variables/export") return handleVariablesExport(request, env);
  // The vault for the platform's deploy workflow (ADR 0072): the identity GitHub signs for the job is the authority.
  if (path === "/api/variables/workflow") return handleVariablesWorkflow(request, env);

  const caller = await authorize(request, env);
  if (!caller) return json({ error: "Nicht angemeldet" }, 401);
  // The devices that may use the MCP server; only the owner adds or revokes one, and a token is shown once.
  if (path === "/api/mcp/devices" || path.startsWith("/api/mcp/devices/")) {
    if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner verwaltet MCP-Geräte." }, 403);
    if (path === "/api/mcp/devices" && method === "GET") return json(await listMcpDevices(env, caller.tenantId));
    if (path === "/api/mcp/devices" && method === "POST") {
      const { name } = await body<{ name?: unknown }>(request);
      const created = await createMcpToken(env, caller, typeof name === "string" ? name : "");
      return "error" in created ? json(created, 400) : json(created, 201);
    }
    const device = path.match(/^\/api\/mcp\/devices\/([0-9a-f-]{36})$/);
    if (device && method === "DELETE") return (await revokeMcpToken(env, caller.tenantId, device[1] ?? "")) ? json({ ok: true }) : json({ error: "Gerät nicht gefunden." }, 404);
    return json({ error: "Nicht gefunden" }, 404);
  }
  const variables = await handleVariables(request, env, caller, path, url);
  if (variables) return variables;
  const plugins = await handlePlugins(request, env, caller, path);
  if (plugins) return plugins;
  const factory = await handleFactory(request, env, caller, path, url);
  if (factory) return factory;
  const githubApp = await handleGithubAppRoutes(request, env, caller, path, url.origin);
  if (githubApp) return githubApp;
  const inbox = await handleInbox(request, env, caller, path, url);
  if (inbox) return inbox;

  // Sign-in handoff portal → office (ADR 0039): issued for the signed-in person, redeemed once by the office server.
  if (path === "/api/auth/handoff" && method === "POST") {
    try {
      return json(await issueHandoff(env, caller, await body<{ canManage: boolean }>(request)), 201);
    } catch (error) {
      if (error instanceof HandoffError) return json({ error: error.message }, 400);
      throw error;
    }
  }
  if (path === "/api/auth/handoff/redeem" && method === "POST") {
    const identity = await redeemHandoff(env, (await body<{ ticket: string }>(request)).ticket);
    return identity ? json(identity) : json({ error: "Ticket ungültig oder abgelaufen" }, 400);
  }

  if (path === "/api/live-ticket" && method === "POST") {
    // The tenant's own hub, the one emit() and the delta buffer send to (ADR 0049).
    const secret = await env.HUB.get(hubObjectName(caller.tenantId)).issueTicket();
    return json({ ticket: liveTicket(caller.tenantId, secret) });
  }
  const voice = await handleVoice(request, env, caller, path);
  if (voice) return voice;
  const nodeLinks = await handleNodeLinks(request, env, caller, path);
  if (nodeLinks) return nodeLinks;
  const nodes = await handleNodes(request, env, caller, path);
  if (nodes) return nodes;

  if (path === "/api/office/state" && method === "GET") return json(await officeSnapshot(env, caller.tenantId));
  if (path === "/api/organization" || path.startsWith("/api/organization/")) {
    const managed = await handleOrganizationManagement(request, env, caller, path);
    if (managed) return managed;
    if (path === "/api/organization" && method === "GET") return json(await organizationCatalog(env));
  }

  const regression = await handleRegression(request, env, caller, path);
  if (regression) return regression;
  const retrieval = await handleRetrieval(request, env, caller, path);
  if (retrieval) return retrieval;
  const toolServers = await handleToolServers(request, env, caller, path);
  if (toolServers) return toolServers;
  const memory = await handleMemory(request, env, caller, path);
  if (memory) return memory;
  const knowledge = await handleKnowledge(request, env, caller, path);
  if (knowledge) return knowledge;

  if (path === "/api/usage/infra" && method === "GET") return json(await infraUsage(env, caller.tenantId));
  const quota = await handleQuota(request, env, caller, path);
  if (quota) return quota;
  const goal = await handleGoal(request, env, caller, path);
  if (goal) return goal;
  const notify = await handleNotify(request, env, caller, path);
  if (notify) return notify;

  const autopilot = await handleAutopilot(request, env, caller, path);
  if (autopilot) return autopilot;
  const usage = await handleUsage(request, env, caller, path);
  if (usage) return usage;

  const limits = await handleLimits(request, env, caller, path);
  if (limits) return limits;

  const seats = await handleSeats(request, env, caller, path);
  if (seats) return seats;

  const data = await handleData(request, env, caller, url, path);
  if (data) return data;

  const policies = await handlePolicies(request, env, caller, path);
  if (policies) return policies;

  // Skills installed by URL per agent and project (ADR 0068, O7a).
  const skills = await handleSkills(request, env, caller, path);
  if (skills) return skills;

  const initiatives = await handleInitiatives(request, env, caller, path);
  if (initiatives) return initiatives;

  // What is due now, per project and for the firm (flow-plan.md, K3); computed without a model.
  if (path === "/api/situation" && request.method === "GET") {
    const project = url.searchParams.get("project")?.trim().slice(0, 100) ?? "";
    return json(await situationOf(env, caller.tenantId, project));
  }

  // Answers of delegated conversations Ugur has not read yet, for the bell (orchestration plan O2).
  if (path === "/api/delegations/unread" && request.method === "GET") {
    return json(await unreadAnswers(env, caller.tenantId));
  }

  const sprints = await handleSprints(request, env, caller, path);
  if (sprints) return sprints;

  const keys = await handleKeys(request, env, caller, path);
  if (keys) return keys;
  const git = await handleGit(request, env, caller, path, new URL(request.url));
  if (git) return git;
  const environments = await handleEnvironments(request, env, caller, path);
  if (environments) return environments;
  const tasks = await handleTasks(request, env, caller, path);
  if (tasks) return tasks;

  const threads = await handleThreads(request, env, caller, path);
  if (threads) return threads;

  const settings = await handleAgentSettings(request, env, caller, path);
  if (settings) return settings;

  const configMatch = path.match(/^\/api\/agents\/([a-z0-9-]{1,40})\/config$/);
  if (configMatch && method === "GET") {
    const description = await describeAgent(env, caller.tenantId, configMatch[1] ?? "");
    if (!description) return json({ error: "Unbekannter Agent" }, 404);
    // What the role can do and has done (agents/profile.ts): skills, workflow steps, memory per project, latest runs.
    return json({ ...description, profile: await agentProfile(env, caller.tenantId, description.id) });
  }

  if (path === "/api/agents" && method === "GET") {
    // Everything the office view needs per agent: who it is, where it sits, what it did last.
    const { results } = await env.DB.prepare(
      `SELECT a.id, a.name, a.role, a.model_alias, a.daily_budget_usd, a.desk_x, a.desk_y,
              e.type AS last_event, e.ts AS last_event_at,
              (SELECT id FROM threads t WHERE t.tenant_id = ?1 AND t.agent_id = a.id AND t.archived = 0 ORDER BY t.updated_at DESC LIMIT 1) AS last_thread_id
         FROM agents a
         LEFT JOIN events e ON e.id = (SELECT x.id FROM events x WHERE x.tenant_id = ?1 AND x.agent_id = a.id ORDER BY x.id DESC LIMIT 1)
        WHERE a.active = 1 ORDER BY a.created_at`,
    )
      .bind(caller.tenantId)
      .all<Record<string, unknown>>();
    return json(
      results
        .filter((row) => AGENTS[String(row.id)])
        .map((row) => {
          const definition = AGENTS[String(row.id)];
          return {
            id: String(row.id),
            name: definition?.name ?? String(row.name),
            role: String(row.role),
            summary: definition?.summary ?? "",
            modelAlias: definition?.modelAlias ?? String(row.model_alias),
            dailyBudgetUsd: Number(row.daily_budget_usd),
            desk: { x: Number(row.desk_x ?? 0), y: Number(row.desk_y ?? 0) },
            lastEvent: row.last_event ? String(row.last_event) : null,
            lastEventAt: row.last_event_at ? Number(row.last_event_at) : null,
            lastThreadId: row.last_thread_id ? String(row.last_thread_id) : null,
          };
        }),
    );
  }

  const models = await handleModels(request, env, caller, path);
  if (models) return models;

  // One project, its name and summary, and its repositories (ADR 0064). Portfolio projects went into it.
  const projects = await handleProjects(request, env, caller, path);
  if (projects) return projects;

  if (path === "/api/events" && method === "GET") {
    return json(
      await recentEvents(env, {
        tenantId: caller.tenantId,
        sinceId: Number(url.searchParams.get("since") ?? 0) || undefined,
        beforeId: Number(url.searchParams.get("before") ?? 0) || undefined,
        threadId: url.searchParams.get("thread") ?? undefined,
        agentId: url.searchParams.get("agent") ?? undefined,
        seatId: url.searchParams.get("seat") ?? undefined,
        projectId: url.searchParams.get("project")?.slice(0, 80) || undefined,
        // Only what agents did: the timeline of the office leaves out machines coming and going.
        agentsOnly: url.searchParams.get("agents") === "1",
        limit: Number(url.searchParams.get("limit") ?? 150),
      }),
    );
  }

  if (path === "/api/approvals" && method === "GET") {
    return json(await pendingApprovals(env, caller.tenantId, url.searchParams.get("thread") ?? undefined));
  }

  const approvalMatch = path.match(new RegExp(`^/api/approvals/(${ID})$`));
  if (approvalMatch && method === "POST") {
    const { decision } = await body<{ decision: "approve" | "reject" }>(request);
    if (decision !== "approve" && decision !== "reject") return json({ error: "decision: approve | reject" }, 400);
    return decideApproval(env, caller, approvalMatch[1] ?? "", decision === "approve");
  }

  // The link behind the portal's "Connect GitHub" button.
  if (path === "/api/github/connect" && method === "POST") {
    const { returnTo } = await body<{ returnTo: string }>(request);
    try {
      return json({ url: await startConnect(env, caller.tenantId, String(returnTo ?? "")) });
    } catch (error) {
      if (error instanceof GithubAccessError) return json({ error: error.message }, error.status);
      throw error;
    }
  }

  // How the API reaches GitHub: GitHub App installations or the personal token (ADR 0031).
  if (path === "/api/github/status" && method === "GET") {
    try {
      return json(await githubStatus(env, caller.tenantId));
    } catch (error) {
      if (error instanceof GithubAccessError) return json({ error: error.message }, error.status);
      throw error;
    }
  }

  // Repositories GitHub shows to the app and the token, so the owner can pick which ones become projects.
  if (path === "/api/github/repositories" && method === "GET") {
    try {
      return json(await listRepositories(env, caller.tenantId));
    } catch (error) {
      return projectFailure(error);
    }
  }

  if (path === "/api/projects" && method === "POST") {
    const { repo } = await body<{ repo: string }>(request);
    try {
      const result = await registerProject(env, caller.tenantId, String(repo ?? "").trim());
      return json(result, result.created ? 201 : 200);
    } catch (error) {
      return projectFailure(error);
    }
  }

  // Preview URLs of a project's branches and pull requests (ADR 0036).
  const previewMatch = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})\/previews$/);
  if (previewMatch && method === "GET") {
    const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, previewMatch[1] ?? "").first();
    if (!project) return json({ error: "Projekt nicht gefunden" }, 404);
    return json({ available: Boolean(env.WORKSTATION && env.CF_WORKERS_SUBDOMAIN && env.AGENT_CF_PREVIEW_TOKEN), previews: await listPreviews(env, caller.tenantId, previewMatch[1] ?? "") });
  }

  const projectMatch = path.match(/^\/api\/projects\/([a-z0-9-]{1,40})$/);
  // The owner decides which providers may see a project's content (ADR 0033); null returns to the repository's default.
  if (projectMatch && method === "PATCH") {
    if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner darf die Datenrichtlinie eines Projekts ändern." }, 403);
    const { modelPolicy, coder, placement, profile, stage, versioning } = await body<{ modelPolicy: ModelPolicy | null; coder?: unknown; placement?: unknown; profile?: unknown; stage?: unknown; versioning?: unknown }>(request);
    // What kind of project it is and how far along (ADR 0058, B1); null clears a field, the planner then derives it.
    if (profile !== undefined || stage !== undefined || versioning !== undefined) {
      const change = checkProfileChange({ profile, stage, versioning });
      if ("error" in change) return json({ error: change.error }, 400);
      if (!(await setProjectProfile(env, caller.tenantId, projectMatch[1] ?? "", change))) return json({ error: "Projekt nicht gefunden" }, 404);
      await emit(env, { tenantId: caller.tenantId, projectId: projectMatch[1], type: "project_profile_changed", data: { ...change, by: caller.actor } });
      return json({ ok: true });
    }
    // Where the project's tickets are implemented (ADR 0055); null returns to local-first.
    if (placement !== undefined) {
      if (placement !== null && !PLACEMENTS.includes(placement as Placement)) return json({ error: `placement: ${PLACEMENTS.join(" | ")} | null` }, 400);
      if (!(await setProjectPlacement(env, caller.tenantId, projectMatch[1] ?? "", placement as Placement | null))) return json({ error: "Projekt nicht gefunden" }, 404);
      await emit(env, { tenantId: caller.tenantId, projectId: projectMatch[1], type: "project_policy_changed", data: { placement, by: caller.actor } });
      // A ticket that waited for a machine may go to the cloud now, or the other way round.
      await resumeWaitingSteps(env, caller.tenantId);
      return json({ ok: true });
    }
    if (coder !== undefined) {
      if (coder !== null && !isNodeCoder(coder)) return json({ error: `coder: ${NODE_CODERS.join(" | ")} | null` }, 400);
      if (!(await setProjectCoder(env, caller.tenantId, projectMatch[1] ?? "", coder))) return json({ error: "Projekt nicht gefunden" }, 404);
      await emit(env, { tenantId: caller.tenantId, projectId: projectMatch[1], type: "project_policy_changed", data: { coder, by: caller.actor } });
      return json({ ok: true });
    }
    if (modelPolicy !== null && !MODEL_POLICIES.includes(modelPolicy as ModelPolicy)) return json({ error: "modelPolicy: strict | open | null" }, 400);
    if (!(await setProjectPolicy(env, caller.tenantId, projectMatch[1] ?? "", modelPolicy ?? null))) return json({ error: "Projekt nicht gefunden" }, 404);
    await emit(env, { tenantId: caller.tenantId, projectId: projectMatch[1], type: "project_policy_changed", data: { modelPolicy: modelPolicy ?? null, by: caller.actor } });
    return json({ ok: true });
  }
  if (projectMatch && method === "DELETE") {
    try {
      return (await unregisterProject(env, caller.tenantId, projectMatch[1] ?? "")) ? json({ ok: true }) : json({ error: "Projekt nicht gefunden" }, 404);
    } catch (error) {
      return projectFailure(error);
    }
  }

  return json({ error: "Nicht gefunden" }, 404);
}

/**
 * The API on any host: Cloudflare (cloudflare/worker.ts) passes the platform it built from its bindings and the means
 * to keep work running after the response (the GitHub inbox, H1). A host without one runs that work detached, as a
 * Node process keeps it alive anyway.
 */
export default {
  async fetch(request: Request, env: Env, background?: BackgroundPort): Promise<Response> {
    // The GitHub App lives in the database (ADR 0046); loaded once a minute into this Env.
    await loadGithubApp(env);
    const url = new URL(request.url);
    if (url.pathname === "/webhooks/github") return handleGithubWebhook(request, env, background);
    // The manifest's schema is public, so editors can check .github/platform.json (ADR 0063).
    if (url.pathname === "/schemas/platform.json" && request.method === "GET") return platformSchema();
    if (!url.pathname.startsWith("/api/")) return json({ service: "uguroezdamar-api", env: env.API_ENV || "production" });
    try {
      const response = await handleApi(request, env, url);
      // A request that changed something may have ended a flow or picked a mode: the autopilot of that project looks
      // now (masterplan R2), after the answer, as the clock would within five minutes.
      if (request.method !== "GET") {
        const wake = wakeAutopilot(env);
        if (background?.waitUntil) background.waitUntil(wake);
        else void wake;
      }
      return response;
    } catch (error) {
      console.error("api error", error);
      return json({ error: error instanceof Error ? error.message : "Interner Fehler" }, 500);
    }
  },
};
