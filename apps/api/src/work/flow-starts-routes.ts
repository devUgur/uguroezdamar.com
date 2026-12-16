import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { flowProjects, flowSwitches, idsIn, SELF_STARTING, switchedOn } from "./flow-starts.ts";

/**
 * The flows that start by themselves, over HTTP (efficiency plan E18, ADR 0081):
 * - GET /api/flow-starts                    every active project: each flow, whether it is on, and its last report
 * - PUT /api/projects/:id/flow-starts/:flow { enabled: true | false | null } (owner; null: the flow's own default)
 */
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function view(env: Env, tenantId: string) {
  const [projects, switches, last] = await Promise.all([
    flowProjects(env, tenantId),
    flowSwitches(env, tenantId),
    env.DB.prepare(
      `SELECT f.project_id, f.flow, f.created_at, f.report, f.tickets, f.task_id, t.title, t.status FROM flow_starts f
         LEFT JOIN tasks t ON t.tenant_id = f.tenant_id AND t.id = f.task_id
        WHERE f.tenant_id = ? AND f.created_at = (SELECT MAX(x.created_at) FROM flow_starts x WHERE x.tenant_id = f.tenant_id AND x.project_id = f.project_id AND x.flow = f.flow)`,
    ).bind(tenantId).all<{ project_id: string; flow: string; created_at: number; report: string | null; tickets: string | null; task_id: string | null; title: string | null; status: string | null }>(),
  ]);
  return projects.map((project) => ({
    projectId: project.id,
    name: project.name,
    flows: SELF_STARTING.map((flow) => {
      const row = last.results.find((entry) => entry.project_id === project.id && entry.flow === flow.kind);
      return {
        flow: flow.kind,
        label: flow.label,
        event: flow.start.event,
        everyDays: flow.start.everyDays,
        maxPerDay: flow.start.maxPerDay,
        default: flow.start.switch,
        /** The owner's own switch; null: the default applies. */
        choice: switches.get(`${project.id}:${flow.kind}`) ?? null,
        enabled: switchedOn(flow, project, switches),
        last: row ? { at: Number(row.created_at), taskId: row.task_id, title: row.title, status: row.status, report: row.report, tickets: idsIn(row.tickets).length } : null,
      };
    }),
  }));
}

export async function handleFlowStarts(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path === "/api/flow-starts" && request.method === "GET") return json({ projects: await view(env, caller.tenantId) });
  const match = path.match(/^\/api\/projects\/([a-z0-9-]{1,60})\/flow-starts\/([a-z-]{1,40})$/);
  if (!match || request.method !== "PUT") return null;
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner schaltet Abläufe." }, 403);
  const [, projectId = "", flow = ""] = match;
  if (!SELF_STARTING.some((entry) => entry.kind === flow)) return json({ error: "Diesen Ablauf gibt es nicht, oder er startet nicht von selbst." }, 404);
  const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first();
  if (!project) return json({ error: "Projekt nicht gefunden." }, 404);
  const enabled = ((await request.json().catch(() => ({}))) as { enabled?: unknown }).enabled;
  if (enabled === null) {
    await env.DB.prepare("DELETE FROM flow_switches WHERE tenant_id = ? AND project_id = ? AND flow = ?").bind(caller.tenantId, projectId, flow).run();
  } else if (typeof enabled === "boolean") {
    await env.DB.prepare(
      `INSERT INTO flow_switches (tenant_id, project_id, flow, enabled, updated_by) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, project_id, flow) DO UPDATE SET enabled = excluded.enabled, updated_by = excluded.updated_by, updated_at = unixepoch()`,
    ).bind(caller.tenantId, projectId, flow, enabled ? 1 : 0, caller.actor).run();
  } else {
    return json({ error: "enabled muss true, false oder null sein." }, 400);
  }
  return json({ project: (await view(env, caller.tenantId)).find((entry) => entry.projectId === projectId) });
}
