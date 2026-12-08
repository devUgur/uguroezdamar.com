"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { agentsApi, isAgentsApiId } from "@/src/adapters/agents-api";
import { getCurrentSession } from "@/src/adapters/session";
import { officeOrigin, ownerAction, reason } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { chatHref } from "@/src/lib/place";
import { coderLabel, isCoderId } from "@/src/lib/seat";
import { fetchConnections } from "./queries";
import { rankOrder } from "./rank";
import type { Connections, Project } from "./types";

function projectId(form: FormData): string {
  const id = field(form, "projectId");
  if (!PROJECT_ID.test(id)) throw new Error("Ungültiges Projekt.");
  return id;
}

/** What the office asks for when one opens the way to connect repositories. */
export async function loadConnections(): Promise<Connections | { error: string }> {
  const session = await getCurrentSession();
  if (!session) return { error: "Nicht angemeldet. Bitte die Seite neu laden." };
  return { ...(await fetchConnections(session.email)), canManage: session.canManage };
}

export async function registerProject(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const repo = field(form, "repo");
    const { created } = await agentsApi<{ created: boolean }>("/api/projects", actor, { method: "POST", body: { repo } });
    revalidatePath("/", "layout");
    return created ? `${repo} ist jetzt ein Projekt.` : `${repo} war schon ein Projekt und ist aktualisiert.`;
  });
}

/** A new conversation in this project's repository. */
export async function startProjectChat(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const thread = await agentsApi<{ id: string }>("/api/threads", actor, { method: "POST", body: { projectId: projectId(form) } });
    if (!isAgentsApiId(thread.id)) throw new Error("Unerwartete Antwort der API.");
    redirect(chatHref(thread.id, projectId(form)));
  });
}

/** GitHub's page for installing the app; it sends the browser back to where one started when that is done. */
export async function connectGithub(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const { url } = await agentsApi<{ url: string }>("/api/github/connect", actor, { method: "POST", body: { returnTo: `${await officeOrigin()}${field(form, "from") === "office" ? "/?view=projects" : "/settings/projects"}` } });
    if (!url.startsWith("https://github.com/apps/")) throw new Error("Unerwartete Antwort der API.");
    redirect(url);
  });
}

/** Prepares the one-click registration of the platform's GitHub App (ADR 0046); the browser posts it to GitHub. */
export async function startGithubApp(): Promise<{ action: string; manifest: string } | { error: string }> {
  try {
    let started: { action: string; manifest: string } | null = null;
    const state = await ownerAction("github:write", async ({ actor, scopes }) => {
      started = await agentsApi<{ action: string; manifest: string }>("/api/github/app/manifest", actor, { method: "POST", body: { returnTo: `${await officeOrigin()}/settings/projects` }, scopes });
      return "";
    });
    const target = started as { action: string; manifest: string } | null;
    if (!state.ok || !target) return { error: state.message };
    if (!/^https:\/\/github\.com\/(organizations\/[A-Za-z0-9-]+\/)?settings\/apps\/new\?state=/.test(target.action)) return { error: "Unerwartete Antwort der API." };
    return target;
  } catch (error) {
    return { error: reason(error) };
  }
}

/** Which model providers may see a project's content (ADR 0033); empty follows the repository. */
export async function setModelPolicy(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const value = field(form, "modelPolicy");
    const modelPolicy = value === "strict" || value === "open" ? value : null;
    await agentsApi(`/api/projects/${projectId(form)}`, actor, { method: "PATCH", body: { modelPolicy }, scopes });
    revalidatePath("/settings/projects", "layout");
    return modelPolicy === "open" ? "Offen: alle Anbieter mit Schlüssel dürfen dieses Projekt sehen." : modelPolicy === "strict" ? "Streng: nur Anbieter ohne Datenauswertung." : "Die Richtlinie folgt wieder dem Repository.";
  });
}

/** Where the project's tickets are implemented (ADR 0055); empty returns to the default, machines first. */
export async function setPlacement(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const value = field(form, "placement");
    const placement = value === "local-only" || value === "cloud-only" ? value : null;
    await agentsApi(`/api/projects/${projectId(form)}`, actor, { method: "PATCH", body: { placement }, scopes });
    revalidatePath("/settings/projects", "layout");
    return placement === "local-only"
      ? "Nur auf deinen Rechnern: Ein Ticket wartet, bis einer frei ist."
      : placement === "cloud-only"
        ? "Nur in der Cloud: Tickets und Gespräche dieses Projekts laufen nicht auf deinen Rechnern."
        : "Zuerst deine Rechner, sonst die Cloud.";
  });
}

/** The coding CLI that works on this project on the owner's machines (ADR 0052); empty lets the platform choose. */
export async function setCoder(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const value = field(form, "coder");
    const coder = isCoderId(value) ? value : null;
    await agentsApi(`/api/projects/${projectId(form)}`, actor, { method: "PATCH", body: { coder }, scopes });
    revalidatePath("/settings/projects", "layout");
    return coder ? `Dieses Projekt geht auf deinen Rechnern nur an ${coderLabel(coder)}.` : "Die Plattform wählt das Coding-CLI.";
  });
}

/**
 * What kind of project it is (ADR 0058, B1): type, stage and versioning. One field per form; empty clears it, and the
 * planner derives it again from the repository and the wish.
 */
export async function setProfile(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const name = field(form, "field");
    if (name !== "profile" && name !== "stage" && name !== "versioning") return "Unbekanntes Feld.";
    const value = field(form, name);
    await agentsApi(`/api/projects/${projectId(form)}`, actor, { method: "PATCH", body: { [name]: value || null }, scopes });
    revalidatePath("/settings/projects", "layout");
    return value ? "Gespeichert. Die nächste Planung und jedes neue Ticket arbeiten damit." : "Zurückgesetzt. Der Planer leitet es beim nächsten Vorhaben ab.";
  });
}

/** The project's key (ADR 0062); the API checks format, collisions and old keys of other projects. */
export async function setProjectKey(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const key = field(form, "key").trim().toUpperCase();
    const result = await agentsApi<{ key: string; previous: string | null }>(`/api/projects/${projectId(form)}/key`, actor, { method: "PUT", body: { key }, scopes });
    revalidatePath("/", "layout");
    return result.previous && result.previous !== result.key ? `Kürzel ist jetzt ${result.key}; ${result.previous} bleibt als alter Name gültig.` : `Kürzel ist ${result.key}.`;
  });
}

/** Starts or refreshes the knowledge index; it runs in the background in stages. */
export async function reindexKnowledge(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    await agentsApi(`/api/projects/${projectId(form)}/knowledge/reindex`, actor, { method: "POST" });
    revalidatePath("/settings/projects", "layout");
    return "Indexierung gestartet. Sie läuft im Hintergrund.";
  });
}

/** A note every agent working in the project reads: a decision, a convention. Short, because it goes into every prompt. */
export async function addProjectNote(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    await agentsApi(`/api/projects/${projectId(form)}/notes`, actor, { method: "POST", body: { content: field(form, "content") }, scopes: ["organization:write"] });
    revalidatePath("/settings/projects", "layout");
    return "Notiz gespeichert. Jeder Agent liest sie in seinem nächsten Lauf in diesem Projekt.";
  });
}

export async function removeProjectNote(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const noteId = field(form, "noteId");
    if (!/^[0-9a-f-]{36}$/.test(noteId)) throw new Error("Ungültige Notiz.");
    await agentsApi(`/api/projects/${projectId(form)}/notes/${noteId}`, actor, { method: "DELETE", scopes: ["organization:write"] });
    revalidatePath("/settings/projects", "layout");
    return "Notiz entfernt.";
  });
}

export async function createSprint(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    await agentsApi(`/api/projects/${projectId(form)}/sprints`, actor, {
      method: "POST",
      body: { name: field(form, "name"), goal: field(form, "goal"), startsAt: field(form, "startsAt"), endsAt: field(form, "endsAt") },
    });
    revalidatePath("/settings/projects", "layout");
    return "Sprint angelegt.";
  });
}

export async function changeSprintStatus(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const sprintId = field(form, "sprintId");
    const status = field(form, "status");
    if (!isAgentsApiId(sprintId)) throw new Error("Ungültiger Sprint.");
    await agentsApi(`/api/sprints/${sprintId}`, actor, { method: "PATCH", body: { status } });
    revalidatePath("/settings/projects", "layout");
    return status === "active" ? "Sprint gestartet." : "Sprint abgeschlossen; offene Aufgaben sind zurück im Backlog.";
  });
}

export async function moveTaskToSprint(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const taskId = field(form, "taskId");
    const sprintId = field(form, "sprintId");
    if (!isAgentsApiId(taskId) || (sprintId && !isAgentsApiId(sprintId))) throw new Error("Ungültige Aufgabe.");
    await agentsApi(`/api/tasks/${taskId}`, actor, { method: "PATCH", body: { sprintId: sprintId || null } });
    revalidatePath("/settings/projects", "layout");
    return sprintId ? "Aufgabe eingeplant." : "Aufgabe zurück im Backlog.";
  });
}

/**
 * The goal of the project as PRODUCT.md (ADR 0059, Z3): the planner reads the repository and drafts it, Ugur answers,
 * sends it back or approves it; on approval the platform opens a pull request with the file.
 */
export async function startGoal(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    await agentsApi(`/api/projects/${projectId(form)}/goal`, actor, { method: "POST", body: { note: field(form, "note") } });
    revalidatePath("/settings/projects", "layout");
    return "Der Planer liest das Repository und schreibt den Entwurf. Das dauert einige Minuten.";
  });
}

export async function reviseGoal(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    await agentsApi(`/api/projects/${projectId(form)}/goal/revise`, actor, { method: "POST", body: { changes: field(form, "changes") } });
    revalidatePath("/settings/projects", "layout");
    return "Zurück an den Planer. Er schreibt den Entwurf mit deinen Änderungen neu.";
  });
}

export async function approveGoal(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("github:write", async ({ actor, scopes }) => {
    const result = await agentsApi<{ pullRequest: string }>(`/api/projects/${projectId(form)}/goal/approve`, actor, { method: "POST", scopes });
    revalidatePath("/settings/projects", "layout");
    return `Freigegeben. Der Pull Request mit der PRODUCT.md ist offen: ${result.pullRequest}`;
  });
}

/** Answers to the questions the planner asked about the goal; with the last one its step runs again. */
export async function answerGoal(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    const initiativeId = field(form, "initiativeId");
    if (!isAgentsApiId(initiativeId)) throw new Error("Ungültiger Entwurf.");
    const answers = [...form.entries()]
      .filter(([name, value]) => name.startsWith("answer:") && typeof value === "string" && value.trim())
      .map(([name, value]) => ({ id: name.slice("answer:".length), answer: String(value) }));
    if (!answers.length) return "Keine Antwort eingetragen.";
    await agentsApi(`/api/initiatives/${initiativeId}/answers`, actor, { method: "POST", body: { answers } });
    revalidatePath("/settings/projects", "layout");
    return "Antworten gespeichert.";
  });
}

/** The owner's order of the projects (PL7): moves one project a place up or down; afterwards every project has a rank. */
export async function moveProject(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const id = projectId(form);
    const step = field(form, "direction") === "down" ? 1 : -1;
    const projects = await agentsApi<Project[]>("/api/projects", actor);
    const order = rankOrder(projects).map((project) => project.id);
    const from = order.indexOf(id);
    const to = from + step;
    if (from < 0 || to < 0 || to >= order.length) return "Schon ganz oben oder ganz unten.";
    [order[from], order[to]] = [order[to] ?? "", order[from] ?? ""];
    await agentsApi("/api/projects/ranking", actor, { method: "PUT", body: { order }, scopes });
    revalidatePath("/settings/projects", "layout");
    return `Neue Rangfolge: ${order.map((entry) => projects.find((project) => project.id === entry)?.name ?? entry).join(", ")}.`;
  });
}
