"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { LEVEL, type Level } from "./types";

/** How independently the agents work in a project. The API checks the version. */
export async function setAutonomy(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    const level = field(form, "level") as Level;
    if (!PROJECT_ID.test(projectId) || !LEVEL[level]) throw new Error("Ungültige Angabe.");
    await agentsApi(`/api/projects/${projectId}/policy`, actor, { method: "PUT", body: { level, version: Number(field(form, "version")) }, scopes });
    revalidatePath("/settings/autonomy");
    return `Stufe: ${LEVEL[level].label}.`;
  });
}

/**
 * The mandate of the Assistent (ADR 0073): one tap switches it, or one of its classes. The form carries what is shown;
 * the API checks the version, so two taps on an old page cannot undo each other.
 */
export async function setMandate(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const toggle = field(form, "toggle");
    const classes = new Set(field(form, "classes").split(",").filter(Boolean));
    let enabled = field(form, "enabled") === "true";
    let inherit = field(form, "inherit") === "true";
    // An API before the check sends no value: nothing is switched then.
    const known = field(form, "verify");
    let verify = known === "true";
    if (toggle === "enabled") enabled = !enabled;
    else if (toggle === "inherit") inherit = !inherit;
    else if (toggle === "verify") verify = !verify;
    else if (!/^[a-z]{2,20}$/.test(toggle)) throw new Error("Ungültige Angabe.");
    else if (!classes.delete(toggle)) classes.add(toggle);
    await agentsApi("/api/mandate", actor, { method: "PUT", body: { enabled, classes: [...classes], inherit, ...(known ? { verify } : {}), version: Number(field(form, "version")) }, scopes });
    revalidatePath("/settings/autonomy");
    return toggle === "enabled" ? (enabled ? "Vollmacht erteilt." : "Vollmacht entzogen.") : "Vollmacht gespeichert.";
  });
}

/** Whether a flow may start by itself in a project (ADR 0081); "default" leaves it to the project's mode. */
export async function setFlowStart(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    const flow = field(form, "flow");
    const choice = field(form, "choice");
    if (!PROJECT_ID.test(projectId) || !/^[a-z-]{1,40}$/.test(flow) || !["default", "on", "off"].includes(choice)) throw new Error("Ungültige Angabe.");
    await agentsApi(`/api/projects/${projectId}/flow-starts/${flow}`, actor, { method: "PUT", body: { enabled: choice === "default" ? null : choice === "on" }, scopes });
    revalidatePath("/settings/autonomy");
    return choice === "on" ? "Ablauf eingeschaltet." : choice === "off" ? "Ablauf ausgeschaltet." : "Es gilt die Voreinstellung.";
  });
}

/** How long a question waits for the owner before the platform answers it with its proposal (ADR 0067). The mode itself is set on the project's page. */
export async function setGrace(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    const graceMinutes = Number(field(form, "value"));
    if (!PROJECT_ID.test(projectId)) throw new Error("Ungültige Angabe.");
    if (!Number.isInteger(graceMinutes) || graceMinutes < 0) throw new Error("Ungültige Frist.");
    await agentsApi(`/api/projects/${projectId}/autopilot`, actor, { method: "PUT", body: { graceMinutes }, scopes });
    revalidatePath("/settings/autonomy");
    return "Frist gespeichert.";
  });
}
