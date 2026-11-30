"use server";

import { revalidatePath } from "next/cache";
import { agentsApi, isAgentsApiId } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, type ActionState } from "@/src/lib/action";
import { USER_CODE } from "./setup";

/** The owner's decision on a machine that asked to be connected: approve it with a name and a scope, or deny it. */
export async function decideLink(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const code = field(form, "userCode");
    if (!USER_CODE.test(code)) throw new Error("Das ist kein gültiger Code.");
    const approve = field(form, "decision") === "approve";
    await agentsApi(`/api/nodes/links/${code}/${approve ? "approve" : "deny"}`, actor, {
      method: "POST",
      body: approve ? { name: field(form, "name"), projectId: field(form, "projectId") } : {},
      scopes,
    });
    revalidatePath("/settings/machines", "layout");
    return approve ? "Freigegeben. Der Rechner verbindet sich jetzt selbst." : "Abgelehnt. Es wurde nichts verbunden.";
  });
}

/** Ends a machine's connection; it gets no more work. Its past runs stay. */
export async function removeMachine(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const id = field(form, "nodeId");
    if (!isAgentsApiId(id)) throw new Error("Unbekannter Rechner.");
    await agentsApi(`/api/nodes/${id}`, actor, { method: "DELETE", scopes });
    revalidatePath("/", "layout");
    return "Rechner entfernt. Er bekommt keine Aufträge mehr.";
  });
}
