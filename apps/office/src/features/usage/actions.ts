"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { getRun } from "./queries";
import type { RunTrace } from "./types";

/** An empty field means "use the default": the API stores null. */
function numberOrNull(form: FormData, name: string): number | null {
  const raw = field(form, name).replace(",", ".");
  if (raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new Error("Limits müssen Zahlen sein.");
  return value;
}

/** The owner's limits for everything, or for one project. */
export async function saveLimits(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId") || null;
    if (projectId && !PROJECT_ID.test(projectId)) throw new Error("Ungültiges Projekt.");
    const body = { projectId, dailyUsd: numberOrNull(form, "dailyUsd"), ticketUsd: numberOrNull(form, "ticketUsd"), maxParallel: numberOrNull(form, "maxParallel"), version: Number(field(form, "version")) || 0 };
    await agentsApi("/api/limits", actor, { method: "PUT", body, scopes });
    revalidatePath("/settings", "layout");
    return "Limits gespeichert.";
  });
}

/** The steps of one run, loaded when a row is opened. The query checks the session. */
export async function loadRun(id: string): Promise<{ trace: RunTrace | null; error: string | null }> {
  return getRun(id);
}
