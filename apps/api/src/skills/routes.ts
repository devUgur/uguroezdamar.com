import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { AGENTS } from "../agents/registry.ts";
import { packBundle, storeBundle } from "./bundle.ts";
import { SKILLS } from "./catalog.ts";
import { checkSkill, type CheckedSkill, type Finding } from "./checks.ts";
import { type ImportedSkill, type ImportResult, importSkill, SkillImportError } from "./import.ts";
import { deleteInstall, findInstall, type InstallScope, listInstalls, saveInstall, updateInstall } from "./installs.ts";
import { resolveSkillInput, SkillInputError, type SkillRef } from "./resolve.ts";
import { FLOWS } from "../workflow/flows.ts";

/**
 * Installed skills over HTTP (ADR 0068, O7a). Previews and installs are the owner's (organization:write): a preview
 * reads a foreign repository, an install changes what agents read.
 *
 * - GET    /api/skills                 ?agent=: installs, switchable steps, built-in skills (the office page, O7b)
 * - POST   /api/skills/preview         { input, path? }: the skill at the branch's head, cleaned and checked; nothing is stored
 * - POST   /api/skills/install         { source, contentHash, agentId, projectId }: exactly the previewed commit, if its hash still matches
 * - GET    /api/skills/installs        ?agent=&project=: installs that reach this agent or project
 * - PATCH  /api/skills/installs/:id    { enabled?, steps? }: switch the install, or one step against it
 * - DELETE /api/skills/installs/:id
 */

const WRITE = "organization:write";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const HASH = /^[0-9a-f]{64}$/;
const STEP = /^[a-z][a-z0-9-]{0,39}$/;
const PROJECT = /^[a-z0-9-]{1,60}$/;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function input<T>(request: Request): Promise<Partial<T>> {
  return ((await request.json().catch(() => ({}))) ?? {}) as Partial<T>;
}

function failure(error: unknown): Response {
  if (error instanceof SkillInputError) return json({ error: error.message }, 400);
  if (error instanceof SkillImportError) return json({ error: error.message }, error.status);
  throw error;
}

interface Preview {
  skill: ImportedSkill;
  checked: CheckedSkill;
  contentHash: string;
  bytes: number;
}

/** Reads, cleans and checks a skill; a built-in skill of the same name is named, since it takes precedence. */
async function prepare(env: Env, tenantId: string, ref: SkillRef, commit?: string): Promise<Preview | { choose: Extract<ImportResult, { kind: "choose" }> }> {
  const result = await importSkill(env, tenantId, ref, commit);
  if (result.kind === "choose") return { choose: result };
  const checked = checkSkill(result.skill.files, result.skill.removed);
  if (checked.name && SKILLS.some((skill) => skill.id === checked.name)) {
    checked.findings.push({ severity: "info", rule: "builtin", file: "SKILL.md", line: 1, message: `Ein eingebauter Skill heißt ebenfalls „${checked.name}“; er hat Vorrang.` });
  }
  const packed = await packBundle(checked.files);
  return { skill: result.skill, checked, contentHash: packed.hash, bytes: packed.bytes };
}

const sizes = (checked: CheckedSkill) => checked.files.map((file) => ({ path: file.path, bytes: new TextEncoder().encode(file.content).byteLength }));
const counts = (findings: Finding[]) => ({
  critical: findings.filter((finding) => finding.severity === "critical").length,
  warning: findings.filter((finding) => finding.severity === "warning").length,
  info: findings.filter((finding) => finding.severity === "info").length,
});

async function scopeOf(env: Env, tenantId: string, body: { agentId?: unknown; projectId?: unknown }): Promise<InstallScope | Response> {
  const agentId = body.agentId === null || body.agentId === undefined || body.agentId === "" ? null : body.agentId;
  const projectId = body.projectId === null || body.projectId === undefined || body.projectId === "" ? null : body.projectId;
  if (agentId !== null && (typeof agentId !== "string" || !AGENTS[agentId])) return json({ error: "Agent nicht gefunden." }, 404);
  if (projectId !== null) {
    if (typeof projectId !== "string" || !PROJECT.test(projectId)) return json({ error: "Projekt nicht gefunden." }, 404);
    const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, projectId).first();
    if (!project) return json({ error: "Projekt nicht gefunden." }, 404);
  }
  return { agentId: agentId as string | null, projectId: projectId as string | null };
}

export async function handleSkills(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const method = request.method;
  // The office's page in one call (O7b): what reaches the agent, the steps one can switch, and the built-in skills.
  if (path === "/api/skills" && method === "GET") {
    const agentId = new URL(request.url).searchParams.get("agent") || null;
    const steps = new Map<string, string>();
    for (const flow of Object.values(FLOWS)) for (const step of flow) if (!steps.has(step.id)) steps.set(step.id, step.label);
    return json({
      installs: await listInstalls(env.DB, caller.tenantId, { agentId }),
      steps: [...steps].map(([id, label]) => ({ id, label })),
      builtin: SKILLS.filter((skill) => !agentId || !skill.roles?.length || skill.roles.includes(agentId)).map((skill) => ({ id: skill.id, description: skill.description, roles: skill.roles ?? [], steps: skill.steps ?? [] })),
    });
  }
  if (!path.startsWith("/api/skills/")) return null;

  if (path === "/api/skills/preview" && method === "POST") {
    if (!caller.scopes.includes(WRITE)) return json({ error: "Nur der Owner installiert Skills." }, 403);
    const body = await input<{ input: unknown; path: unknown }>(request);
    if (typeof body.input !== "string") return json({ error: "Bitte eine Adresse oder einen Befehl einfügen." }, 400);
    try {
      const ref = resolveSkillInput(body.input);
      // A choice from an earlier preview names the directory in the same repository.
      if (typeof body.path === "string") ref.path = body.path.replace(/^\/+|\/+$/g, "");
      const preview = await prepare(env, caller.tenantId, ref);
      if ("choose" in preview) {
        const { owner, repo, ref: branch, commit, choices } = preview.choose;
        return json({ kind: "choose", source: { owner, repo, ref: branch, commit }, choices });
      }
      const { skill, checked, contentHash, bytes } = preview;
      return json({
        kind: "skill",
        source: { owner: skill.owner, repo: skill.repo, ref: skill.ref, path: skill.path, commit: skill.commit, treeSha: skill.treeSha, license: skill.license },
        skill: { name: checked.name, description: checked.description },
        files: sizes(checked),
        removed: checked.removed,
        findings: checked.findings,
        counts: counts(checked.findings),
        blocked: checked.blocked,
        contentHash,
        bytes,
      });
    } catch (error) {
      return failure(error);
    }
  }

  if (path === "/api/skills/install" && method === "POST") {
    if (!caller.scopes.includes(WRITE)) return json({ error: "Nur der Owner installiert Skills." }, 403);
    const body = await input<{ source: { owner?: unknown; repo?: unknown; ref?: unknown; path?: unknown; commit?: unknown }; contentHash: unknown; url: unknown; agentId: unknown; projectId: unknown }>(request);
    const source = body.source ?? {};
    if (typeof source.owner !== "string" || typeof source.repo !== "string" || typeof source.path !== "string" || typeof source.ref !== "string") return json({ error: "Die Quelle aus der Vorschau fehlt." }, 400);
    if (typeof source.commit !== "string" || !COMMIT.test(source.commit)) return json({ error: "Der Commit aus der Vorschau fehlt." }, 400);
    if (typeof body.contentHash !== "string" || !HASH.test(body.contentHash)) return json({ error: "Der Inhalts-Hash aus der Vorschau fehlt." }, 400);
    const scope = await scopeOf(env, caller.tenantId, body);
    if (scope instanceof Response) return scope;
    try {
      const url = typeof body.url === "string" && body.url.trim() ? body.url.trim().slice(0, 500) : `https://github.com/${source.owner}/${source.repo}`;
      // Read the source the way the preview named it, so a typo cannot install something else.
      const named = resolveSkillInput(`${source.owner}/${source.repo}`);
      if (await findInstall(env.DB, caller.tenantId, { owner: named.owner, repo: named.repo, path: source.path }, scope)) return json({ error: "Dieser Skill ist für diesen Mitarbeiter und dieses Projekt schon installiert." }, 409);
      const preview = await prepare(env, caller.tenantId, { ...named, ref: source.ref, path: source.path, skill: null }, source.commit);
      if ("choose" in preview) return json({ error: "Der Ordner aus der Vorschau enthält keinen Skill." }, 409);
      const { skill, checked, contentHash, bytes } = preview;
      if (contentHash !== body.contentHash) return json({ error: "Der Skill sieht anders aus als in der Vorschau. Bitte neu prüfen." }, 409);
      if (checked.blocked) return json({ error: "Der Skill hat kritische Befunde und wird nicht installiert.", findings: checked.findings }, 422);
      const packed = await packBundle(checked.files);
      await storeBundle(env, packed);
      const id = await saveInstall(env.DB, caller.tenantId, skill, url, { name: checked.name, description: checked.description, contentHash, files: checked.files.length, bytes, findings: checked.findings, removed: checked.removed }, scope, caller.actor);
      await emit(env, { tenantId: caller.tenantId, ...(scope.agentId ? { agentId: scope.agentId } : {}), ...(scope.projectId ? { projectId: scope.projectId } : {}), type: "skills_changed", data: { installed: checked.name, source: `${skill.owner}/${skill.repo}`, commit: skill.commit, by: caller.actor } });
      const [installed] = await listInstalls(env.DB, caller.tenantId, { id });
      return json(installed ?? { id }, 201);
    } catch (error) {
      return failure(error);
    }
  }

  if (path === "/api/skills/installs" && method === "GET") {
    const params = new URL(request.url).searchParams;
    return json(await listInstalls(env.DB, caller.tenantId, { agentId: params.get("agent") || null, projectId: params.get("project") || null }));
  }

  const match = path.match(/^\/api\/skills\/installs\/([^/]+)$/);
  if (match) {
    const id = match[1] ?? "";
    if (!UUID.test(id)) return json({ error: "Installation nicht gefunden." }, 404);
    if (method === "GET") {
      const [installed] = await listInstalls(env.DB, caller.tenantId, { id });
      return installed ? json(installed) : json({ error: "Installation nicht gefunden." }, 404);
    }
    if (method !== "PATCH" && method !== "DELETE") return null;
    if (!caller.scopes.includes(WRITE)) return json({ error: "Nur der Owner ändert installierte Skills." }, 403);
    const [before] = await listInstalls(env.DB, caller.tenantId, { id });
    if (!before) return json({ error: "Installation nicht gefunden." }, 404);
    const scoped = { ...(before.agentId ? { agentId: before.agentId } : {}), ...(before.projectId ? { projectId: before.projectId } : {}) };

    if (method === "DELETE") {
      await deleteInstall(env.DB, caller.tenantId, id);
      await emit(env, { tenantId: caller.tenantId, ...scoped, type: "skills_changed", data: { removed: before.name, by: caller.actor } });
      return json({ ok: true });
    }

    const body = await input<{ enabled: unknown; steps: unknown }>(request);
    if (body.enabled !== undefined && typeof body.enabled !== "boolean") return json({ error: "enabled: true | false" }, 400);
    const steps: Record<string, boolean | null> = {};
    if (body.steps !== undefined) {
      if (!body.steps || typeof body.steps !== "object" || Array.isArray(body.steps)) return json({ error: "steps: { <schritt>: true | false | null }" }, 400);
      for (const [step, value] of Object.entries(body.steps as Record<string, unknown>)) {
        if (!STEP.test(step) || (value !== null && typeof value !== "boolean")) return json({ error: `Schritt „${step.slice(0, 40)}“: true | false | null` }, 400);
        steps[step] = value as boolean | null;
      }
      if (Object.keys(steps).length > 30) return json({ error: "Höchstens 30 Schritte auf einmal." }, 400);
    }
    await updateInstall(env.DB, caller.tenantId, id, { ...(body.enabled === undefined ? {} : { enabled: body.enabled as boolean }), steps }, caller.actor);
    await emit(env, { tenantId: caller.tenantId, ...scoped, type: "skills_changed", data: { changed: before.name, enabled: body.enabled, steps, by: caller.actor } });
    const [after] = await listInstalls(env.DB, caller.tenantId, { id });
    return json(after);
  }

  return null;
}
