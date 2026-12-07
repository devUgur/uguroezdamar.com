import "server-only";

import { agentsApi, AgentsApiError } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import { type FactoryOptions, type FactoryResource, type FactoryRun, RUN_ID } from "./factory-types";

export interface FactoryStart {
  canManage: boolean;
  /** null with an error: the API could not say (an API from before S7). */
  options: FactoryOptions | null;
  runs: FactoryRun[];
  error: string | null;
}

/** /settings/projects/new: the questions of the form and the latest runs. */
export async function getFactoryStart(): Promise<FactoryStart> {
  const { email, canManage } = await requireSession("/settings/projects/new");
  try {
    const [options, runs] = await Promise.all([agentsApi<FactoryOptions>("/api/factory/options", email), agentsApi<{ runs: FactoryRun[] }>("/api/factory/runs", email)]);
    return { canManage, options, runs: runs.runs, error: null };
  } catch (error) {
    return { canManage, options: null, runs: [], error: reason(error) };
  }
}

export interface FactoryRunData {
  canManage: boolean;
  /** null without an error: there is no such run. */
  run: FactoryRun | null;
  error: string | null;
}

/** /settings/projects/new/[run]: one run with its plan, its steps and what it made. */
export async function getFactoryRun(id: string): Promise<FactoryRunData> {
  const { email, canManage } = await requireSession("/settings/projects/new");
  if (!RUN_ID.test(id)) return { canManage, run: null, error: null };
  try {
    return { canManage, run: (await agentsApi<{ run: FactoryRun }>(`/api/factory/runs/${id}`, email)).run, error: null };
  } catch (error) {
    if (error instanceof AgentsApiError && error.status === 404) return { canManage, run: null, error: null };
    return { canManage, run: null, error: reason(error) };
  }
}

export interface ProjectInventoryData {
  canManage: boolean;
  /** null with an error. */
  resources: FactoryResource[] | null;
  runs: FactoryRun[];
  error: string | null;
}

/** The part of a project's file that says what the factory made for it; empty for a repository that was connected. */
export async function getProjectInventory(projectId: string): Promise<ProjectInventoryData> {
  const { email, canManage } = await requireSession("/settings/projects");
  const empty: ProjectInventoryData = { canManage, resources: null, runs: [], error: null };
  if (!PROJECT_ID.test(projectId)) return empty;
  try {
    const answer = await agentsApi<{ resources: FactoryResource[]; runs: FactoryRun[] }>(`/api/projects/${projectId}/resources`, email, { quiet: true });
    return { ...empty, resources: answer.resources, runs: answer.runs };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}
