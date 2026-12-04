import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { reaches } from "../policy/catalog.ts";
import { loadProjectPolicy, saveProjectPolicy } from "../policy/engine.ts";
import { autopilotLog, listAutopilot, runAutopilot, saveAutopilot } from "./autopilot.ts";

/**
 * The autopilot over HTTP (ADR 0067):
 * - GET  /api/autopilot                every active project: switched on or off, pause, last note and recent steps
 * - PUT  /api/projects/:id/autopilot   switch on or off, grace period, initiatives per day (owner: organization:write)
 * - POST /api/autopilot/run            one tick now, for all projects or `projectId` (owner)
 */
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

const GRACE = { min: 0, max: 7 * 24 * 60 };
const PER_DAY = { min: 0, max: 10 };

async function view(env: Env, tenantId: string) {
  const [settings, projects] = await Promise.all([
    listAutopilot(env, tenantId),
    env.DB.prepare("SELECT id, name FROM projects WHERE tenant_id = ? AND status = 'active' ORDER BY name").bind(tenantId).all<{ id: string; name: string }>(),
  ]);
  return Promise.all(
    projects.results.map(async (project) => {
      const own = settings.find((entry) => entry.projectId === project.id);
      return {
        projectId: project.id,
        name: project.name,
        enabled: own?.enabled ?? false,
        graceMinutes: own?.graceMinutes ?? 30,
        initiativesPerDay: own?.initiativesPerDay ?? 2,
        pausedAt: own?.pausedAt ?? null,
        pausedReason: own?.pausedReason ?? null,
        lastNote: own?.lastNote ?? null,
        lastTickAt: own?.lastTickAt ?? null,
        log: own ? await autopilotLog(env, tenantId, project.id, 10) : [],
      };
    }),
  );
}

export async function handleAutopilot(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path === "/api/autopilot" && request.method === "GET") return json({ projects: await view(env, caller.tenantId) });

  if (path === "/api/autopilot/run" && request.method === "POST") {
    if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner startet den Autopiloten von Hand." }, 403);
    const input = (await request.json().catch(() => ({}))) as { projectId?: unknown };
    const projectId = typeof input.projectId === "string" ? input.projectId : "";
    return json({ results: await runAutopilot(env, { tenantId: caller.tenantId, projectId }) });
  }

  const match = path.match(/^\/api\/projects\/([a-z0-9-]{1,60})\/autopilot$/);
  if (!match || request.method !== "PUT") return null;
  if (!caller.scopes.includes("organization:write")) return json({ error: "Nur der Owner schaltet den Autopiloten." }, 403);
  const projectId = match[1] ?? "";
  const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(caller.tenantId, projectId).first();
  if (!project) return json({ error: "Projekt nicht gefunden." }, 404);
  const input = (await request.json().catch(() => ({}))) as { enabled?: unknown; graceMinutes?: unknown; initiativesPerDay?: unknown };
  const whole = (value: unknown, range: { min: number; max: number }) => (Number.isInteger(value) && (value as number) >= range.min && (value as number) <= range.max ? (value as number) : undefined);
  if (input.enabled !== undefined && typeof input.enabled !== "boolean") return json({ error: "enabled muss true oder false sein." }, 400);
  const graceMinutes = whole(input.graceMinutes, GRACE);
  if (input.graceMinutes !== undefined && graceMinutes === undefined) return json({ error: `graceMinutes: ganze Minuten von ${GRACE.min} bis ${GRACE.max}.` }, 400);
  const initiativesPerDay = whole(input.initiativesPerDay, PER_DAY);
  if (input.initiativesPerDay !== undefined && initiativesPerDay === undefined) return json({ error: `initiativesPerDay: ${PER_DAY.min} bis ${PER_DAY.max}.` }, 400);

  // The autopilot takes Ugur's decisions, not the policy's: below "high" every commit and pull request would still wait.
  if (input.enabled === true) {
    const policy = await loadProjectPolicy(env.DB, caller.tenantId, projectId);
    if (!reaches(policy.level, "high")) await saveProjectPolicy(env.DB, caller.tenantId, projectId, "high", policy.version, caller.actor);
  }
  const settings = await saveAutopilot(
    env,
    caller.tenantId,
    projectId,
    {
      ...(typeof input.enabled === "boolean" ? { enabled: input.enabled } : {}),
      ...(graceMinutes !== undefined ? { graceMinutes } : {}),
      ...(initiativesPerDay !== undefined ? { initiativesPerDay } : {}),
    },
    caller.actor,
  );
  await emit(env, { tenantId: caller.tenantId, projectId, type: "autopilot", data: { move: settings.enabled ? "on" : "off", outcome: "done", detail: `von ${caller.name ?? caller.actor}` } });
  return json({ autopilot: settings, autonomy: (await loadProjectPolicy(env.DB, caller.tenantId, projectId)).level });
}
