import type { Env } from "../env.ts";
import type { SqlStatement } from "../platform/ports.ts";
import { KEY_VERSION, open, seal, vaultKey, VaultError, type Binding, type VaultKey } from "./crypto.ts";

/**
 * The vault's rows (ADR 0065): variables of a project or of a shared group, per stage, with their last versions and a
 * log that never holds a value. Values leave this module in three ways only: an explicit reveal by the owner, a
 * delivery for one project and stage (the owner's CLI or a read token), and the plain ones in the owner's own list.
 */
export const TARGETS = ["development", "preview", "production"] as const;
/** A stage a program runs on. */
export type Target = (typeof TARGETS)[number];
export const STAGES = ["all", ...TARGETS] as const;
/** Where a value applies: on one stage, or on all of them unless a stage has its own. */
export type Stage = (typeof STAGES)[number];

const ALIASES: Readonly<Record<string, Stage>> = { dev: "development", prod: "production", alle: "all" };

export function stageOf(value: unknown): Stage | null {
  if (typeof value !== "string") return null;
  const stage = ALIASES[value.toLowerCase()] ?? value.toLowerCase();
  return (STAGES as readonly string[]).includes(stage) ? (stage as Stage) : null;
}

export function targetOf(value: unknown): Target | null {
  const stage = stageOf(value);
  return stage && stage !== "all" ? stage : null;
}

export const VARIABLE_NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;
export const MAX_VALUE_BYTES = 32 * 1024;
export const MAX_VARIABLES = 500;
const KEPT_VERSIONS = 10;

export type Kind = "secret" | "plain";

/** A project or a shared group. */
export interface Owner {
  kind: "project" | "group";
  id: string;
}

interface Row {
  id: string;
  owner_kind: Owner["kind"];
  owner_id: string;
  name: string;
  stage: Stage;
  kind: Kind;
  is_test: number;
  ciphertext: string;
  iv: string;
  version: number;
  note: string | null;
  updated_by: string | null;
  updated_at: number;
}

const COLUMNS = "id, owner_kind, owner_id, name, stage, kind, is_test, ciphertext, iv, version, note, updated_by, updated_at";

/** One variable as the owner's list shows it. `value` only for a plain one, and only when the caller may read them. */
export interface Entry {
  name: string;
  stage: Stage;
  kind: Kind;
  test: boolean;
  version: number;
  note: string | null;
  updatedBy: string | null;
  updatedAt: number;
  value?: string;
}

const bindingOf = (tenantId: string, row: Pick<Row, "owner_kind" | "owner_id" | "name" | "stage">): Binding => ({
  tenantId,
  ownerKind: row.owner_kind,
  ownerId: row.owner_id,
  name: row.name,
  stage: row.stage,
});

function audit(env: Env, tenantId: string, owner: Owner, entry: { action: string; name?: string | null; stage?: string | null; actor: string; detail?: string | null }): SqlStatement {
  return env.DB.prepare("INSERT INTO variable_audit (tenant_id, owner_kind, owner_id, action, name, stage, actor, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
    tenantId,
    owner.kind,
    owner.id,
    entry.action,
    entry.name ?? null,
    entry.stage ?? null,
    entry.actor.slice(0, 200),
    entry.detail ?? null,
  );
}

/** Writes one line of the log by itself, for the actions that change no variable. */
export async function recordAudit(env: Env, tenantId: string, owner: Owner, entry: Parameters<typeof audit>[3]): Promise<void> {
  await audit(env, tenantId, owner, entry).run();
}

/** The name of the project or group, or null when the tenant has none with this id. */
export async function ownerName(env: Env, tenantId: string, owner: Owner): Promise<string | null> {
  const row =
    owner.kind === "project"
      ? await env.DB.prepare("SELECT name FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, owner.id).first<{ name: string }>()
      : await env.DB.prepare("SELECT name FROM variable_groups WHERE tenant_id = ? AND id = ?").bind(tenantId, owner.id).first<{ name: string }>();
  return row?.name ?? null;
}

async function rowOf(env: Env, tenantId: string, owner: Owner, name: string, stage: Stage): Promise<Row | null> {
  return env.DB.prepare(`SELECT ${COLUMNS} FROM variables WHERE tenant_id = ? AND owner_kind = ? AND owner_id = ? AND name = ? AND stage = ?`)
    .bind(tenantId, owner.kind, owner.id, name, stage)
    .first<Row>();
}

async function toEntry(row: Row, read: { key: VaultKey; tenantId: string } | null): Promise<Entry> {
  const entry: Entry = { name: row.name, stage: row.stage, kind: row.kind, test: Boolean(row.is_test), version: Number(row.version), note: row.note, updatedBy: row.updated_by, updatedAt: Number(row.updated_at) };
  // A plain value that no longer decrypts is shown without its value; the reveal says why.
  if (read && row.kind === "plain") entry.value = await open(read.key, bindingOf(read.tenantId, row), row).catch(() => undefined);
  return entry;
}

const byNameAndStage = (a: { name: string; stage: Stage }, b: { name: string; stage: Stage }) => a.name.localeCompare(b.name) || STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage);

/** The variables an owner holds itself. `plain`: the caller may read the values of the plain ones. */
export async function listOwn(env: Env, tenantId: string, owner: Owner, options: { plain: boolean }): Promise<Entry[]> {
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM variables WHERE tenant_id = ? AND owner_kind = ? AND owner_id = ?`).bind(tenantId, owner.kind, owner.id).all<Row>();
  const read = options.plain && results.some((row) => row.kind === "plain") ? { key: await vaultKey(env, tenantId), tenantId } : null;
  return (await Promise.all(results.map((row) => toEntry(row, read)))).sort(byNameAndStage);
}

export interface VariableInput {
  name: string;
  stage: Stage;
  value: string;
  kind?: Kind;
  test?: boolean;
  note?: string | null;
}

export interface SetResult {
  version: number;
  /** created: a new variable. updated: a new version. described: only kind, test or note. unchanged: nothing. */
  outcome: "created" | "updated" | "described" | "unchanged";
}

/**
 * Sets a value. A value equal to the stored one writes no new version, so importing twice changes nothing.
 * `action` names the log line: a restore is a set that says where the value came from.
 */
export async function setVariable(env: Env, tenantId: string, actor: string, owner: Owner, input: VariableInput, log: { action: string; detail?: string } = { action: "set" }): Promise<SetResult> {
  if (!VARIABLE_NAME.test(input.name)) throw new VaultError("Name: Großbuchstaben, Ziffern und Unterstrich, höchstens 128 Zeichen, keine Ziffer am Anfang.", 400);
  if (typeof input.value !== "string" || !input.value.length) throw new VaultError("Der Wert fehlt.", 400);
  if (new TextEncoder().encode(input.value).length > MAX_VALUE_BYTES) throw new VaultError("Der Wert ist größer als 32 KB.", 400);
  const note = input.note === undefined ? undefined : (input.note ?? "").trim().slice(0, 300) || null;

  const existing = await rowOf(env, tenantId, owner, input.name, input.stage);
  if (!existing) {
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM variables WHERE tenant_id = ? AND owner_kind = ? AND owner_id = ?").bind(tenantId, owner.kind, owner.id).first<{ n: number }>();
    if (Number(count?.n ?? 0) >= MAX_VARIABLES) throw new VaultError(`Höchstens ${MAX_VARIABLES} Variablen je ${owner.kind === "project" ? "Projekt" : "Gruppe"}.`, 409);
  }
  const kind = input.kind ?? existing?.kind ?? "secret";
  const test = input.test ?? Boolean(existing?.is_test);
  const key = await vaultKey(env, tenantId);
  const binding = bindingOf(tenantId, { owner_kind: owner.kind, owner_id: owner.id, name: input.name, stage: input.stage });

  if (existing) {
    // An undecryptable old value counts as different: the new one replaces it.
    const before = await open(key, binding, existing).catch(() => null);
    if (before === input.value) {
      const described = kind !== existing.kind || test !== Boolean(existing.is_test) || (note !== undefined && note !== existing.note);
      if (!described) return { version: Number(existing.version), outcome: "unchanged" };
      await env.DB.batch([
        env.DB.prepare("UPDATE variables SET kind = ?, is_test = ?, note = ?, updated_by = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(kind, test ? 1 : 0, note === undefined ? existing.note : note, actor, tenantId, existing.id),
        env.DB.prepare("UPDATE variable_versions SET kind = ?, is_test = ? WHERE tenant_id = ? AND variable_id = ? AND version = ?").bind(kind, test ? 1 : 0, tenantId, existing.id, existing.version),
        audit(env, tenantId, owner, { action: log.action, name: input.name, stage: input.stage, actor, detail: `Art ${kind}${test ? ", Testwert" : ""}` }),
      ]);
      return { version: Number(existing.version), outcome: "described" };
    }
  }

  const sealed = await seal(key, binding, input.value);
  const id = existing?.id ?? crypto.randomUUID();
  const version = Number(existing?.version ?? 0) + 1;
  await env.DB.batch([
    existing
      ? env.DB.prepare("UPDATE variables SET kind = ?, is_test = ?, ciphertext = ?, iv = ?, key_version = ?, version = ?, note = ?, updated_by = ?, updated_at = unixepoch() WHERE tenant_id = ? AND id = ?").bind(
          kind,
          test ? 1 : 0,
          sealed.ciphertext,
          sealed.iv,
          KEY_VERSION,
          version,
          note === undefined ? existing.note : note,
          actor,
          tenantId,
          id,
        )
      : env.DB.prepare("INSERT INTO variables (id, tenant_id, owner_kind, owner_id, name, stage, kind, is_test, ciphertext, iv, key_version, version, note, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
          id,
          tenantId,
          owner.kind,
          owner.id,
          input.name,
          input.stage,
          kind,
          test ? 1 : 0,
          sealed.ciphertext,
          sealed.iv,
          KEY_VERSION,
          version,
          note ?? null,
          actor,
        ),
    env.DB.prepare("INSERT INTO variable_versions (id, tenant_id, variable_id, version, kind, is_test, ciphertext, iv, key_version, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
      crypto.randomUUID(),
      tenantId,
      id,
      version,
      kind,
      test ? 1 : 0,
      sealed.ciphertext,
      sealed.iv,
      KEY_VERSION,
      actor,
    ),
    env.DB.prepare("DELETE FROM variable_versions WHERE tenant_id = ? AND variable_id = ? AND version <= ?").bind(tenantId, id, version - KEPT_VERSIONS),
    audit(env, tenantId, owner, { action: log.action, name: input.name, stage: input.stage, actor, detail: log.detail ?? `Fassung ${version}` }),
  ]);
  return { version, outcome: existing ? "updated" : "created" };
}

/** Removes a variable with its versions. The log keeps that it existed. */
export async function deleteVariable(env: Env, tenantId: string, actor: string, owner: Owner, name: string, stage: Stage): Promise<boolean> {
  const existing = await rowOf(env, tenantId, owner, name, stage);
  if (!existing) return false;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM variable_versions WHERE tenant_id = ? AND variable_id = ?").bind(tenantId, existing.id),
    env.DB.prepare("DELETE FROM variables WHERE tenant_id = ? AND id = ?").bind(tenantId, existing.id),
    audit(env, tenantId, owner, { action: "delete", name, stage, actor }),
  ]);
  return true;
}

interface VersionRow {
  version: number;
  kind: Kind;
  is_test: number;
  ciphertext: string;
  iv: string;
  created_by: string | null;
  created_at: number;
}

async function versionRows(env: Env, tenantId: string, variableId: string): Promise<VersionRow[]> {
  const { results } = await env.DB.prepare("SELECT version, kind, is_test, ciphertext, iv, created_by, created_at FROM variable_versions WHERE tenant_id = ? AND variable_id = ? ORDER BY version DESC")
    .bind(tenantId, variableId)
    .all<VersionRow>();
  return results;
}

/** The value of a variable, or of one of its kept versions. Every call is logged. */
export async function revealVariable(env: Env, tenantId: string, actor: string, owner: Owner, name: string, stage: Stage, version?: number): Promise<{ value: string; version: number; kind: Kind } | null> {
  const row = await rowOf(env, tenantId, owner, name, stage);
  if (!row) return null;
  const wanted = version ?? Number(row.version);
  const sealed = wanted === Number(row.version) ? row : (await versionRows(env, tenantId, row.id)).find((entry) => Number(entry.version) === wanted);
  if (!sealed) return null;
  const value = await open(await vaultKey(env, tenantId), bindingOf(tenantId, row), sealed);
  await audit(env, tenantId, owner, { action: "reveal", name, stage, actor, detail: `Fassung ${wanted}` }).run();
  return { value, version: wanted, kind: sealed.kind };
}

export interface VersionEntry {
  version: number;
  kind: Kind;
  test: boolean;
  createdBy: string | null;
  createdAt: number;
  current: boolean;
  /** Whether this version holds the value in use now; null when it no longer decrypts. No value leaves for it. */
  sameAsCurrent: boolean | null;
}

/** The kept versions, newest first, each compared with the current value inside the API. */
export async function listVersions(env: Env, tenantId: string, owner: Owner, name: string, stage: Stage): Promise<VersionEntry[] | null> {
  const row = await rowOf(env, tenantId, owner, name, stage);
  if (!row) return null;
  const key = await vaultKey(env, tenantId);
  const binding = bindingOf(tenantId, row);
  const current = await open(key, binding, row).catch(() => null);
  return Promise.all(
    (await versionRows(env, tenantId, row.id)).map(async (entry) => {
      const value = await open(key, binding, entry).catch(() => null);
      return {
        version: Number(entry.version),
        kind: entry.kind,
        test: Boolean(entry.is_test),
        createdBy: entry.created_by,
        createdAt: Number(entry.created_at),
        current: Number(entry.version) === Number(row.version),
        sameAsCurrent: current === null || value === null ? null : value === current,
      };
    }),
  );
}

/** Makes a kept version the current value again, as a new version. */
export async function restoreVersion(env: Env, tenantId: string, actor: string, owner: Owner, name: string, stage: Stage, version: number): Promise<SetResult | null> {
  const row = await rowOf(env, tenantId, owner, name, stage);
  const kept = row ? (await versionRows(env, tenantId, row.id)).find((entry) => Number(entry.version) === version) : undefined;
  if (!row || !kept) return null;
  const value = await open(await vaultKey(env, tenantId), bindingOf(tenantId, row), kept);
  return setVariable(env, tenantId, actor, owner, { name, stage, value, kind: kept.kind, test: Boolean(kept.is_test) }, { action: "restore", detail: `aus Fassung ${version}` });
}

export interface AttachedGroup {
  id: string;
  name: string;
  note: string | null;
}

/** The groups a project includes, in the order they are resolved. */
export async function attachedGroups(env: Env, tenantId: string, projectId: string): Promise<AttachedGroup[]> {
  const { results } = await env.DB.prepare(
    `SELECT grp.id AS id, grp.name AS name, grp.note AS note FROM project_variable_groups link
       JOIN variable_groups grp ON grp.id = link.group_id AND grp.tenant_id = link.tenant_id
      WHERE link.tenant_id = ? AND link.project_id = ? ORDER BY link.position, lower(grp.name)`,
  )
    .bind(tenantId, projectId)
    .all<AttachedGroup>();
  return results;
}

/** Where the value of a name on a stage comes from. */
export interface Origin {
  /** The project itself, or a group it includes. */
  from: "project" | "group";
  /** The stage the winning row is stored for: the target itself, or "all". */
  stage: Stage;
  groupId?: string;
  groupName?: string;
}

interface Winner {
  row: Row;
  origin: Origin;
}

interface Layers {
  groups: AttachedGroup[];
  rows: Row[];
}

async function layersOf(env: Env, tenantId: string, projectId: string): Promise<Layers> {
  const groups = await attachedGroups(env, tenantId, projectId);
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM variables WHERE tenant_id = ? AND ((owner_kind = 'project' AND owner_id = ?)
        OR (owner_kind = 'group' AND owner_id IN (SELECT group_id FROM project_variable_groups WHERE tenant_id = ? AND project_id = ?)))`,
  )
    .bind(tenantId, projectId, tenantId, projectId)
    .all<Row>();
  return { groups, rows: results };
}

/**
 * ADR 0065, point 3: the groups in their order, then the project for all stages, then the project for this stage.
 * Within a group or the project the stage's own value wins over the one for all stages. Who comes later wins.
 */
function effective(layers: Layers, projectId: string, target: Target): Map<string, Winner> {
  const winners = new Map<string, Winner>();
  const take = (ownerKind: Owner["kind"], ownerId: string, stage: Stage, group?: AttachedGroup) => {
    for (const row of layers.rows) {
      if (row.owner_kind !== ownerKind || row.owner_id !== ownerId || row.stage !== stage) continue;
      winners.set(row.name, { row, origin: group ? { from: "group", stage, groupId: group.id, groupName: group.name } : { from: "project", stage } });
    }
  };
  for (const group of layers.groups) {
    take("group", group.id, "all", group);
    take("group", group.id, target, group);
  }
  take("project", projectId, "all");
  take("project", projectId, target);
  return winners;
}

export interface MatrixCell {
  origin: Origin;
  kind: Kind;
  test: boolean;
}

export interface MatrixRow {
  name: string;
  /** null: the name has no value on that stage. */
  stages: Record<Target, MatrixCell | null>;
}

export interface ProjectVariables {
  /** What the project holds itself. */
  own: Entry[];
  groups: (AttachedGroup & { variables: number })[];
  /** Every name the project sees, with where its value comes from on each stage. */
  matrix: MatrixRow[];
  limits: { variables: number; valueBytes: number };
}

/** Everything the project's page shows: its own variables, its groups, and what each stage resolves to. No secret value. */
export async function projectVariables(env: Env, tenantId: string, projectId: string, options: { plain: boolean }): Promise<ProjectVariables> {
  const layers = await layersOf(env, tenantId, projectId);
  const ownRows = layers.rows.filter((row) => row.owner_kind === "project");
  const read = options.plain && ownRows.some((row) => row.kind === "plain") ? { key: await vaultKey(env, tenantId), tenantId } : null;
  const perTarget = TARGETS.map((target) => [target, effective(layers, projectId, target)] as const);
  const names = [...new Set(layers.rows.map((row) => row.name))].sort((a, b) => a.localeCompare(b));
  return {
    own: (await Promise.all(ownRows.map((row) => toEntry(row, read)))).sort(byNameAndStage),
    groups: layers.groups.map((group) => ({ ...group, variables: layers.rows.filter((row) => row.owner_kind === "group" && row.owner_id === group.id).length })),
    matrix: names.map((name) => ({
      name,
      stages: Object.fromEntries(
        perTarget.map(([target, winners]) => {
          const winner = winners.get(name);
          return [target, winner ? { origin: winner.origin, kind: winner.row.kind, test: Boolean(winner.row.is_test) } : null];
        }),
      ) as Record<Target, MatrixCell | null>,
    })),
    limits: { variables: MAX_VARIABLES, valueBytes: MAX_VALUE_BYTES },
  };
}

export interface Delivered {
  name: string;
  value: string;
  origin: Origin;
  test: boolean;
  /** Configuration, not a secret: a log may show it. */
  plain: boolean;
  /** Which row and version the value is: changes exactly when the value, its kind or its source changes. Not a value. */
  marker: string;
}

const markerOf = (row: Row): string => `${row.id}:${row.version}:${row.kind}`;

/**
 * What a stage of a project resolves to, by name, without opening a value: enough to tell whether something changed
 * since it was last passed on (variables/sync.ts).
 */
export async function markersOf(env: Env, tenantId: string, projectId: string, target: Target): Promise<Map<string, string>> {
  const winners = effective(await layersOf(env, tenantId, projectId), projectId, target);
  return new Map([...winners].map(([name, { row }]) => [name, markerOf(row)]));
}

/**
 * The values of one project on one stage, for a program that runs there. Logged once per delivery with who received
 * it and how many names, never per value. A value that does not decrypt fails the whole delivery: a build with a
 * silently missing variable is worse than one that stops.
 */
export async function deliver(env: Env, tenantId: string, projectId: string, target: Target, actor: string, only?: (name: string) => boolean): Promise<Delivered[]> {
  const winners = effective(await layersOf(env, tenantId, projectId), projectId, target);
  // An access limited to some names never has the others opened (ADR 0080).
  if (only) for (const name of [...winners.keys()]) if (!only(name)) winners.delete(name);
  const key = winners.size ? await vaultKey(env, tenantId) : null;
  const delivered: Delivered[] = [];
  for (const [name, { row, origin }] of [...winners].sort(([a], [b]) => a.localeCompare(b))) {
    delivered.push({ name, value: key ? await open(key, bindingOf(tenantId, row), row) : "", origin, test: Boolean(row.is_test), plain: row.kind === "plain", marker: markerOf(row) });
  }
  await audit(env, tenantId, { kind: "project", id: projectId }, { action: "deliver", stage: target, actor, detail: `${delivered.length} ${delivered.length === 1 ? "Variable" : "Variablen"}` }).run();
  return delivered;
}

export interface DiffRow {
  name: string;
  a: Origin | null;
  b: Origin | null;
  /** Both stages hold the same value; null when one of them has none. Compared inside the API. */
  same: boolean | null;
}

/** What two stages of a project resolve to, name by name. No value leaves, so nothing is logged. */
export async function diffStages(env: Env, tenantId: string, projectId: string, a: Target, b: Target): Promise<DiffRow[]> {
  const layers = await layersOf(env, tenantId, projectId);
  const [left, right] = [effective(layers, projectId, a), effective(layers, projectId, b)];
  const names = [...new Set([...left.keys(), ...right.keys()])].sort((x, y) => x.localeCompare(y));
  const key = names.length ? await vaultKey(env, tenantId) : null;
  const valueOf = async (winner: Winner | undefined) => (winner && key ? open(key, bindingOf(tenantId, winner.row), winner.row) : null);
  return Promise.all(
    names.map(async (name) => {
      const [one, other] = [left.get(name), right.get(name)];
      const same = one && other ? (one.row.id === other.row.id ? true : (await valueOf(one)) === (await valueOf(other))) : null;
      return { name, a: one?.origin ?? null, b: other?.origin ?? null, same };
    }),
  );
}

export interface AuditEntry {
  id: number;
  action: string;
  name: string | null;
  stage: string | null;
  actor: string;
  detail: string | null;
  at: number;
}

export async function listAudit(env: Env, tenantId: string, owner: Owner, limit = 50): Promise<AuditEntry[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, action, name, stage, actor, detail, created_at AS at FROM variable_audit WHERE tenant_id = ? AND owner_kind = ? AND owner_id = ? ORDER BY id DESC LIMIT ?",
  )
    .bind(tenantId, owner.kind, owner.id, Math.min(Math.max(limit, 1), 200))
    .all<AuditEntry>();
  return results.map((entry) => ({ ...entry, id: Number(entry.id), at: Number(entry.at) }));
}
