import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { createBackup, listBackups, readBackup, recipientOf, setRecipient } from "./backup.ts";
import { VaultError } from "./crypto.ts";
import { createGroup, deleteGroup, listGroups, setProjectGroups, updateGroup } from "./groups.ts";
import { deleteVariable, deliver, diffStages, listAudit, markersOf, listOwn, listVersions, ownerName, projectVariables, restoreVersion, revealVariable, setVariable, stageOf, STAGES, targetOf, TARGETS, type Kind, type Owner, type Stage, type Target } from "./store.ts";
import { setSyncSettings, syncProject, syncSettings } from "./sync.ts";
import { allows, createToken, grantOf, listTokens, renewToken, revokeToken } from "./tokens.ts";

/**
 * The vault over HTTP (ADR 0065). Everything here is the owner's (`variables:write`), names included; the one
 * exception is GET /api/variables/export, where a read token is the authority for one project and one stage.
 * Values appear in three answers only: reveal, resolve and export. They never reach an event or a log.
 */
export const VARIABLES_WRITE = "variables:write";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function failure(error: unknown): Response {
  if (error instanceof VaultError) return json({ error: error.message }, error.status);
  throw error;
}

const STAGE_HINT = `stage: ${STAGES.join(" | ")}`;
const TARGET_HINT = `stage: ${TARGETS.join(" | ")}`;

/** GET /api/variables/export: the variables of the token's project and stage, for a CI job. */
export async function handleVariablesExport(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return json({ error: "Nur GET." }, 405);
  const grant = await grantOf(env, request);
  if (!grant) return json({ error: "Token ungültig, widerrufen oder abgelaufen." }, 401);
  try {
    const only = grant.names ? (name: string) => allows(grant.names, name) : undefined;
    // `expiresAt` lets the client say in time that the access runs out (ADR 0080).
    const head = { project: grant.projectId, stage: grant.stage, expiresAt: grant.expiresAt };
    // ?names=1: which names the stage delivers, for a check from another repository. No value is opened (ADR 0078).
    if (new URL(request.url).searchParams.get("names") === "1") return json({ ...head, names: [...(await markersOf(env, grant.tenantId, grant.projectId, grant.stage)).keys()].filter((name) => !only || only(name)).sort() });
    const delivered = await deliver(env, grant.tenantId, grant.projectId, grant.stage, grant.actor, only);
    return json({ ...head, variables: Object.fromEntries(delivered.map((entry) => [entry.name, entry.value])) });
  } catch (error) {
    return failure(error);
  }
}

async function changed(env: Env, caller: Caller, owner: Owner, data: Record<string, unknown>): Promise<void> {
  await emit(env, {
    tenantId: caller.tenantId,
    ...(owner.kind === "project" ? { projectId: owner.id } : {}),
    type: "project_variables_changed",
    data: { ...(owner.kind === "group" ? { group: owner.id } : {}), ...data, by: caller.actor },
  });
}

const NAME_PATH = /^\/([A-Z_][A-Z0-9_]{0,127})(?:\/(reveal|versions|restore))?$/;

/** The routes a project and a group share: list, set, delete, reveal, versions, restore, log. */
async function ownerRoutes(request: Request, env: Env, caller: Caller, owner: Owner, rest: string, url: URL): Promise<Response | null> {
  const method = request.method;
  const tenantId = caller.tenantId;
  if (rest === "" && method === "GET") {
    return json(owner.kind === "project" ? await projectVariables(env, tenantId, owner.id, { plain: true }) : { own: await listOwn(env, tenantId, owner, { plain: true }) });
  }
  if (rest === "/audit" && method === "GET") return json({ entries: await listAudit(env, tenantId, owner, Number(url.searchParams.get("limit")) || 50) });

  const match = rest.match(NAME_PATH);
  if (!match) return null;
  const [, name = "", action] = match;
  const input = method === "GET" || method === "DELETE" ? {} : await bodyOf(request);
  const stage: Stage | null = stageOf(input.stage ?? url.searchParams.get("stage"));
  if (!stage) return json({ error: STAGE_HINT }, 400);

  if (!action && method === "PUT") {
    if (input.kind !== undefined && input.kind !== "secret" && input.kind !== "plain") return json({ error: "kind: secret | plain" }, 400);
    if (input.test !== undefined && typeof input.test !== "boolean") return json({ error: "test: true | false" }, 400);
    if (input.note !== undefined && input.note !== null && typeof input.note !== "string") return json({ error: "note: Text oder null" }, 400);
    const result = await setVariable(env, tenantId, caller.actor, owner, {
      name,
      stage,
      value: typeof input.value === "string" ? input.value : "",
      ...(input.kind === undefined ? {} : { kind: input.kind as Kind }),
      ...(input.test === undefined ? {} : { test: input.test as boolean }),
      ...(input.note === undefined ? {} : { note: input.note as string | null }),
    });
    if (result.outcome !== "unchanged") await changed(env, caller, owner, { action: "set", name, stage, version: result.version });
    return json(result, result.outcome === "created" ? 201 : 200);
  }
  if (!action && method === "DELETE") {
    if (!(await deleteVariable(env, tenantId, caller.actor, owner, name, stage))) return json({ error: "Variable nicht gefunden." }, 404);
    await changed(env, caller, owner, { action: "delete", name, stage });
    return json({ ok: true });
  }
  if (action === "reveal" && method === "POST") {
    if (input.version !== undefined && !Number.isInteger(input.version)) return json({ error: "version: Zahl" }, 400);
    const revealed = await revealVariable(env, tenantId, caller.actor, owner, name, stage, input.version as number | undefined);
    return revealed ? json(revealed) : json({ error: "Variable oder Fassung nicht gefunden." }, 404);
  }
  if (action === "versions" && method === "GET") {
    const versions = await listVersions(env, tenantId, owner, name, stage);
    return versions ? json({ versions }) : json({ error: "Variable nicht gefunden." }, 404);
  }
  if (action === "restore" && method === "POST") {
    if (!Number.isInteger(input.version)) return json({ error: "version: Zahl" }, 400);
    const result = await restoreVersion(env, tenantId, caller.actor, owner, name, stage, input.version as number);
    if (!result) return json({ error: "Variable oder Fassung nicht gefunden." }, 404);
    if (result.outcome !== "unchanged") await changed(env, caller, owner, { action: "restore", name, stage, version: result.version });
    return json(result);
  }
  return null;
}

const PROJECT_PATH = /^\/api\/projects\/([a-z0-9-]{1,40})\/(variables|variable-groups|variable-tokens|variable-sync)(\/.*)?$/;
const GROUP_PATH = /^\/api\/variable-groups(?:\/([0-9a-f-]{36}))?(\/variables(\/.*)?)?$/;

async function projectRoutes(request: Request, env: Env, caller: Caller, projectId: string, part: string, rest: string, url: URL): Promise<Response | null> {
  const method = request.method;
  const tenantId = caller.tenantId;
  const owner: Owner = { kind: "project", id: projectId };
  if (!(await ownerName(env, tenantId, owner))) return json({ error: "Projekt nicht gefunden" }, 404);

  if (part === "variable-groups" && rest === "" && method === "PUT") {
    const result = await setProjectGroups(env, tenantId, caller.actor, projectId, (await bodyOf(request)).groupIds);
    if (result.attached.length || result.detached.length) await changed(env, caller, owner, { action: "groups", ...result });
    return json(result);
  }
  // Passing the variables on to the project's hoster (ADR 0077). The answers hold names and counts, never a value.
  if (part === "variable-sync") {
    if (rest !== "") return null;
    if (method === "GET") return json({ settings: await syncSettings(env, tenantId, projectId) });
    if (method === "PUT") return json({ settings: await setSyncSettings(env, tenantId, caller.actor, projectId, await bodyOf(request)) });
    if (method !== "POST") return null;
    const input = await bodyOf(request);
    const stages = input.stage === undefined ? undefined : [targetOf(input.stage)];
    if (stages && !stages[0]) return json({ error: TARGET_HINT }, 400);
    const result = await syncProject(env, tenantId, projectId, caller.actor, { stages: stages as Target[] | undefined, apply: input.apply === true });
    if (result.applied && result.plans.some((plan) => plan.set.length || plan.remove.length)) await changed(env, caller, owner, { action: "sync", set: result.plans.reduce((sum, plan) => sum + plan.set.length, 0), removed: result.plans.reduce((sum, plan) => sum + plan.remove.length, 0) });
    return json(result, result.blocked ? 409 : 200);
  }
  if (part === "variable-tokens") {
    if (rest === "" && method === "GET") return json({ tokens: await listTokens(env, tenantId, projectId) });
    if (rest === "" && method === "POST") {
      const input = await bodyOf(request);
      const stage = targetOf(input.stage);
      if (!stage) return json({ error: TARGET_HINT }, 400);
      return json(await createToken(env, tenantId, caller.actor, projectId, { name: input.name, stage, days: input.days, purpose: input.purpose, names: input.names }), 201);
    }
    const renewal = rest.match(/^\/([0-9a-f-]{36})\/renew$/);
    if (renewal && method === "POST") {
      const input = await bodyOf(request);
      const renewed = await renewToken(env, tenantId, caller.actor, projectId, renewal[1] ?? "", { days: input.days, graceHours: input.graceHours });
      return renewed ? json(renewed, 201) : json({ error: "Token nicht gefunden." }, 404);
    }
    const token = rest.match(/^\/([0-9a-f-]{36})$/);
    if (token && method === "DELETE") return (await revokeToken(env, tenantId, caller.actor, projectId, token[1] ?? "")) ? json({ ok: true }) : json({ error: "Token nicht gefunden." }, 404);
    return null;
  }
  if (part !== "variables") return null;
  if (rest === "/diff" && method === "GET") {
    const [a, b] = [targetOf(url.searchParams.get("a")), targetOf(url.searchParams.get("b"))];
    if (!a || !b) return json({ error: `a und b: ${TARGETS.join(" | ")}` }, 400);
    return json({ a, b, rows: await diffStages(env, tenantId, projectId, a, b) });
  }
  // The owner's own delivery, for `pnpm ugur vars run`: the values of one stage for a child process.
  if (rest === "/resolve" && method === "POST") {
    const stage = targetOf((await bodyOf(request)).stage);
    if (!stage) return json({ error: TARGET_HINT }, 400);
    const delivered = await deliver(env, tenantId, projectId, stage, caller.actor);
    return json({ project: projectId, stage, variables: delivered });
  }
  return ownerRoutes(request, env, caller, owner, rest, url);
}

const BACKUP_PATH = /^\/api\/variables\/backups(?:\/(recipient|[0-9a-f-]{36}))?$/;

/**
 * Backups (ADR 0075). No answer here holds a readable value: a backup leaves the API sealed to a key whose private
 * half the API never had.
 */
async function backupRoutes(request: Request, env: Env, caller: Caller, part: string): Promise<Response | null> {
  const method = request.method;
  const tenantId = caller.tenantId;
  if (!part) {
    if (method === "GET") return json({ recipient: await recipientOf(env, tenantId), backups: await listBackups(env, tenantId) });
    if (method === "POST") return json(await createBackup(env, tenantId, caller.actor, "owner"), 201);
    return null;
  }
  if (part === "recipient") {
    if (method !== "PUT") return null;
    return json(await setRecipient(env, tenantId, caller.actor, (await bodyOf(request)).publicKey));
  }
  if (method !== "GET") return null;
  const file = await readBackup(env, tenantId, part);
  return file === null ? json({ error: "Sicherung nicht gefunden." }, 404) : new Response(file, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export async function handleVariables(request: Request, env: Env, caller: Caller, path: string, url: URL): Promise<Response | null> {
  const project = path.match(PROJECT_PATH);
  const group = project ? null : path.match(GROUP_PATH);
  const backup = project || group ? null : path.match(BACKUP_PATH);
  if (!project && !group && !backup) return null;
  if (!caller.scopes.includes(VARIABLES_WRITE)) return json({ error: "Variablen sieht und ändert nur der Owner." }, 403);
  const method = request.method;
  const tenantId = caller.tenantId;
  try {
    if (backup) return await backupRoutes(request, env, caller, backup[1] ?? "");
    if (project) return await projectRoutes(request, env, caller, project[1] ?? "", project[2] ?? "", project[3] ?? "", url);

    const [, groupId, variables, rest = ""] = group ?? [];
    if (!groupId) {
      if (method === "GET") return json({ groups: await listGroups(env, tenantId) });
      if (method === "POST") return json(await createGroup(env, tenantId, caller.actor, await bodyOf(request)), 201);
      return null;
    }
    const owner: Owner = { kind: "group", id: groupId };
    if (!(await ownerName(env, tenantId, owner))) return json({ error: "Gruppe nicht gefunden." }, 404);
    if (variables) return await ownerRoutes(request, env, caller, owner, rest, url);
    if (method === "PATCH") return (await updateGroup(env, tenantId, groupId, await bodyOf(request))) ? json({ ok: true }) : json({ error: "Gruppe nicht gefunden." }, 404);
    if (method === "DELETE") return (await deleteGroup(env, tenantId, groupId)) ? json({ ok: true }) : json({ error: "Gruppe nicht gefunden." }, 404);
    return null;
  } catch (error) {
    return failure(error);
  }
}
