"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";

const UUID = /^[0-9a-f-]{36}$/;
const id = (form: FormData, name: string): string => {
  const value = field(form, name);
  if (!UUID.test(value)) throw new Error("Ungültige Angabe.");
  return value;
};

/** Takes a real ticket into the regression collection: its text, its project and the commit its work started from. */
export async function adoptCase(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    await agentsApi("/api/regression/cases", actor, { method: "POST", body: { taskId: id(form, "taskId"), note: field(form, "note") }, scopes });
    revalidatePath("/settings/quality");
    return "Als Aufgabe übernommen. Sie läuft in der nächsten Runde mit.";
  });
}

/** A case the owner writes himself. Without a commit it starts where the target branch of the project stands now. */
export async function createCase(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Wähle ein Projekt.");
    await agentsApi("/api/regression/cases", actor, {
      method: "POST",
      body: { projectId, title: field(form, "title"), description: field(form, "description"), acceptance: field(form, "acceptance"), baseSha: field(form, "baseSha") },
      scopes,
    });
    revalidatePath("/settings/quality");
    return "Aufgabe angelegt.";
  });
}

export async function toggleCase(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const active = field(form, "active") === "1";
    await agentsApi(`/api/regression/cases/${id(form, "caseId")}`, actor, { method: "PUT", body: { active }, scopes });
    revalidatePath("/settings/quality");
    return active ? "Aufgabe läuft wieder mit." : "Aufgabe ruht.";
  });
}

export async function removeCase(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    await agentsApi(`/api/regression/cases/${id(form, "caseId")}`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings/quality");
    return "Aufgabe entfernt. Ergebnisse früherer Runden bleiben.";
  });
}

/** Starts a round: every active case of the project as a ticket. It spends money or plan quota, so only on this click. */
export async function startRound(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Wähle ein Projekt.");
    const started = await agentsApi<{ tickets: number; started: number }>("/api/regression/rounds", actor, { method: "POST", body: { projectId, label: field(form, "label") }, scopes });
    revalidatePath("/settings/quality");
    return `Runde gestartet: ${started.tickets} Tickets, ${started.started} laufen schon. Der Rest folgt, sobald Platz ist.`;
  });
}

export async function closeRound(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const closed = await agentsApi<{ left: string[] }>(`/api/regression/rounds/${id(form, "roundId")}/close`, actor, { method: "POST", scopes });
    revalidatePath("/settings/quality");
    return closed.left.length ? `Runde abgeschlossen. Diese Branches ließen sich nicht entfernen: ${closed.left.join(", ")}` : "Runde abgeschlossen: Pull Requests geschlossen, Branches entfernt.";
  });
}
