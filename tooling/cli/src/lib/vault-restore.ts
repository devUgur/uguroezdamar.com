import type { BackupPayload, BackupVariable } from "../../../../apps/api/src/variables/backup-format.ts";

/**
 * What a restore does and what a verification finds (ADR 0075). Pure: the command reads the live vault's names and
 * versions, hands them in and carries out the steps. Nothing here prints or returns a value except inside a `set`
 * step, which goes to the API and nowhere else.
 */
export interface LiveVault {
  /** Ids of the projects the API knows. */
  projects: readonly string[];
  groups: readonly { id: string; name: string }[];
  /** Project id → ids of the groups it includes, in order. */
  attached: Readonly<Record<string, readonly string[]>>;
}

export type RestoreStep =
  | { kind: "group"; backupId: string; name: string; note: string | null }
  | { kind: "set"; owner: { kind: "project"; id: string } | { kind: "group"; backupId: string }; variable: BackupVariable }
  | { kind: "attach"; projectId: string; backupGroupIds: string[] };

export interface RestorePlan {
  steps: RestoreStep[];
  /** Projects of the backup the API does not know: their variables are left out, and said so. */
  missingProjects: { id: string; name: string; variables: number }[];
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Brings the live vault to what the backup holds: missing groups are created, every value is set (an equal one
 * changes nothing), and a project's groups are set to the backup's order. Nothing is deleted.
 */
export function restorePlan(payload: BackupPayload, live: LiveVault): RestorePlan {
  const steps: RestoreStep[] = [];
  const known = new Set(live.projects);
  const liveGroup = (backupId: string): string | null => {
    const name = payload.groups.find((group) => group.id === backupId)?.name;
    return name ? (live.groups.find((group) => sameName(group.name, name))?.id ?? null) : null;
  };
  for (const group of payload.groups) if (!live.groups.some((existing) => sameName(existing.name, group.name))) steps.push({ kind: "group", backupId: group.id, name: group.name, note: group.note });
  for (const variable of payload.variables) {
    if (variable.ownerKind === "group") steps.push({ kind: "set", owner: { kind: "group", backupId: variable.ownerId }, variable });
    else if (known.has(variable.ownerId)) steps.push({ kind: "set", owner: { kind: "project", id: variable.ownerId }, variable });
  }
  const wanted = new Map<string, string[]>();
  for (const attachment of [...payload.attachments].sort((a, b) => a.position - b.position)) wanted.set(attachment.projectId, [...(wanted.get(attachment.projectId) ?? []), attachment.groupId]);
  for (const [projectId, backupGroupIds] of wanted) {
    if (!known.has(projectId)) continue;
    const now = live.attached[projectId] ?? [];
    const then = backupGroupIds.map(liveGroup);
    if (then.length !== now.length || then.some((id, index) => id !== now[index])) steps.push({ kind: "attach", projectId, backupGroupIds });
  }
  const missingProjects = payload.projects
    .filter((project) => !known.has(project.id))
    .map((project) => ({ id: project.id, name: project.name, variables: payload.variables.filter((variable) => variable.ownerKind === "project" && variable.ownerId === project.id).length }));
  return { steps, missingProjects };
}

export interface LiveEntry {
  name: string;
  stage: string;
  version: number;
}

export interface Difference {
  owner: string;
  name: string;
  stage: string;
  /** missing: in the backup, not live. extra: live, not in the backup. version: both, at different versions. */
  kind: "missing" | "extra" | "version";
}

/** Compares the backup with the live vault by owner, name, stage and version. Values are not looked at. */
export function compare(payload: BackupPayload, live: ReadonlyMap<string, readonly LiveEntry[]>): Difference[] {
  const out: Difference[] = [];
  const ownerOf = (variable: BackupVariable) => (variable.ownerKind === "project" ? `project:${variable.ownerId}` : `group:${payload.groups.find((group) => group.id === variable.ownerId)?.name ?? variable.ownerId}`);
  const seen = new Set<string>();
  for (const variable of payload.variables) {
    const owner = ownerOf(variable);
    seen.add(`${owner}\n${variable.name}\n${variable.stage}`);
    const found = live.get(owner)?.find((entry) => entry.name === variable.name && entry.stage === variable.stage);
    if (!found) out.push({ owner, name: variable.name, stage: variable.stage, kind: "missing" });
    else if (found.version !== variable.version) out.push({ owner, name: variable.name, stage: variable.stage, kind: "version" });
  }
  for (const [owner, entries] of live) for (const entry of entries) if (!seen.has(`${owner}\n${entry.name}\n${entry.stage}`)) out.push({ owner, name: entry.name, stage: entry.stage, kind: "extra" });
  return out.sort((a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name) || a.stage.localeCompare(b.stage));
}
