import { AGENTS } from "../agents/registry.ts";
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { memoryVersions, readWorkingMemory, WORKING_MEMORY_CHARS, writeWorkingMemory } from "./store.ts";

/**
 * What the agents remember, for the owner to read and to correct (audit of 02.12.2026, step 4).
 *
 *   GET  /api/agents/:id/memory/:project          the employee's memory in a project with its kept versions
 *   PUT  /api/agents/:id/memory/:project          the owner corrects it ({ content, version }); a new version, never a silent overwrite
 *   GET  /api/projects/:id/notes                  the notes of a project that every agent working there reads
 *   POST /api/projects/:id/notes                  the owner adds one ({ content })
 *   DELETE /api/projects/:id/notes/:note          the owner removes one
 *
 * Reading is for whoever may read the project; writing is the owner's (organization:write). Every change is an event,
 * so the history of a project says who taught its agents what.
 */
const NOTE_CHARS = 1_000;
/** The runtime puts the newest notes into every prompt; more than this would never be read. */
export const NOTES_LIMIT = 100;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const projectExists = (env: Env, tenantId: string, projectId: string) => env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first();

export async function handleMemory(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const owner = caller.scopes.includes("organization:write");
  const memory = path.match(/^\/api\/agents\/([a-z0-9-]{1,40})\/memory\/([a-z0-9-]{1,60})$/);
  if (memory) {
    const [agentId, projectId] = [memory[1] ?? "", memory[2] ?? ""];
    if (!AGENTS[agentId]) return json({ error: "Unbekannter Agent" }, 404);
    if (!(await projectExists(env, caller.tenantId, projectId))) return json({ error: "Projekt nicht gefunden." }, 404);
    if (request.method === "GET") {
      const [current, versions] = await Promise.all([readWorkingMemory(env, caller.tenantId, agentId, projectId), memoryVersions(env, caller.tenantId, agentId, projectId)]);
      return json({ agentId, projectId, limit: WORKING_MEMORY_CHARS, current, versions });
    }
    if (request.method === "PUT") {
      if (!owner) return json({ error: "Nur der Owner darf das Gedächtnis eines Mitarbeiters ändern." }, 403);
      const input = await body(request);
      if (typeof input.content !== "string") return json({ error: "Der Text fehlt." }, 400);
      if (input.content.trim().length > WORKING_MEMORY_CHARS) return json({ error: `Höchstens ${WORKING_MEMORY_CHARS} Zeichen: Das Gedächtnis geht in jeden Lauf ein.` }, 400);
      const current = await readWorkingMemory(env, caller.tenantId, agentId, projectId);
      // The agent may have written meanwhile: the owner corrects the version he read, not a newer one unseen.
      if ((current?.version ?? 0) !== Number(input.version ?? 0)) return json({ error: "Das Gedächtnis wurde inzwischen geändert. Bitte neu laden.", current }, 409);
      await writeWorkingMemory(env, caller.tenantId, agentId, projectId, input.content, caller.actor);
      const saved = await readWorkingMemory(env, caller.tenantId, agentId, projectId);
      await emit(env, { tenantId: caller.tenantId, agentId, projectId, type: "memory_corrected", data: { version: saved?.version ?? 0, chars: saved?.content.length ?? 0, by: caller.actor } });
      return json({ current: saved });
    }
    return json({ error: "Methode nicht erlaubt" }, 405);
  }

  const notes = path.match(/^\/api\/projects\/([a-z0-9-]{1,60})\/notes(?:\/([0-9a-f-]{36}))?$/);
  if (notes) {
    const [projectId, noteId] = [notes[1] ?? "", notes[2]];
    if (!(await projectExists(env, caller.tenantId, projectId))) return json({ error: "Projekt nicht gefunden." }, 404);
    if (!noteId && request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT id, agent_id AS agentId, content, created_at AS createdAt FROM memories WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
      ).bind(caller.tenantId, projectId, NOTES_LIMIT).all();
      return json(results);
    }
    if (!owner) return json({ error: "Nur der Owner darf Projekt-Notizen ändern." }, 403);
    if (!noteId && request.method === "POST") {
      const input = await body(request);
      const content = typeof input.content === "string" ? input.content.trim() : "";
      if (!content) return json({ error: "Der Text fehlt." }, 400);
      if (content.length > NOTE_CHARS) return json({ error: `Höchstens ${NOTE_CHARS} Zeichen: Jede Notiz geht in jeden Prompt des Projekts ein.` }, 400);
      const id = crypto.randomUUID();
      // agent_id stays empty: the owner wrote it, no agent.
      await env.DB.prepare("INSERT INTO memories (id, tenant_id, agent_id, project_id, content) VALUES (?, ?, NULL, ?, ?)").bind(id, caller.tenantId, projectId, content).run();
      await emit(env, { tenantId: caller.tenantId, projectId, type: "project_note_changed", data: { change: "added", noteId: id, by: caller.actor } });
      return json({ id, agentId: null, content }, 201);
    }
    if (noteId && request.method === "DELETE") {
      const removed = await env.DB.prepare("DELETE FROM memories WHERE tenant_id = ? AND project_id = ? AND id = ?").bind(caller.tenantId, projectId, noteId).run();
      if (!removed.meta.changes) return json({ error: "Notiz nicht gefunden." }, 404);
      await emit(env, { tenantId: caller.tenantId, projectId, type: "project_note_changed", data: { change: "removed", noteId, by: caller.actor } });
      return json({ ok: true });
    }
    return json({ error: "Methode nicht erlaubt" }, 405);
  }
  return null;
}
