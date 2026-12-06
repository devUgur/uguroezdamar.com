"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { isMode, MODE } from "@/src/lib/mode";

/**
 * Sets how a project runs (structure plan S1): the API writes the autopilot's switch and the level together. Picking
 * the mode a paused project already has switches it on again.
 */
export async function setProjectMode(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    const mode = field(form, "mode");
    if (!PROJECT_ID.test(projectId) || !isMode(mode)) throw new Error("Ungültige Angabe.");
    const result = await agentsApi<{ merged?: number; waiting?: number }>(`/api/projects/${projectId}/mode`, actor, { method: "PUT", body: { mode }, scopes });
    revalidatePath("/settings", "layout");
    const merged = result.merged ? ` ${result.merged === 1 ? "Ein wartendes Ticket" : `${result.merged} wartende Tickets`} gemergt.` : "";
    const waiting = result.waiting ? ` ${result.waiting === 1 ? "Ein Ticket wartet" : `${result.waiting} Tickets warten`} weiter auf deinen Merge; der Grund steht am Ticket.` : "";
    return `Betriebsart: ${MODE[mode].label}.${merged}${waiting}`;
  });
}
