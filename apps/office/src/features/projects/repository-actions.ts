"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { ROLE_LABELS, type RepositoryRole } from "./types";

/** The project of a form, checked before it becomes part of a path. */
function projectOf(form: FormData): string {
  const id = field(form, "projectId");
  if (!PROJECT_ID.test(id)) throw new Error("Ungültiges Projekt.");
  return id;
}

/** A repository's row id: a UUID, or repo-<project> for the primary rows the migration wrote. */
const REPOSITORY_ID = /^[A-Za-z0-9-]{1,60}$/;

function repositoryOf(form: FormData): string {
  const id = field(form, "repositoryId");
  if (!REPOSITORY_ID.test(id)) throw new Error("Ungültiges Repository.");
  return id;
}

function roleOf(form: FormData): RepositoryRole | null {
  const value = field(form, "role");
  return value in ROLE_LABELS ? (value as RepositoryRole) : null;
}

/** Attaches a repository GitHub shows to this project (ADR 0064); the API checks owner, access and other projects. */
export async function attachRepository(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const repo = field(form, "repo").trim();
    if (!repo) return "Welches Repository?";
    const result = await agentsApi<{ primary: boolean; created: boolean }>(`/api/projects/${projectOf(form)}/repositories`, actor, { method: "POST", body: { repo, role: roleOf(form) }, scopes });
    revalidatePath("/settings/projects", "layout");
    if (!result.created) return `${repo} gehört schon zu diesem Projekt.`;
    return result.primary ? `${repo} ist das primäre Repository: Hier arbeiten die Agenten.` : `${repo} gehört jetzt zum Projekt. Die Agenten schreiben weiter nur ins primäre Repository.`;
  });
}

export async function setRepositoryRole(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const role = roleOf(form);
    await agentsApi(`/api/projects/${projectOf(form)}/repositories/${repositoryOf(form)}`, actor, { method: "PATCH", body: { role }, scopes });
    revalidatePath("/settings/projects", "layout");
    return role ? `Rolle: ${ROLE_LABELS[role]}.` : "Ohne Rolle.";
  });
}

export async function detachRepository(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    await agentsApi(`/api/projects/${projectOf(form)}/repositories/${repositoryOf(form)}`, actor, { method: "DELETE", scopes });
    revalidatePath("/settings/projects", "layout");
    return "Repository gelöst. Auf GitHub bleibt es unverändert.";
  });
}

/** Name and short description of the project. */
export async function saveProjectAbout(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("providers:write", async ({ actor, scopes }) => {
    const name = field(form, "name").trim();
    const summary = field(form, "summary").trim();
    await agentsApi(`/api/projects/${projectOf(form)}`, actor, { method: "PATCH", body: { name, summary: summary || null }, scopes });
    revalidatePath("/", "layout");
    return "Gespeichert.";
  });
}

/** Takes the project out of use from its own page, and goes back to the list it no longer appears in. */
export async function removeProject(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction(null, async ({ actor }) => {
    await agentsApi(`/api/projects/${projectOf(form)}`, actor, { method: "DELETE" });
    revalidatePath("/", "layout");
    redirect("/settings/projects");
  });
}
