"use server";

import { revalidatePath } from "next/cache";
import { agentsApi, agentsApiOrigin, isAgentsApiId } from "@/src/adapters/agents-api";
import { getCurrentSession } from "@/src/adapters/session";
import { ownerAction, reason } from "@/src/adapters/viewer";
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

/** The outcome of adding an MCP device: on success the command with its token, shown this once and never again. */
export interface McpAdded {
  ok: boolean;
  message: string;
  command?: string;
}

/**
 * Adds a device that uses the platform as an MCP server (ADR 0058, B6). The token goes into the command for Claude
 * Code and is not kept by the Office; a lost one is revoked and replaced.
 */
export async function addMcpDevice(_: McpAdded | null, form: FormData): Promise<McpAdded> {
  const session = await getCurrentSession();
  if (!session?.canManage) return { ok: false, message: "Das darf nur der Owner." };
  const api = agentsApiOrigin();
  if (!api) return { ok: false, message: "Die Adresse der Agenten-API fehlt." };
  try {
    const created = await agentsApi<{ token: string }>("/api/mcp/devices", session.email, { method: "POST", body: { name: field(form, "name") }, scopes: ["providers:write"] });
    revalidatePath("/settings/machines");
    return { ok: true, message: "Gerät angelegt.", command: `claude mcp add --transport http --scope user ugur ${api}/api/mcp --header "Authorization: Bearer ${created.token}"` };
  } catch (error) {
    return { ok: false, message: reason(error) };
  }
}

/** Revokes a device's MCP token; that device loses access at once, the others keep theirs. */
export async function removeMcpDevice(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const id = field(form, "deviceId");
    if (!isAgentsApiId(id)) throw new Error("Unbekanntes Gerät.");
    await agentsApi(`/api/mcp/devices/${id}`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings/machines");
    return "Widerrufen. Das Gerät erreicht die Plattform nicht mehr.";
  });
}
