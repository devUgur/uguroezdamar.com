"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, lines, PROJECT_ID, type ActionState } from "@/src/lib/action";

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
    // The skill check (E16): the round's tickets work without this built-in skill.
    const without = field(form, "without");
    if (without && !/^[a-z0-9-]{1,64}$/.test(without)) throw new Error("Ungültiger Skill.");
    const started = await agentsApi<{ tickets: number; started: number }>("/api/regression/rounds", actor, { method: "POST", body: { projectId, label: field(form, "label"), ...(without ? { withoutSkills: [without] } : {}) }, scopes });
    revalidatePath("/settings/quality");
    return `Runde gestartet${without ? ` ohne ${without}` : ""}: ${started.tickets} Tickets, ${started.started} laufen schon. Der Rest folgt, sobald Platz ist.`;
  });
}

export async function closeRound(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const closed = await agentsApi<{ left: string[] }>(`/api/regression/rounds/${id(form, "roundId")}/close`, actor, { method: "POST", scopes });
    revalidatePath("/settings/quality");
    return closed.left.length ? `Runde abgeschlossen. Diese Branches ließen sich nicht entfernen: ${closed.left.join(", ")}` : "Runde abgeschlossen: Pull Requests geschlossen, Branches entfernt.";
  });
}

// Retrieval collection (knowledge plan, W1) ----------------------------------------------------------------------

/** A question of the owner with the sources the search must find; it counts at once. */
export async function addRetrievalCase(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Wähle ein Projekt.");
    await agentsApi("/api/retrieval/cases", actor, { method: "POST", body: { projectId, question: field(form, "question"), expected: lines(form, "expected") }, scopes });
    revalidatePath("/settings/quality");
    return "Frage angelegt. Sie zählt in der nächsten Messung.";
  });
}

/** Confirms a proposal (with the sources as edited) or rejects it; a rejected question is not proposed again. */
export async function decideRetrievalCase(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const status = field(form, "status") === "rejected" ? "rejected" : "confirmed";
    const expected = lines(form, "expected");
    await agentsApi(`/api/retrieval/cases/${id(form, "caseId")}`, actor, { method: "PUT", body: { status, ...(expected.length ? { expected } : {}) }, scopes });
    revalidatePath("/settings/quality");
    return status === "rejected" ? "Verworfen. Diese Frage wird nicht wieder vorgeschlagen." : "Bestätigt. Sie zählt in der nächsten Messung.";
  });
}

export async function removeRetrievalCase(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    await agentsApi(`/api/retrieval/cases/${id(form, "caseId")}`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings/quality");
    return "Frage entfernt. Frühere Messungen bleiben.";
  });
}

/** Reads the runs of the last 30 days for searches after which an agent still read files. */
export async function proposeRetrievalCases(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Wähle ein Projekt.");
    const { added } = await agentsApi<{ added: number }>("/api/retrieval/propose", actor, { method: "POST", body: { projectId }, scopes });
    revalidatePath("/settings/quality");
    return added ? `${added} neue Vorschläge aus den Läufen.` : "Keine neuen Vorschläge in den Läufen der letzten 30 Tage.";
  });
}

/** Switches the reranker or the context per chunk of a project's search; context starts a full indexing run. */
export async function setSearchFeature(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Wähle ein Projekt.");
    const feature = field(form, "feature");
    if (feature !== "rerank" && feature !== "context") throw new Error("Unbekannter Schalter.");
    const on = field(form, "on") === "1";
    const changed = await agentsApi<{ reindex: boolean }>("/api/retrieval/features", actor, { method: "PUT", body: { projectId, [feature]: on }, scopes });
    revalidatePath("/settings/quality");
    const name = feature === "rerank" ? "Reranker" : "Kontext je Abschnitt";
    return `${name} ${on ? "an" : "aus"}.${changed.reindex ? " Das Wissen des Projekts wird jetzt neu indexiert; danach messen." : ""}`;
  });
}

/** Measures the search now: one embedding per question, no model. */
export async function runRetrievalRound(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Wähle ein Projekt.");
    const round = await agentsApi<{ cases: number; recallAt8: number | null; mrr: number | null }>("/api/retrieval/rounds", actor, { method: "POST", body: { projectId, label: field(form, "label") }, scopes });
    revalidatePath("/settings/quality");
    const share = (value: number | null) => (value === null ? "–" : `${Math.round(value * 100)} %`);
    return `Gemessen: ${round.cases} Fragen, Recall@8 ${share(round.recallAt8)}, MRR ${round.mrr === null ? "–" : round.mrr.toLocaleString("de-DE")}.`;
  });
}
