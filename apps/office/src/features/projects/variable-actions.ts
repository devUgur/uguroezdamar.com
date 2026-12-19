"use server";

import { revalidatePath } from "next/cache";
import { agentsApi, isAgentsApiId } from "@/src/adapters/agents-api";
import { getCurrentSession } from "@/src/adapters/session";
import { ownerAction, reason } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { isTarget, isVaultStage, ownerPath, STAGE_LABELS, VARIABLE_NAME, type ProjectVariablesView, type VariableOwner, type VaultStage } from "./variable-types";

/** The vault's actions (ADR 0065). Each one checks the owner's session and asserts `variables:write`, nothing more. */
const SCOPE = "variables:write";

function ownerOf(form: FormData): VariableOwner {
  const kind = field(form, "ownerKind");
  const id = field(form, "ownerId");
  if (kind === "project" && PROJECT_ID.test(id)) return { kind, id };
  if (kind === "group" && isAgentsApiId(id)) return { kind, id };
  throw new Error("Unbekanntes Projekt oder unbekannte Gruppe.");
}

function projectOf(form: FormData): string {
  const id = field(form, "projectId");
  if (!PROJECT_ID.test(id)) throw new Error("Ungültiges Projekt.");
  return id;
}

function nameOf(form: FormData): string {
  const name = field(form, "name").toUpperCase();
  if (!VARIABLE_NAME.test(name)) throw new Error("Name: Großbuchstaben, Ziffern und Unterstrich, keine Ziffer am Anfang.");
  return name;
}

function stageOf(form: FormData): VaultStage {
  const stage = field(form, "stage");
  if (!isVaultStage(stage)) throw new Error("Unbekannte Stufe.");
  return stage;
}

function refresh(): void {
  revalidatePath("/settings/projects", "layout");
  revalidatePath("/settings/variables");
}

/** Sets a value. It is taken as typed: a key may begin or end with characters a trim would remove. */
export async function setVariable(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const [owner, name, stage] = [ownerOf(form), nameOf(form), stageOf(form)];
    const raw = form.get("value");
    const value = typeof raw === "string" ? raw.replace(/\r\n/g, "\n") : "";
    if (!value.trim()) return "Der Wert fehlt.";
    const note = field(form, "note");
    const result = await agentsApi<{ outcome: string; version: number }>(`${ownerPath(owner)}/${name}`, actor, {
      method: "PUT",
      scopes,
      body: { stage, value, kind: field(form, "kind") === "plain" ? "plain" : "secret", test: form.get("test") === "on", ...(note ? { note } : {}) },
    });
    refresh();
    if (result.outcome === "unchanged") return `${name} (${STAGE_LABELS[stage]}) ist unverändert.`;
    return `${name} (${STAGE_LABELS[stage]}) gespeichert, Fassung ${result.version}.`;
  });
}

export async function deleteVariable(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const [owner, name, stage] = [ownerOf(form), nameOf(form), stageOf(form)];
    await agentsApi(`${ownerPath(owner)}/${name}?stage=${stage}`, actor, { method: "DELETE", scopes });
    refresh();
    return `${name} (${STAGE_LABELS[stage]}) gelöscht.`;
  });
}

export async function restoreVariable(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const [owner, name, stage] = [ownerOf(form), nameOf(form), stageOf(form)];
    const version = Number(field(form, "version"));
    if (!Number.isInteger(version) || version < 1) throw new Error("Unbekannte Fassung.");
    const result = await agentsApi<{ outcome: string; version: number }>(`${ownerPath(owner)}/${name}/restore`, actor, { method: "POST", scopes, body: { stage, version } });
    refresh();
    return result.outcome === "unchanged" ? `Fassung ${version} ist schon der aktuelle Wert.` : `Fassung ${version} gilt wieder, als Fassung ${result.version}.`;
  });
}

export interface Revealed {
  ok: boolean;
  message: string;
  value?: string;
}

/** Shows one value to the owner. The API logs every call; the office keeps the value nowhere. */
export async function revealVariable(owner: VariableOwner, name: string, stage: string, version?: number): Promise<Revealed> {
  const session = await getCurrentSession();
  if (!session?.canManage) return { ok: false, message: "Werte sieht nur der Owner." };
  const known = owner.kind === "project" ? PROJECT_ID.test(owner.id) : owner.kind === "group" && isAgentsApiId(owner.id);
  if (!known || !VARIABLE_NAME.test(name) || !isVaultStage(stage) || (version !== undefined && !Number.isInteger(version))) return { ok: false, message: "Unbekannte Variable." };
  try {
    const answer = await agentsApi<{ value: string }>(`${ownerPath({ kind: owner.kind, id: owner.id })}/${name}/reveal`, session.email, { method: "POST", scopes: [SCOPE], body: { stage, ...(version ? { version } : {}) } });
    return { ok: true, message: "Aufgedeckt und protokolliert.", value: answer.value };
  } catch (error) {
    return { ok: false, message: reason(error) };
  }
}

/** The project's groups in their order, read fresh so a change builds on what is stored now. */
async function groupIdsOf(projectId: string, actor: string, scopes: readonly string[]): Promise<string[]> {
  return (await agentsApi<ProjectVariablesView>(`/api/projects/${projectId}/variables`, actor, { scopes })).groups.map((group) => group.id);
}

/** Includes a group, removes it, or moves it one place up: a later group wins over an earlier one. */
export async function changeProjectGroups(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const projectId = projectOf(form);
    const groupId = field(form, "groupId");
    const change = field(form, "change");
    if (!isAgentsApiId(groupId)) return "Welche Gruppe?";
    const current = await groupIdsOf(projectId, actor, scopes);
    const index = current.indexOf(groupId);
    let next = current;
    if (change === "attach" && index === -1) next = [...current, groupId];
    else if (change === "detach") next = current.filter((id) => id !== groupId);
    else if (change === "up" && index > 0) next = [...current.slice(0, index - 1), groupId, current[index - 1] ?? "", ...current.slice(index + 1)];
    await agentsApi(`/api/projects/${projectId}/variable-groups`, actor, { method: "PUT", scopes, body: { groupIds: next } });
    refresh();
    return change === "attach" ? "Gruppe eingebunden." : change === "detach" ? "Gruppe gelöst. Ihre Variablen gelten hier nicht mehr." : "Reihenfolge geändert.";
  });
}

export interface TokenCreated {
  ok: boolean;
  message: string;
  token?: string;
}

/** Creates a read token for CI. It is shown once, in the answer to this form, and stored nowhere by the office. */
export async function createReadToken(_: TokenCreated | null, form: FormData): Promise<TokenCreated> {
  const session = await getCurrentSession();
  if (!session?.canManage) return { ok: false, message: "Das darf nur der Owner." };
  try {
    const stage = field(form, "stage");
    if (!isTarget(stage)) return { ok: false, message: "Ein Token gilt für genau eine Stufe." };
    const days = Number(field(form, "days")) || 90;
    const created = await agentsApi<{ token: string }>(`/api/projects/${projectOf(form)}/variable-tokens`, session.email, { method: "POST", scopes: [SCOPE], body: { name: field(form, "name"), stage, days } });
    refresh();
    return { ok: true, message: "Token angelegt.", token: created.token };
  } catch (error) {
    return { ok: false, message: reason(error) };
  }
}

export async function revokeReadToken(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const id = field(form, "tokenId");
    if (!isAgentsApiId(id)) throw new Error("Unbekanntes Token.");
    await agentsApi(`/api/projects/${projectOf(form)}/variable-tokens/${id}`, actor, { method: "DELETE", scopes });
    refresh();
    return "Widerrufen. Wer es benutzt, liest ab jetzt nichts mehr.";
  });
}

export async function createVariableGroup(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const name = field(form, "name");
    const note = field(form, "note");
    await agentsApi("/api/variable-groups", actor, { method: "POST", scopes, body: { name, ...(note ? { note } : {}) } });
    refresh();
    return `Gruppe „${name}“ angelegt.`;
  });
}

export async function deleteVariableGroup(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const id = field(form, "groupId");
    if (!isAgentsApiId(id)) throw new Error("Unbekannte Gruppe.");
    await agentsApi(`/api/variable-groups/${id}`, actor, { method: "DELETE", scopes });
    refresh();
    return "Gruppe gelöscht, mit ihren Variablen.";
  });
}
