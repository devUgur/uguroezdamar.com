import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import type { BindingRow, ConnectionsView, FailedPlugin } from "./connection-types";

export interface ConnectionsData {
  canManage: boolean;
  /** null with an error: the API could not say (an API from before S6). */
  view: ConnectionsView | null;
  error: string | null;
}

/** /settings/connections: every connection of the account with its state and the projects that use it. */
export async function getConnections(): Promise<ConnectionsData> {
  const { email, canManage } = await requireSession("/settings/connections");
  try {
    return { canManage, view: await agentsApi<ConnectionsView>("/api/connections", email), error: null };
  } catch (error) {
    return { canManage, view: null, error: reason(error) };
  }
}

export interface ProjectBindingsData {
  canManage: boolean;
  /** null with an error. */
  rows: BindingRow[] | null;
  /** Plugins whose store could not be read: their connections are missing above, not absent. */
  failed: FailedPlugin[];
  error: string | null;
}

/** The part Verbindungen of a project's file: per capability what the project uses and how it came to it. */
export async function getProjectBindings(projectId: string): Promise<ProjectBindingsData> {
  const { email, canManage } = await requireSession("/settings/projects");
  const empty: ProjectBindingsData = { canManage, rows: null, failed: [], error: null };
  if (!PROJECT_ID.test(projectId)) return empty;
  try {
    const answer = await agentsApi<{ rows: BindingRow[]; failed?: FailedPlugin[] }>(`/api/projects/${projectId}/bindings`, email);
    return { ...empty, rows: answer.rows, failed: answer.failed ?? [] };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}
