import { linkOrder } from "../work/order.ts";
import { AGENTS } from "../agents/registry.ts";
import { EFFORTS, loadAgentSettings, saveAgentSettings } from "../agents/settings.ts";
import { defineTool, z } from "../core/tool.ts";
import { emit } from "../events.ts";
import { loadMandate, markOrdered } from "../policy/mandate.ts";
import { isMode, MODES } from "../policy/mode.ts";
import { attachRepository, createRepository, detachRepository, isRepositoryRole, projectRepositories, registerProject, REPOSITORY_ROLES, unregisterProject } from "../projects/repositories.ts";
import type { Tool, ToolContext } from "./port.ts";

/**
 * What the Assistent does himself under the owner's mandate (ADR 0073): the projects and their repositories, the
 * mode of a project, and the team's waiting approvals. Only a conversation carries these tools, and only while the
 * mandate is on (runtime/thread-runtime.ts); the policy engine decides each call (policy/mandate.ts).
 */
export const PROJECT_MANAGE = "project_manage";
export const APPROVALS_DECIDE = "approvals_decide";

const ACTIONS = ["register", "create", "archive", "rename", "attach", "detach", "mode", "release"] as const;
const TICKET_ACTIONS = ["start", "quick", "retry", "cancel", "team", "accept"] as const;
export const TICKET_CONTROL = "ticket_control";
export const TEAM_SETTINGS = "team_settings";

/** A project by id or name, as the owner says it ("Albion Online"); only active ones. */
async function findProject(context: ToolContext, said: string | undefined): Promise<{ id: string; name: string }> {
  const wanted = said?.trim() || context.projectId;
  if (!wanted) throw new Error("Welches Projekt? Nenne project (ID oder Name aus projects_list).");
  const { results } = await context.env.DB.prepare("SELECT id, name FROM projects WHERE tenant_id = ? AND status = 'active'").bind(context.tenantId).all<{ id: string; name: string }>();
  const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const exact = results.filter((row) => row.id === wanted || plain(row.name) === plain(wanted) || plain(row.id) === plain(wanted));
  const found = exact.length ? exact : results.filter((row) => plain(row.name).includes(plain(wanted)) && plain(wanted).length >= 3);
  if (found.length === 1) return found[0]!;
  if (!found.length) throw new Error(`Kein aktives Projekt „${wanted}“. Vorhanden: ${results.map((row) => row.id).join(", ") || "keins"}.`);
  throw new Error(`„${wanted}“ passt auf mehrere Projekte: ${found.map((row) => row.id).join(", ")}. Frag Ugur, welches.`);
}

const actor = (context: ToolContext) => `agent:${context.agentId}`;

const manageProject = defineTool({
  name: PROJECT_MANAGE,
  description:
    "Verwaltet Projekte in Ugurs Auftrag: register (repo wird Projekt, auch wieder aufnehmen), create (neues Repository name), archive (Projekt aus der Liste, GitHub bleibt), rename (name, summary), attach/detach (weiteres repo, role), mode (off, guided, autonomous), release (Pull Request dev → main; name = Titel, summary = Text).",
  input: z.object({
    action: z.enum(ACTIONS),
    project: z.string().max(100).optional().describe("ID oder Name; leer = Projekt des Gesprächs"),
    repo: z.string().max(140).optional().describe("owner/name"),
    name: z.string().max(100).optional(),
    summary: z.string().max(500).optional(),
    role: z.enum(REPOSITORY_ROLES).optional(),
    mode: z.enum(MODES).optional(),
    private: z.boolean().optional().describe("create: Standard true"),
  }),
  requiresApproval: true,
  check(args) {
    if ((args.action === "register" || args.action === "attach" || args.action === "detach") && !args.repo) return 'Argument "repo" fehlt (owner/name).';
    if (args.action === "create" && !args.name) return 'Argument "name" fehlt (Name des Repositories, ohne Besitzer).';
    if (args.action === "rename" && !args.name && args.summary === undefined) return "rename braucht name oder summary.";
    if (args.action === "mode" && !isMode(args.mode)) return `Argument "mode": erlaubt ist ${MODES.join(", ")}.`;
    return null;
  },
  async run(args, context) {
    const { env, tenantId } = context;
    switch (args.action) {
      case "register": {
        const done = await registerProject(env, tenantId, args.repo ?? "");
        await emit(env, { tenantId, projectId: done.id, type: "project_changed", data: { fields: ["status"], registered: args.repo, by: actor(context) } });
        return { ok: true, projectId: done.id, created: done.created };
      }
      case "create":
        return { ok: true, ...(await createRepository(env, tenantId, { name: args.name ?? "", description: args.summary, private: args.private !== false })) };
      case "archive": {
        const project = await findProject(context, args.project);
        if (!(await unregisterProject(env, tenantId, project.id))) return { error: "Das Projekt ist schon aus der Liste." };
        await emit(env, { tenantId, projectId: project.id, type: "project_changed", data: { fields: ["status"], archived: true, by: actor(context) } });
        return { ok: true, archived: project.id, note: "Aus der Projektliste genommen; das Repository bei GitHub und der Verlauf bleiben. Mit register kommt es zurück." };
      }
      case "rename": {
        const project = await findProject(context, args.project);
        const changes: Record<string, string | null> = {};
        if (args.name) {
          if (args.name.trim().length < 2 || args.name.trim().length > 80) return { error: "Der Name braucht 2 bis 80 Zeichen." };
          changes.name = args.name.trim();
        }
        if (args.summary !== undefined) changes.summary = args.summary.trim() || null;
        await env.DB.prepare(`UPDATE projects SET ${Object.keys(changes).map((column) => `${column} = ?`).join(", ")} WHERE tenant_id = ? AND id = ? AND status = 'active'`)
          .bind(...Object.values(changes), tenantId, project.id)
          .run();
        await emit(env, { tenantId, projectId: project.id, type: "project_changed", data: { fields: Object.keys(changes), by: actor(context) } });
        return { ok: true, projectId: project.id, ...changes };
      }
      case "attach": {
        const project = await findProject(context, args.project);
        const done = await attachRepository(env, tenantId, project.id, { repo: args.repo ?? "", role: isRepositoryRole(args.role) ? args.role : null, actor: actor(context) });
        if (done.created) await emit(env, { tenantId, projectId: project.id, type: "project_repositories_changed", data: { attached: args.repo, primary: done.primary, by: actor(context) } });
        return { ok: true, projectId: project.id, repo: args.repo, primary: done.primary, created: done.created };
      }
      case "detach": {
        const project = await findProject(context, args.project);
        const linked = (await projectRepositories(env, tenantId, project.id)).get(project.id) ?? [];
        const entry = linked.find((row) => row.repo.toLowerCase() === (args.repo ?? "").trim().toLowerCase());
        if (!entry) return { error: `„${args.repo}“ gehört nicht zu ${project.id}. Verbunden: ${linked.map((row) => row.repo).join(", ") || "nichts"}.` };
        const done = await detachRepository(env, tenantId, project.id, entry.id);
        await emit(env, { tenantId, projectId: project.id, type: "project_repositories_changed", data: { detached: done.repo, by: actor(context) } });
        return { ok: true, projectId: project.id, detached: done.repo };
      }
      case "mode": {
        const project = await findProject(context, args.project);
        // Loaded here, not at the top: work/mode.ts reaches the workflow engine, which imports the tool registry.
        const { setMode } = await import("../work/mode.ts");
        const done = await setMode(env, { actor: actor(context), tenantId, scopes: ["organization:write", "github:write"], name: "Assistent" }, project.id, args.mode!);
        if (!done) return { error: "Die Autonomie wurde gerade anders geändert. Versuch es noch einmal." };
        return { ok: true, projectId: project.id, mode: done.mode, autonomy: done.autonomy, merged: done.merged, waiting: done.waiting };
      }
      case "release": {
        const project = await findProject(context, args.project);
        const row = await env.DB.prepare("SELECT repo, write_mode FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, project.id).first<{ repo: string | null; write_mode: string | null }>();
        if (!row?.repo) return { error: `${project.id} hat kein Repository.` };
        if (row.write_mode !== "dev-first") return { error: `${project.id} arbeitet ohne dev-Zweig: Jeder Merge geht dort direkt auf den Standardbranch, einen Release-Pull-Request gibt es nicht.` };
        // The same tool the team uses, in the project that was named: one way to open a pull request (tools/github.ts).
        const { toolByName } = await import("./registry.ts");
        const day = new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
        const pull = await toolByName("repo_open_pull_request")!.run(
          { branch: "dev", title: args.name?.trim() || `Release ${day}`, body: args.summary?.trim() || "Release dev → main, von Ugur im Gespräch beauftragt." },
          { ...context, projectId: project.id, repo: row.repo, taskId: undefined },
        );
        return { ok: true, projectId: project.id, pullRequest: pull, note: "Geöffnet, nicht gemergt: Den Merge nach main und damit die Auslieferung macht Ugur." };
      }
    }
  },
});

/** A ticket by its key (UGR-42) or id. */
async function findTicket(context: ToolContext, said: string): Promise<string> {
  const wanted = said.trim();
  const { findTaskIdByKey } = await import("../trace/keys.ts");
  const id = /^[0-9a-f-]{36}$/.test(wanted) ? wanted : await findTaskIdByKey(context.env, context.tenantId, wanted);
  const row = id ? await context.env.DB.prepare("SELECT id FROM tasks WHERE tenant_id = ? AND id = ?").bind(context.tenantId, id).first<{ id: string }>() : null;
  if (!row) throw new Error(`Kein Ticket „${wanted}“. Nenne den Schlüssel (UGR-42) aus situation oder team_status.`);
  return row.id;
}

const controlTicket = defineTool({
  name: TICKET_CONTROL,
  description:
    "Steuert ein Ticket in Ugurs Auftrag: start (Team übernimmt), quick (Schnellauftrag), retry (gescheiterten Ablauf wiederholen), cancel (Ablauf abbrechen), team (Schnellauftrag ans Team), accept (abnehmen: mergt den Pull Request).",
  input: z.object({ action: z.enum(TICKET_ACTIONS), ticket: z.string().min(2).max(64).describe("UGR-42 oder ID") }),
  requiresApproval: true,
  async run(args, context) {
    const taskId = await findTicket(context, args.ticket);
    // Loaded here: the workflow engine imports the tool registry.
    const flow = await import("../workflow/engine.ts");
    const caller = { actor: actor(context), tenantId: context.tenantId, scopes: ["organization:write", "github:write"], name: "Assistent" };
    try {
      if (args.action === "accept") {
        // The contract holds for the Assistent as for the platform (H5b): only Ugur's own click accepts what is not shown.
        const { claimsGap, claimsOf } = await import("../work/claims.ts");
        const gap = claimsGap(await claimsOf(context.env.DB, context.tenantId, taskId));
        if (gap) return { ok: false, merged: false, problem: `${gap} Sag Ugur, welche das sind: Er nimmt das Ticket im Office selbst ab, oder es geht mit retry zurück an das Team.` };
        const done = await flow.completeDelivery(context.env, { ...caller, actor: `${caller.actor} im Auftrag des Owners` }, taskId);
        return done.merged ? { ok: true, merged: true } : { ok: false, merged: false, problem: done.note ?? "Nicht gemergt." };
      }
      if (args.action === "retry") await flow.retryDelivery(context.env, caller, taskId);
      else if (args.action === "cancel") await flow.cancelDelivery(context.env, caller, taskId);
      else if (args.action === "team") await flow.escalateToTeam(context.env, caller, taskId);
      else {
        // Marked before it starts, so the first step is already placed and decided at the ticket's level.
        if (context.ownerOrder) await markOrdered(context.env.DB, context.tenantId, taskId);
        await linkOrder(context.env.DB, context.tenantId, taskId, context.orderId);
        await flow.startDelivery(context.env, caller, taskId, args.action === "quick" ? "quick" : "delivery");
      }
      return { ok: true, ticket: args.ticket, action: args.action };
    } catch (error) {
      if (error instanceof flow.WorkflowError) return { error: error.message };
      throw error;
    }
  },
});

/** An agent by id or by the name the owner says ("der Entwickler", "QA"). */
function findAgent(said: string): string {
  const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "");
  const wanted = plain(said);
  const all = Object.values(AGENTS);
  const exact = all.filter((agent) => plain(agent.id) === wanted || plain(agent.name) === wanted);
  const found = exact.length ? exact : all.filter((agent) => wanted.length >= 3 && (plain(agent.name).includes(wanted) || plain(agent.id).includes(wanted)));
  if (found.length === 1) return found[0]!.id;
  throw new Error(`${found.length ? "Mehrere" : "Kein"} Mitarbeiter für „${said}“. Es gibt: ${all.map((agent) => `${agent.id} (${agent.name})`).join(", ")}.`);
}

const teamSettings = defineTool({
  name: TEAM_SETTINGS,
  description: "Einstellungen eines Mitarbeiters in Ugurs Auftrag: get liest sie, set ändert nur die genannten Felder (leer lassen = unverändert; default: true setzt alles auf die Vorgabe zurück).",
  input: z.object({
    action: z.enum(["get", "set"]),
    agent: z.string().min(2).max(60).describe("ID oder Name"),
    model: z.string().max(120).optional().describe("anbieter/modell"),
    effort: z.enum(EFFORTS).optional(),
    maxSteps: z.coerce.number().int().optional(),
    dailyBudgetUsd: z.coerce.number().optional(),
    default: z.boolean().optional(),
  }),
  requiresApproval: true,
  check(args) {
    if (args.action === "set" && !args.default && args.model === undefined && args.effort === undefined && args.maxSteps === undefined && args.dailyBudgetUsd === undefined) return "set braucht mindestens ein Feld: model, effort, maxSteps, dailyBudgetUsd oder default.";
    if (args.model !== undefined && !/^[^/\s]+\/\S+$/.test(args.model)) return 'Argument "model": anbieter/modell.';
    return null;
  },
  async run(args, context) {
    const agentId = findAgent(args.agent);
    const current = await loadAgentSettings(context.env, context.tenantId, agentId);
    const view = (settings: typeof current) => ({ agent: agentId, model: settings.model ? `${settings.model.provider}/${settings.model.model}` : null, effort: settings.effort, maxSteps: settings.maxSteps, dailyBudgetUsd: settings.dailyBudgetUsd, note: "null = Vorgabe der Rolle" });
    if (args.action === "get") return view(current);
    const [provider = "", ...rest] = (args.model ?? "").split("/");
    const saved = await saveAgentSettings(context.env, { actor: actor(context), tenantId: context.tenantId, scopes: ["organization:write"], name: "Assistent" }, agentId, {
      model: args.default ? null : args.model !== undefined ? { provider, model: rest.join("/") } : current.model,
      effort: args.default ? null : (args.effort ?? current.effort),
      maxSteps: args.default ? null : (args.maxSteps ?? current.maxSteps),
      dailyBudgetUsd: args.default ? null : (args.dailyBudgetUsd ?? current.dailyBudgetUsd),
      version: current.version,
    });
    if ("error" in saved) return { error: saved.error };
    return { ok: true, ...view(saved.settings) };
  },
});

const decideApprovals = defineTool({
  name: APPROVALS_DECIDE,
  description: "Wartende Freigaben des Teams: list zeigt sie, approve oder reject entscheidet sie nach Ugurs Wort (ids leer = alle).",
  input: z.object({
    decision: z.enum(["list", "approve", "reject"]),
    ids: z.array(z.string().max(64)).max(50).optional().describe("aus list"),
  }),
  async run(args, context) {
    if (!context.threadId || context.taskId) return { error: "Freigaben entscheidet Ugur; das geht nur im Gespräch mit ihm." };
    if (!(await loadMandate(context.env.DB, context.tenantId)).enabled) return { error: "Ugur hat dir keine Vollmacht gegeben; er entscheidet im Office." };
    // The Assistent's own cards stay with the owner's click: a run does not answer the question it asked itself.
    const { results } = await context.env.DB.prepare(
      `SELECT id, agent_id, action, summary, risk, details FROM approvals
        WHERE tenant_id = ? AND status = 'pending' AND (expires_at IS NULL OR expires_at > unixepoch()) AND (thread_id IS NULL OR thread_id != ?)
        ORDER BY created_at LIMIT 50`,
    )
      .bind(context.tenantId, context.threadId)
      .all<{ id: string; agent_id: string; action: string; summary: string | null; risk: string | null; details: string }>();
    const open = results.map((row) => ({ id: row.id, agent: row.agent_id, action: row.action, summary: row.summary, risk: row.risk, project: (JSON.parse(row.details) as { projectId?: string }).projectId ?? null }));
    if (args.decision === "list") return { count: open.length, approvals: open };
    const chosen = args.ids?.length ? open.filter((row) => args.ids!.includes(row.id)) : open;
    if (!chosen.length) return { error: open.length ? "Keine dieser Freigaben wartet. Lies sie mit list." : "Es wartet keine Freigabe." };
    const { decideApproval } = await import("../approval-decision.ts");
    const caller = { actor: `${actor(context)} im Auftrag des Owners`, tenantId: context.tenantId, scopes: ["organization:write", "github:write"], name: "Assistent" };
    const decided = [];
    for (const row of chosen) {
      const result = await decideApproval(context.env, caller, row.id, args.decision === "approve");
      decided.push({ id: row.id, summary: row.summary, ...(result.status === 200 ? { ok: result.approved ? result.ok : true, ...(result.approved && !result.ok ? { problem: result.outcome.slice(0, 300) } : {}) } : { ok: false, problem: result.error }) });
    }
    return { decision: args.decision, decided };
  },
});

export const authorityTools: Tool[] = [manageProject, controlTicket, teamSettings, decideApprovals];
