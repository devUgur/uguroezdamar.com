"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { type FactoryRun, RUN_ID, RUN_STATUS } from "./factory-types";

/**
 * The project factory is the owner's (structure plan S7, ADR 0072): planning and approving a run needs both rights a
 * new project touches, the organization and GitHub. `ownerAction` checks the session; the API checks the scopes again.
 */
const SCOPES = ["organization:write", "github:write"] as const;
const runPage = (id: string) => `/settings/projects/new/${id}`;

function runOf(form: FormData): string {
  const id = field(form, "runId");
  if (!RUN_ID.test(id)) throw new Error("Ungültiger Lauf.");
  return id;
}

function refresh(run: Pick<FactoryRun, "id" | "projectId">): void {
  revalidatePath("/settings/projects", "layout");
  // A project that appeared or went changes the office itself: its list, its cards, its board.
  if (run.projectId) revalidatePath("/", "layout");
}

/** The answers of the form become a plan; nothing is created before the owner approves it on the next page. */
export async function planNewProject(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor }) => {
    const body = {
      wish: field(form, "wish"),
      name: field(form, "name"),
      profile: field(form, "profile"),
      blueprint: field(form, "blueprint"),
      private: form.get("private") === "on",
      mode: field(form, "mode"),
      groups: form.getAll("groups").filter((value): value is string => typeof value === "string" && RUN_ID.test(value)),
    };
    const { run } = await agentsApi<{ run: FactoryRun }>("/api/factory/plans", actor, { method: "POST", scopes: SCOPES, body });
    redirect(runPage(run.id));
  });
}

/** The one approval: of exactly the plan the page showed. The steps run at once, and the answer says where they stand. */
export async function approveRun(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor }) => {
    const hash = field(form, "hash");
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("Der Plan ist nicht lesbar; lade die Seite neu.");
    const { run } = await agentsApi<{ run: FactoryRun }>(`/api/factory/runs/${runOf(form)}/approve`, actor, { method: "POST", scopes: SCOPES, body: { hash } });
    refresh(run);
    return said(run);
  });
}

/** Again from the step a run stopped at; what is done is not done twice. */
export async function resumeRun(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor }) => {
    const { run } = await agentsApi<{ run: FactoryRun }>(`/api/factory/runs/${runOf(form)}/resume`, actor, { method: "POST", scopes: SCOPES });
    refresh(run);
    return said(run);
  });
}

/** Drops a plan that was not approved. */
export async function cancelRun(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor }) => {
    await agentsApi(`/api/factory/runs/${runOf(form)}/cancel`, actor, { method: "POST", scopes: SCOPES });
    revalidatePath("/settings/projects", "layout");
    redirect("/settings/projects/new");
  });
}

/** The plan of taking a project of the factory down; approved on the run's page like any plan. */
export async function planTeardown(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Ungültiges Projekt.");
    const { run } = await agentsApi<{ run: FactoryRun }>(`/api/projects/${projectId}/teardown`, actor, { method: "POST", scopes: SCOPES });
    redirect(runPage(run.id));
  });
}

/** A run that stopped answers as a fault, with its reason; any other with where it stands. */
function said(run: FactoryRun): string {
  if (run.status === "failed") throw new Error(run.note ?? "Der Lauf ist angehalten.");
  return run.note ?? RUN_STATUS[run.status].label;
}
