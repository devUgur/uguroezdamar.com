"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, lines, type ActionState } from "@/src/lib/action";

function entityId(form: FormData): string {
  const id = field(form, "id").toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 40) throw new Error("Ungültige Kennung: nur Kleinbuchstaben, Ziffern und Bindestriche.");
  return id;
}

const profile = (form: FormData) => ({ name: field(form, "name"), purpose: field(form, "purpose"), responsibilities: lines(form, "responsibilities"), capabilities: lines(form, "capabilities") });

export async function createRole(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const body = { id: entityId(form), departmentId: field(form, "departmentId"), ...profile(form) };
    await agentsApi("/api/organization/roles", actor, { method: "POST", body, scopes });
    revalidatePath("/settings/organization");
    return `Rollenprofil „${body.name}“ angelegt. Ausführbar wird es erst mit einer Laufzeit im Code.`;
  });
}

export async function updateRole(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    await agentsApi(`/api/organization/roles/${entityId(form)}`, actor, { method: "PATCH", body: { version: Number(field(form, "version")), ...profile(form) }, scopes });
    revalidatePath("/settings/organization");
    return "Rollenprofil als neue Version gespeichert.";
  });
}

/** Name and whether somebody works; the desk keeps its place, the office arranges the rooms itself (ADR 0047). */
export async function updateInstance(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const body = { version: Number(field(form, "version")), name: field(form, "name"), active: field(form, "active") === "true", deskX: Number(field(form, "deskX")), deskY: Number(field(form, "deskY")) };
    await agentsApi(`/api/organization/instances/${entityId(form)}`, actor, { method: "PATCH", body, scopes });
    revalidatePath("/", "layout");
    return `${body.name} gespeichert.`;
  });
}
