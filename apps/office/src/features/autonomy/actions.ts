"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { LEVEL, type Level } from "./types";

/** How independently the agents work in a project. The API checks the version. */
export async function setAutonomy(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    const level = field(form, "level") as Level;
    if (!PROJECT_ID.test(projectId) || !LEVEL[level]) throw new Error("Ungültige Angabe.");
    await agentsApi(`/api/projects/${projectId}/policy`, actor, { method: "PUT", body: { level, version: Number(field(form, "version")) }, scopes });
    revalidatePath("/settings/autonomy");
    return `Stufe: ${LEVEL[level].label}.`;
  });
}

/** Holds one employee below the level of the projects, everywhere; "none" removes the limit (ADR 0054). */
export async function setLimit(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const agentId = field(form, "agentId");
    const chosen = field(form, "level");
    const level = chosen === "none" ? null : (chosen as Level);
    if (!PROJECT_ID.test(agentId) || (level !== null && !LEVEL[level])) throw new Error("Ungültige Angabe.");
    await agentsApi(`/api/agents/${agentId}/policy`, actor, { method: "PUT", body: { projectId: null, level, version: Number(field(form, "version")) }, scopes });
    revalidatePath("/settings/autonomy");
    return level ? `Grenze: höchstens ${LEVEL[level].label}.` : "Grenze entfernt.";
  });
}

/** How long a question waits for the owner before the platform answers it with its proposal (ADR 0067). The mode itself is set on the project's page. */
export async function setGrace(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    const graceMinutes = Number(field(form, "value"));
    if (!PROJECT_ID.test(projectId)) throw new Error("Ungültige Angabe.");
    if (!Number.isInteger(graceMinutes) || graceMinutes < 0) throw new Error("Ungültige Frist.");
    await agentsApi(`/api/projects/${projectId}/autopilot`, actor, { method: "PUT", body: { graceMinutes }, scopes });
    revalidatePath("/settings/autonomy");
    return "Frist gespeichert.";
  });
}
