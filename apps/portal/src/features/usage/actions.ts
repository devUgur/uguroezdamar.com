"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { agentsApi } from "@/src/adapters/agents-api";
import { currentOrganizationAccess } from "@/src/server/organization-access";

/** Ends an action with a message on the page. redirect() throws, so it stays outside try/catch. */
function back(kind: "notice" | "error", message: string): never {
  revalidatePath("/usage");
  redirect(`/usage?${kind}=${encodeURIComponent(message)}#limits-title`);
}

/** An empty field means "use the default": the API stores null. */
function numberOrNull(formData: FormData, name: string): number | null {
  const raw = String(formData.get(name) ?? "").trim().replace(",", ".");
  return raw === "" ? null : Number(raw);
}

/** Saves the owner's limits for all projects. Server Actions are public endpoints: the owner check happens here. */
export async function saveLimits(formData: FormData): Promise<void> {
  const access = await currentOrganizationAccess();
  if (!access.canManage) back("error", "Only the owner can change limits.");
  const body = {
    dailyUsd: numberOrNull(formData, "dailyUsd"),
    ticketUsd: numberOrNull(formData, "ticketUsd"),
    maxParallel: numberOrNull(formData, "maxParallel"),
    version: Number(formData.get("version") ?? 0),
  };
  if ([body.dailyUsd, body.ticketUsd, body.maxParallel].some((value) => value !== null && !Number.isFinite(value))) back("error", "Limits must be numbers.");
  try {
    await agentsApi("/api/limits", access.actor, { method: "PUT", body, scopes: ["organization:write"] });
  } catch (error) {
    back("error", error instanceof Error ? error.message : "Limits could not be saved.");
  }
  back("notice", "Limits saved.");
}
