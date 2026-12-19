import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { AGENTS } from "../agents/registry.ts";
import { AUTOMATIONS, AUTONOMY_LEVELS, CLASSES, classesOf, DEFAULT_AUTONOMY } from "./catalog.ts";
import { modeOf, ownerMerges } from "./mode.ts";
import { ASSISTANT, ASSISTANT_TOOLS, DEFAULT_MANDATE, mandateActs, isMandateClass, loadMandate, MANDATE_CLASSES, saveMandate } from "./mandate.ts";
import { isAutonomyLevel, listAgentLimits, listProjectPolicies, POLICY_VERSION, saveAgentLimit, saveProjectPolicy } from "./engine.ts";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * The policy engine over HTTP (ADR 0040, P2):
 * - GET  /api/policies                 catalog, levels, every project's level, what each agent can do and its limits
 * - PUT  /api/projects/:id/policy      set a project's level (owner: organization:write), with version check
 * - PUT  /api/agents/:id/policy        limit one agent, in every project or in one; level null removes the limit
 * - GET  /api/mandate                  the owner's mandate for the Assistent (ADR 0073) and what it can cover
 * - PUT  /api/mandate                  switch it and choose its classes (owner: organization:write), with version check
 * - GET  /api/policy/decisions         the log of decisions about writing actions, newest first
 */
export async function handlePolicies(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path === "/api/policies" && request.method === "GET") {
    // The mode of each project (mode.ts): what its level and the autopilot's switch say together.
    const [policies, pilots, repos] = await Promise.all([
      listProjectPolicies(env.DB, caller.tenantId),
      env.DB.prepare("SELECT project_id FROM project_autopilot WHERE tenant_id = ? AND enabled = 1").bind(caller.tenantId).all<{ project_id: string }>(),
      env.DB.prepare("SELECT id, repo FROM projects WHERE tenant_id = ? AND status = 'active'").bind(caller.tenantId).all<{ id: string; repo: string | null }>(),
    ]);
    const on = new Set(pilots.results.map((row) => row.project_id));
    const repoOf = new Map(repos.results.map((row) => [row.id, row.repo]));
    return json({
      version: POLICY_VERSION,
      levels: AUTONOMY_LEVELS,
      defaultLevel: DEFAULT_AUTONOMY,
      classes: Object.entries(CLASSES).map(([id, rule]) => ({ id, label: rule.label, levels: rule.levels, hard: Boolean(rule.hard), frame: rule.frame ?? null, framed: Boolean(rule.framed) })),
      // What the platform does by itself from a level on: shown beside the classes, decided by the same level.
      automations: Object.entries(AUTOMATIONS).map(([id, rule]) => ({ id, ...rule })),
      projects: policies.map((policy) => ({ ...policy, mode: modeOf(on.has(policy.projectId), policy.level), ownerMerges: ownerMerges(repoOf.get(policy.projectId), env.DEFAULT_REPO) })),
      // What each agent can do at all follows from its tools; the classes it never reaches are not its business.
      // The Assistent carries project_manage only in conversations under the mandate (ADR 0073); it is still what he can do.
      agents: Object.values(AGENTS).map((agent) => ({ id: agent.id, classes: classesOf(agent.id === ASSISTANT ? [...agent.tools, ...ASSISTANT_TOOLS] : agent.tools) })),
      limits: await listAgentLimits(env.DB, caller.tenantId),
    });
  }

  if (path === "/api/mandate" && request.method === "GET") {
    return json({ ...(await loadMandate(env.DB, caller.tenantId)), recent: await mandateActs(env.DB, caller.tenantId), agent: ASSISTANT, defaults: DEFAULT_MANDATE, available: MANDATE_CLASSES.map((id) => ({ id, label: CLASSES[id].label, hard: Boolean(CLASSES[id].hard), hasTool: classesOf([...AGENTS[ASSISTANT]!.tools, ...ASSISTANT_TOOLS]).includes(id) })) });
  }
  if (path === "/api/mandate" && request.method === "PUT") {
    if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner erteilt oder ändert die Vollmacht." }, 403);
    const input = (await request.json().catch(() => ({}))) as { enabled?: unknown; classes?: unknown; inherit?: unknown; verify?: unknown; version?: unknown };
    if (typeof input.enabled !== "boolean") return json({ error: "enabled: true oder false" }, 400);
    if (!Array.isArray(input.classes) || !input.classes.every(isMandateClass)) return json({ error: `classes: eine Auswahl aus ${MANDATE_CLASSES.join(", ")}` }, 400);
    const version = Number(input.version ?? 0);
    if (!Number.isInteger(version) || version < 0) return json({ error: "Ungültige Version." }, 400);
    const saved = await saveMandate(env.DB, caller.tenantId, { enabled: input.enabled, classes: input.classes, ...(typeof input.inherit === "boolean" ? { inherit: input.inherit } : {}), ...(typeof input.verify === "boolean" ? { verify: input.verify } : {}) }, version, caller.actor);
    if (!saved) return json({ error: "Die Vollmacht wurde gerade anders geändert. Bitte neu laden." }, 409);
    await emit(env, { tenantId: caller.tenantId, agentId: ASSISTANT, type: "project_policy_changed", data: { mandate: saved.enabled, classes: saved.classes, inherit: saved.inherit, verify: saved.verify, by: caller.actor } });
    return json(saved);
  }

  const limit = path.match(/^\/api\/agents\/([a-z0-9-]{1,60})\/policy$/);
  if (limit && request.method === "PUT") {
    if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner legt die Grenzen eines Mitarbeiters fest." }, 403);
    const agentId = limit[1] ?? "";
    if (!AGENTS[agentId]) return json({ error: "Agent nicht gefunden." }, 404);
    const input = (await request.json().catch(() => ({}))) as { projectId?: unknown; level?: unknown; version?: unknown };
    const level = input.level === null ? null : isAutonomyLevel(input.level) ? input.level : undefined;
    if (level === undefined) return json({ error: `Die Grenze muss eine von ${AUTONOMY_LEVELS.join(", ")} sein, oder null für keine.` }, 400);
    const version = Number(input.version ?? 0);
    if (!Number.isInteger(version) || version < 0) return json({ error: "Ungültige Version." }, 400);
    const projectId = typeof input.projectId === "string" && input.projectId ? input.projectId : null;
    if (projectId && !(await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first())) return json({ error: "Projekt nicht gefunden." }, 404);
    if (!(await saveAgentLimit(env.DB, caller.tenantId, agentId, projectId, level, version, caller.actor))) return json({ error: "Die Grenze wurde gerade anders geändert. Bitte neu laden." }, 409);
    await emit(env, { tenantId: caller.tenantId, agentId, ...(projectId ? { projectId } : {}), type: "project_policy_changed", data: { limit: level, agent: agentId, by: caller.actor } });
    return json({ limits: await listAgentLimits(env.DB, caller.tenantId, agentId) });
  }

  const match = path.match(/^\/api\/projects\/([a-z0-9-]{1,60})\/policy$/);
  if (match && request.method === "PUT") {
    if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner legt die Autonomie eines Projekts fest." }, 403);
    const projectId = match[1] ?? "";
    const input = (await request.json().catch(() => ({}))) as { level?: unknown; version?: unknown };
    if (!isAutonomyLevel(input.level)) return json({ error: `Autonomie muss eine von ${AUTONOMY_LEVELS.join(", ")} sein.` }, 400);
    const version = Number(input.version ?? 0);
    if (!Number.isInteger(version) || version < 0) return json({ error: "Ungültige Version." }, 400);
    const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first();
    if (!project) return json({ error: "Projekt nicht gefunden." }, 404);
    const saved = await saveProjectPolicy(env.DB, caller.tenantId, projectId, input.level, version, caller.actor);
    if (!saved) return json({ error: "Die Autonomie wurde gerade anders geändert. Bitte neu laden." }, 409);
    await emit(env, { tenantId: caller.tenantId, projectId, type: "project_policy_changed", data: { autonomy: saved.level, version: saved.version, by: caller.actor } });
    return json(saved);
  }

  if (path === "/api/policy/decisions" && request.method === "GET") {
    const params = new URL(request.url).searchParams;
    const projectId = params.get("project");
    const limit = Math.min(Math.max(Number(params.get("limit") ?? 50) || 50, 1), 200);
    const { results } = await env.DB.prepare(
      `SELECT id, run_id AS runId, thread_id AS threadId, agent_id AS agentId, project_id AS projectId, tool, action_class AS actionClass, level,
              decision, reason, detail, policy_version AS policyVersion, approval_id AS approvalId, ts
         FROM policy_decisions WHERE tenant_id = ? AND (? IS NULL OR project_id = ?) ORDER BY ts DESC, id DESC LIMIT ?`,
    )
      .bind(caller.tenantId, projectId, projectId, limit)
      .all();
    return json(results);
  }

  return null;
}
