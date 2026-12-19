"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { isCapabilityId, isConnectionId, STATE, type Connection } from "./connection-types";

/** Connections and bindings are the owner's to change (structure plan S6); each action asserts this scope and nothing more. */
const SCOPE = "organization:write";

function refresh(): void {
  revalidatePath("/settings/connections");
  revalidatePath("/settings/projects", "layout");
}

/** Asks the provider behind one connection now. The answer is the connection as it then stands, never a value. */
export async function checkConnection(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const id = field(form, "connectionId");
    if (!isConnectionId(id)) throw new Error("Unbekannte Verbindung.");
    const { connection, checked } = await agentsApi<{ connection: Connection; checked: boolean }>("/api/connections/check", actor, { method: "POST", scopes, body: { id } });
    refresh();
    if (!checked) return `${connection.label}: Hier gibt es nichts zu prüfen; der Zustand ist der, den die Plattform gerade sieht.`;
    if (connection.state === "error") throw new Error(connection.reason ?? `${connection.label} ist gestört.`);
    return `${connection.label}: ${STATE[connection.state].label}.`;
  });
}

/** Binds a capability of a project to one connection, or lifts the binding with an empty choice. */
export async function bindCapability(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(SCOPE, async ({ actor, scopes }) => {
    const [projectId, capability, connectionId] = [field(form, "projectId"), field(form, "capability"), field(form, "connectionId")];
    if (!PROJECT_ID.test(projectId)) throw new Error("Ungültiges Projekt.");
    if (!isCapabilityId(capability)) throw new Error("Unbekannte Fähigkeit.");
    if (connectionId && !isConnectionId(connectionId)) throw new Error("Unbekannte Verbindung.");
    await agentsApi(`/api/projects/${projectId}/bindings/${capability}`, actor, { method: "PUT", scopes, body: { connectionId: connectionId || null } });
    refresh();
    return connectionId ? "Gebunden." : "Bindung gelöst; es gilt wieder, was das Projekt zeigt.";
  });
}
