"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { agentsApi, isAgentsApiId } from "@/src/adapters/agents-api";
import { currentOrganizationAccess } from "@/src/server/organization-access";
import { USER_CODE } from "./setup";

const PAGE = "/settings/machines";

/** Server Actions are public endpoints: each one checks that the caller is the owner. */
async function owner(): Promise<{ actor: string; scopes: readonly string[] } | null> {
  const access = await currentOrganizationAccess();
  return access.canManage ? { actor: access.actor, scopes: ["organization:write"] } : null;
}

/** Ends an action with a message on a page. redirect() throws, so it stays outside try/catch. */
function back(path: string, kind: "notice" | "error", message: string): never {
  revalidatePath(PAGE);
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(message)}`);
}

/** The owner's decision on a machine that asked to be connected: approve it with a name and a scope, or deny it. */
export async function decideLink(formData: FormData): Promise<void> {
  const userCode = String(formData.get("userCode") ?? "");
  const here = `${PAGE}/link?code=${encodeURIComponent(userCode)}`;
  const who = await owner();
  if (!who) back(here, "error", "Only the owner can connect machines.");
  if (!USER_CODE.test(userCode)) back(PAGE, "error", "This is not a valid code.");
  const approve = formData.get("decision") === "approve";
  try {
    await agentsApi(`/api/nodes/links/${userCode}/${approve ? "approve" : "deny"}`, who.actor, {
      method: "POST",
      body: approve ? { name: String(formData.get("name") ?? "").trim(), projectId: String(formData.get("projectId") ?? "") } : {},
      scopes: who.scopes,
    });
  } catch (error) {
    back(here, "error", error instanceof Error ? error.message : "The decision could not be saved.");
  }
  back(here, "notice", approve ? "Machine approved." : "Request denied.");
}

/** Removes a machine: its connection ends and it gets no more work. Its past runs stay. */
export async function removeMachine(formData: FormData): Promise<void> {
  const who = await owner();
  if (!who) back(PAGE, "error", "Only the owner can remove a machine.");
  const nodeId = String(formData.get("nodeId") ?? "");
  if (!isAgentsApiId(nodeId)) back(PAGE, "error", "Unknown machine.");
  try {
    await agentsApi(`/api/nodes/${encodeURIComponent(nodeId)}`, who.actor, { method: "DELETE", scopes: who.scopes });
  } catch (error) {
    back(PAGE, "error", error instanceof Error ? error.message : "The machine could not be removed.");
  }
  back(PAGE, "notice", "Machine removed. It gets no more work.");
}
