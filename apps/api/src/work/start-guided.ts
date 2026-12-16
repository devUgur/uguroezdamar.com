import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { MODE_LABEL, MODE_LEVEL } from "../policy/mode.ts";
import { requestWake } from "./wake.ts";

/** Who set the mode of a project registered anew. */
const NEW_PROJECT_ACTOR = "platform";

/**
 * A project registered anew starts guided (ADR 0083): the autopilot takes the next step, the team works up to the pull
 * request, Ugur merges. The hard limits hold as in every mode (policy/catalog.ts). A project that already has a level or
 * an autopilot row keeps them. Plain statements and few imports: projects/repositories.ts calls this, and the heavier
 * setMode (work/mode.ts) would close an import cycle through the workflow engine.
 */
export async function startGuided(env: Env, tenantId: string, projectId: string): Promise<void> {
  const level = MODE_LEVEL.guided;
  if (!level) return;
  const policy = await env.DB.prepare("INSERT OR IGNORE INTO project_policies (tenant_id, project_id, level, version, updated_by) VALUES (?, ?, ?, 1, ?)")
    .bind(tenantId, projectId, level, NEW_PROJECT_ACTOR)
    .run();
  const autopilot = await env.DB.prepare("INSERT OR IGNORE INTO project_autopilot (tenant_id, project_id, enabled, updated_by) VALUES (?, ?, 1, ?)")
    .bind(tenantId, projectId, NEW_PROJECT_ACTOR)
    .run();
  if (!policy.meta.changes && !autopilot.meta.changes) return;
  requestWake(tenantId, projectId);
  await emit(env, { tenantId, projectId, type: "autopilot", data: { move: "mode", outcome: "done", detail: `Neues Projekt: Betriebsart „${MODE_LABEL.guided}“` } });
}
