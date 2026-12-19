import type { Env } from "../env.ts";
import { VaultError } from "./crypto.ts";
import { recordAudit } from "./store.ts";

/** Shared groups of variables (ADR 0065, point 2): a collection several projects include, in an order of their own. */
const GROUP_NAME = /^[^\p{C}<>"'`\\]{2,60}$/u;
const MAX_GROUPS = 50;
const MAX_GROUPS_PER_PROJECT = 10;

export interface VariableGroup {
  id: string;
  name: string;
  note: string | null;
  variables: number;
  /** The projects that include the group. */
  projects: { id: string; name: string }[];
}

export async function listGroups(env: Env, tenantId: string): Promise<VariableGroup[]> {
  const [groups, counts, links] = await Promise.all([
    env.DB.prepare("SELECT id, name, note FROM variable_groups WHERE tenant_id = ? ORDER BY lower(name)").bind(tenantId).all<{ id: string; name: string; note: string | null }>(),
    env.DB.prepare("SELECT owner_id AS id, COUNT(*) AS n FROM variables WHERE tenant_id = ? AND owner_kind = 'group' GROUP BY owner_id").bind(tenantId).all<{ id: string; n: number }>(),
    env.DB.prepare(
      `SELECT link.group_id AS groupId, project.id AS id, project.name AS name FROM project_variable_groups link
         JOIN projects project ON project.id = link.project_id AND project.tenant_id = link.tenant_id
        WHERE link.tenant_id = ? AND project.status = 'active' ORDER BY lower(project.name)`,
    )
      .bind(tenantId)
      .all<{ groupId: string; id: string; name: string }>(),
  ]);
  const count = new Map(counts.results.map((row) => [row.id, Number(row.n)]));
  return groups.results.map((group) => ({
    ...group,
    variables: count.get(group.id) ?? 0,
    projects: links.results.filter((link) => link.groupId === group.id).map(({ id, name }) => ({ id, name })),
  }));
}

function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!GROUP_NAME.test(name)) throw new VaultError("Name der Gruppe: 2 bis 60 Zeichen, ohne < > \" ' ` \\ und Steuerzeichen.", 400);
  return name;
}

const cleanNote = (value: unknown): string | null => (typeof value === "string" ? value.trim().slice(0, 300) || null : null);

async function nameTaken(env: Env, tenantId: string, name: string, except?: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT id FROM variable_groups WHERE tenant_id = ? AND lower(name) = lower(?)").bind(tenantId, name).first<{ id: string }>();
  return Boolean(row && row.id !== except);
}

export async function createGroup(env: Env, tenantId: string, actor: string, input: { name?: unknown; note?: unknown }): Promise<{ id: string; name: string }> {
  const name = cleanName(input.name);
  if (await nameTaken(env, tenantId, name)) throw new VaultError(`Eine Gruppe „${name}“ gibt es schon.`, 409);
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM variable_groups WHERE tenant_id = ?").bind(tenantId).first<{ n: number }>();
  if (Number(count?.n ?? 0) >= MAX_GROUPS) throw new VaultError(`Höchstens ${MAX_GROUPS} Gruppen.`, 409);
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO variable_groups (id, tenant_id, name, note, created_by) VALUES (?, ?, ?, ?, ?)").bind(id, tenantId, name, cleanNote(input.note), actor).run();
  return { id, name };
}

export async function updateGroup(env: Env, tenantId: string, id: string, input: { name?: unknown; note?: unknown }): Promise<boolean> {
  const sets: string[] = [];
  const values: (string | null)[] = [];
  if (input.name !== undefined) {
    const name = cleanName(input.name);
    if (await nameTaken(env, tenantId, name, id)) throw new VaultError(`Eine Gruppe „${name}“ gibt es schon.`, 409);
    sets.push("name = ?");
    values.push(name);
  }
  if (input.note !== undefined) {
    sets.push("note = ?");
    values.push(cleanNote(input.note));
  }
  if (!sets.length) throw new VaultError("name oder note angeben.", 400);
  const result = await env.DB.prepare(`UPDATE variable_groups SET ${sets.join(", ")}, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?`)
    .bind(...values, tenantId, id)
    .run();
  return Boolean(result.meta.changes);
}

/** Removes a group with its variables. Refused while a project still includes it: its values would vanish there unseen. */
export async function deleteGroup(env: Env, tenantId: string, id: string): Promise<boolean> {
  const used = await env.DB.prepare(
    `SELECT project.name AS name FROM project_variable_groups link
       JOIN projects project ON project.id = link.project_id AND project.tenant_id = link.tenant_id
      WHERE link.tenant_id = ? AND link.group_id = ? AND project.status = 'active' LIMIT 1`,
  )
    .bind(tenantId, id)
    .first<{ name: string }>();
  if (used) throw new VaultError(`Das Projekt „${used.name}“ bindet die Gruppe noch ein.`, 409);
  const results = await env.DB.batch([
    env.DB.prepare("DELETE FROM variable_versions WHERE tenant_id = ? AND variable_id IN (SELECT id FROM variables WHERE tenant_id = ? AND owner_kind = 'group' AND owner_id = ?)").bind(tenantId, tenantId, id),
    env.DB.prepare("DELETE FROM variables WHERE tenant_id = ? AND owner_kind = 'group' AND owner_id = ?").bind(tenantId, id),
    env.DB.prepare("DELETE FROM project_variable_groups WHERE tenant_id = ? AND group_id = ?").bind(tenantId, id),
    env.DB.prepare("DELETE FROM variable_groups WHERE tenant_id = ? AND id = ?").bind(tenantId, id),
  ]);
  return Boolean(results.at(-1)?.meta.changes);
}

/** Sets which groups a project includes, in this order. Returns what was added and removed, by name. */
export async function setProjectGroups(env: Env, tenantId: string, actor: string, projectId: string, groupIds: unknown): Promise<{ attached: string[]; detached: string[] }> {
  if (!Array.isArray(groupIds) || groupIds.some((id) => typeof id !== "string")) throw new VaultError("groupIds: Liste von Gruppen.", 400);
  const wanted = [...new Set(groupIds as string[])];
  if (wanted.length > MAX_GROUPS_PER_PROJECT) throw new VaultError(`Höchstens ${MAX_GROUPS_PER_PROJECT} Gruppen je Projekt.`, 400);
  const known = await env.DB.prepare("SELECT id, name FROM variable_groups WHERE tenant_id = ?").bind(tenantId).all<{ id: string; name: string }>();
  const names = new Map(known.results.map((group) => [group.id, group.name]));
  if (wanted.some((id) => !names.has(id))) throw new VaultError("Gruppe nicht gefunden.", 404);
  const before = await env.DB.prepare("SELECT group_id AS id FROM project_variable_groups WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).all<{ id: string }>();
  const had = new Set(before.results.map((row) => row.id));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM project_variable_groups WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId),
    ...wanted.map((id, position) =>
      env.DB.prepare("INSERT INTO project_variable_groups (tenant_id, project_id, group_id, position, created_by) VALUES (?, ?, ?, ?, ?)").bind(tenantId, projectId, id, position, actor),
    ),
  ]);
  const attached = wanted.filter((id) => !had.has(id)).map((id) => names.get(id) ?? id);
  const detached = [...had].filter((id) => !wanted.includes(id)).map((id) => names.get(id) ?? id);
  const owner = { kind: "project" as const, id: projectId };
  for (const name of attached) await recordAudit(env, tenantId, owner, { action: "group_attached", actor, detail: name });
  for (const name of detached) await recordAudit(env, tenantId, owner, { action: "group_detached", actor, detail: name });
  return { attached, detached };
}
