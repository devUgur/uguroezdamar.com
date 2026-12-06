"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, type ActionState } from "@/src/lib/action";

const SERVER_ID = /^[0-9a-f-]{36}$/;

function serverId(form: FormData): string {
  const id = field(form, "serverId");
  if (!SERVER_ID.test(id)) throw new Error("Ungültiger Server.");
  return id;
}

/** What both forms send: the roles ticked, the mode and whether strict projects may use the server. */
const settings = (form: FormData) => ({
  agents: form.getAll("agents").map(String),
  mode: field(form, "mode") === "read" ? "read" : "ask",
  strictOk: form.get("strictOk") === "on",
});

/** Connects a remote MCP server; the API reads its tools at once. The token goes straight to the API and is stored encrypted there. */
export async function connectToolServer(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const created = await agentsApi<{ tools: unknown[]; lastError: string | null }>("/api/tool-servers", actor, {
      method: "POST",
      body: { name: field(form, "name"), label: field(form, "label") || field(form, "name"), url: field(form, "url"), token: field(form, "token"), ...settings(form) },
      scopes,
    });
    revalidatePath("/settings/tools");
    return created.lastError ? `Verbunden, aber die Werkzeuge ließen sich nicht lesen: ${created.lastError}` : `Verbunden: ${created.tools.length} Werkzeuge gelesen.`;
  });
}

export async function updateToolServer(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const token = field(form, "token");
    await agentsApi(`/api/tool-servers/${serverId(form)}`, actor, { method: "PUT", body: { ...settings(form), enabled: form.get("enabled") === "on", ...(token ? { token } : {}) }, scopes });
    revalidatePath("/settings/tools");
    return "Gespeichert. Es gilt ab dem nächsten Lauf.";
  });
}

export async function refreshToolServer(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const server = await agentsApi<{ tools: unknown[]; lastError: string | null }>(`/api/tool-servers/${serverId(form)}/refresh`, actor, { method: "POST", scopes });
    revalidatePath("/settings/tools");
    if (server.lastError) throw new Error(server.lastError);
    return `${server.tools.length} Werkzeuge gelesen.`;
  });
}

export async function removeToolServer(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    await agentsApi(`/api/tool-servers/${serverId(form)}`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings/tools");
    return "Server getrennt.";
  });
}
