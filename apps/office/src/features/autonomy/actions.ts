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
    return `Autonomie: ${LEVEL[level].label}.`;
  });
}
