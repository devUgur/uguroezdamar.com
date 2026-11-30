"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { agentsApi, isAgentsApiId } from "@/src/adapters/agents-api";
import { currentOrganizationAccess } from "@/src/server/organization-access";

const PAGE = "/settings/machines";

/** Server Actions are public endpoints: each one checks that the caller is the owner. */
async function owner(): Promise<{ actor: string; scopes: readonly string[] } | null> {
  const access = await currentOrganizationAccess();
  return access.canManage ? { actor: access.actor, scopes: ["organization:write"] } : null;
}

export interface PairingResult {
  code?: string;
  expiresAt?: number;
  error?: string;
}

/** Creates the one-time code a new machine pairs with. It is shown once and works for ten minutes. */
export async function createPairingCode(formData: FormData): Promise<PairingResult> {
  const who = await owner();
  if (!who) return { error: "Only the owner can add a machine." };
  const name = String(formData.get("name") ?? "").trim();
  const projectId = String(formData.get("projectId") ?? "");
  if (name.length < 2 || name.length > 60) return { error: "Give the machine a name of 2 to 60 characters." };
  try {
    const enrollment = await agentsApi<{ code: string; expiresAt: number }>("/api/nodes/enrollments", who.actor, { method: "POST", body: { name, projectId }, scopes: who.scopes });
    return { code: enrollment.code, expiresAt: enrollment.expiresAt };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "The pairing code could not be created." };
  }
}

/** Ends an action with a message on the page. redirect() throws, so it stays outside try/catch. */
function back(kind: "notice" | "error", message: string): never {
  revalidatePath(PAGE);
  redirect(`${PAGE}?${kind}=${encodeURIComponent(message)}`);
}

/** Removes a machine: its connection ends and it gets no more work. Its past runs stay. */
export async function removeMachine(formData: FormData): Promise<void> {
  const who = await owner();
  if (!who) back("error", "Only the owner can remove a machine.");
  const nodeId = String(formData.get("nodeId") ?? "");
  if (!isAgentsApiId(nodeId)) back("error", "Unknown machine.");
  try {
    await agentsApi(`/api/nodes/${encodeURIComponent(nodeId)}`, who.actor, { method: "DELETE", scopes: who.scopes });
  } catch (error) {
    back("error", error instanceof Error ? error.message : "The machine could not be removed.");
  }
  back("notice", "Machine removed. It gets no more work.");
}
