"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { getCurrentSession } from "@/src/adapters/session";
import { ownerAction } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import type {
  InstalledSkill,
  Named,
  SkillPreview,
  SkillsOverview,
} from "./types";

const INSTALL_ID = /^[0-9a-f-]{36}$/;
const AGENT = /^[a-z0-9-]{1,60}$/;
const STEP = /^[a-z][a-z0-9-]{0,39}$/;

export interface PreviewState extends ActionState {
  input: string;
  preview: SkillPreview | null;
}

function installId(form: FormData): string {
  const id = field(form, "installId");
  if (!INSTALL_ID.test(id)) throw new Error("Ungültige Installation.");
  return id;
}

const done = () => revalidatePath("/settings/skills");

/** What the inspector's skills tab shows for one agent (src/ui/agentPanels.tsx): its installs, steps, built-in skills, and the projects. */
export async function loadAgentSkills(
  agentId: string,
): Promise<{ data: SkillsOverview; projects: Named[]; canManage: boolean }> {
  const session = await getCurrentSession();
  if (!session) throw new Error("Nicht angemeldet.");
  if (!AGENT.test(agentId)) throw new Error("Unbekannter Agent.");
  const [data, projects] = await Promise.all([
    agentsApi<SkillsOverview>(`/api/skills?agent=${agentId}`, session.email),
    agentsApi<Named[]>("/api/projects", session.email),
  ]);
  return {
    data,
    projects: projects.map(({ id, name }) => ({ id, name })),
    canManage: session.canManage,
  };
}

/** Reads and checks a skill from a pasted URL or command; stores nothing. A choice from a list sends its directory along. */
export async function previewSkill(
  _: PreviewState | null,
  form: FormData,
): Promise<PreviewState> {
  const input = field(form, "input");
  const path = field(form, "path");
  let preview: SkillPreview | null = null;
  const state = await ownerAction(
    "organization:write",
    async ({ actor, scopes }) => {
      preview = await agentsApi<SkillPreview>("/api/skills/preview", actor, {
        method: "POST",
        body: { input, ...(path ? { path } : {}) },
        scopes,
      });
      return preview.kind === "choose"
        ? `${preview.choices.length} Skills gefunden.`
        : preview.blocked
          ? "Geprüft: kritische Befunde."
          : "Geprüft.";
    },
  );
  return { ...state, input, preview };
}

/** Installs exactly the previewed commit; the API refuses when its content no longer matches the preview. */
export async function installSkill(
  _: ActionState | null,
  form: FormData,
): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const source = JSON.parse(field(form, "source") || "{}") as unknown;
    const agentId = field(form, "agentId");
    const projectId = field(form, "projectId");
    if (agentId && !AGENT.test(agentId))
      throw new Error("Ungültiger Mitarbeiter.");
    if (projectId && !PROJECT_ID.test(projectId))
      throw new Error("Ungültiges Projekt.");
    const installed = await agentsApi<InstalledSkill>(
      "/api/skills/install",
      actor,
      {
        method: "POST",
        body: {
          source,
          contentHash: field(form, "contentHash"),
          url: field(form, "url"),
          agentId: agentId || null,
          projectId: projectId || null,
        },
        scopes,
      },
    );
    done();
    return `„${installed.name}“ installiert.`;
  });
}

export async function switchSkill(
  _: ActionState | null,
  form: FormData,
): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const enabled = field(form, "enabled") === "true";
    await agentsApi(`/api/skills/installs/${installId(form)}`, actor, {
      method: "PATCH",
      body: { enabled },
      scopes,
    });
    done();
    return enabled ? "Eingeschaltet." : "Ausgeschaltet.";
  });
}

/** One select per step: "" follows the install, "on" and "off" switch the step against it. */
export async function saveSkillSteps(
  _: ActionState | null,
  form: FormData,
): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    const steps: Record<string, boolean | null> = {};
    for (const [name, value] of form.entries()) {
      if (!name.startsWith("step:")) continue;
      const step = name.slice("step:".length);
      if (!STEP.test(step)) throw new Error("Ungültiger Schritt.");
      steps[step] = value === "on" ? true : value === "off" ? false : null;
    }
    await agentsApi(`/api/skills/installs/${installId(form)}`, actor, {
      method: "PATCH",
      body: { steps },
      scopes,
    });
    done();
    return "Gespeichert. Es gilt ab dem nächsten Schritt.";
  });
}

export async function removeSkill(
  _: ActionState | null,
  form: FormData,
): Promise<ActionState> {
  return ownerAction("organization:write", async ({ actor, scopes }) => {
    await agentsApi(`/api/skills/installs/${installId(form)}`, actor, {
      method: "DELETE",
      scopes,
    });
    done();
    return "Entfernt. Der eingefrorene Stand bleibt als Nachweis gespeichert.";
  });
}
