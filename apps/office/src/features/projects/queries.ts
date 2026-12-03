import "server-only";

import { agentsApi, AgentsApiError } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import type { Connections, EnvironmentOverview, GithubApp, GithubRepository, GoalView, KnowledgeHit, KnowledgeStatus, Part, Project, ProjectEnvironments, ProjectPreviews, ProjectTask, Sprint, WorkingMemoryEntry } from "./types";

/** A part that fails is reported in its place; the rest of the page still works. */
const part = <T>(load: Promise<T>): Promise<Part<T>> =>
  load.then(
    (value) => ({ value, error: null }),
    (error: unknown) => ({ value: null, error: reason(error) }),
  );

export interface Projects extends Connections {
  projects: Part<Project[]>;
  /** The dev and production links per project; empty when the API could not say. */
  environments: EnvironmentOverview[];
}

/** The repositories GitHub shows, and how the API reaches GitHub. */
export async function fetchConnections(actor: string): Promise<Omit<Connections, "canManage">> {
  const [repositories, app] = await Promise.all([part(agentsApi<GithubRepository[]>("/api/github/repositories", actor)), part(agentsApi<GithubApp>("/api/github/app", actor))]);
  return { repositories, app };
}

/** Registered projects, the repositories GitHub shows, and how the API reaches GitHub. */
export async function getProjects(): Promise<Projects> {
  const { email, canManage } = await requireSession("/settings/projects");
  const [projects, connections, environments] = await Promise.all([
    part(agentsApi<Project[]>("/api/projects", email)),
    fetchConnections(email),
    agentsApi<{ projects: EnvironmentOverview[] }>("/api/environments", email, { quiet: true }).then((answer) => answer.projects, () => []),
  ]);
  return { projects, ...connections, environments, canManage };
}

/** A ticket key as people write it (UGR-42, ugr-42); the API resolves old keys of a project too (ADR 0062). */
const TICKET_KEY = /^[A-Za-z][A-Za-z0-9]{1,5}-\d{1,7}$/;

/** Where a ticket key leads: its id and project, or null when no ticket has it. */
export async function findTaskByKey(key: string): Promise<{ id: string; projectId: string | null } | null> {
  const { email } = await requireSession(`/t/${encodeURIComponent(key)}`);
  if (!TICKET_KEY.test(key)) return null;
  try {
    return await agentsApi<{ id: string; projectId: string | null }>(`/api/tasks/by-key/${key}`, email, { quiet: true });
  } catch (error) {
    if (error instanceof AgentsApiError && error.status === 404) return null;
    throw error;
  }
}

export interface ProjectNote {
  id: string;
  /** null: the owner wrote it. */
  agentId: string | null;
  content: string;
  createdAt: number;
}

export interface ProjectDetail {
  project: Project | null;
  sprints: Sprint[];
  tasks: ProjectTask[];
  previews: ProjectPreviews;
  /** null when the API could not say. */
  environments: ProjectEnvironments | null;
  knowledge: KnowledgeStatus | null;
  memory: WorkingMemoryEntry[];
  /** Notes of the project that every agent working there reads; newest first. */
  notes: ProjectNote[];
  /** The goal and its draft; null when the API could not say. */
  goal: GoalView | null;
  query: string;
  hits: KnowledgeHit[];
  canManage: boolean;
  error: string | null;
}

/** One project with planning, knowledge, environments and previews. Without a project and without an error the page is a 404. */
export async function getProject(id: string, search: string): Promise<ProjectDetail> {
  const { email, canManage } = await requireSession("/settings/projects");
  const query = search.trim().slice(0, 300);
  const empty: ProjectDetail = { project: null, sprints: [], tasks: [], previews: { available: false, previews: [] }, environments: null, knowledge: null, memory: [], notes: [], goal: null, query, hits: [], canManage, error: null };
  if (!PROJECT_ID.test(id)) return empty;
  const path = `/api/projects/${id}`;
  try {
    const [projects, sprints, tasks, previews, environments, knowledge, memory, notes, goal, hits] = await Promise.all([
      agentsApi<Project[]>("/api/projects", email),
      agentsApi<Sprint[]>(`${path}/sprints`, email).catch(() => []),
      agentsApi<ProjectTask[]>(`/api/tasks?project=${id}`, email),
      agentsApi<ProjectPreviews>(`${path}/previews`, email).catch(() => empty.previews),
      agentsApi<ProjectEnvironments>(`${path}/environments`, email).catch(() => null),
      agentsApi<KnowledgeStatus>(`${path}/knowledge`, email).catch(() => null),
      agentsApi<WorkingMemoryEntry[]>(`${path}/memory`, email).catch(() => []),
      agentsApi<ProjectNote[]>(`${path}/notes`, email, { quiet: true }).catch(() => []),
      agentsApi<GoalView>(`${path}/goal`, email).catch(() => null),
      query ? agentsApi<KnowledgeHit[]>(`${path}/knowledge/search?q=${encodeURIComponent(query)}`, email).catch(() => []) : [],
    ]);
    return { ...empty, project: projects.find((project) => project.id === id) ?? null, sprints, tasks, previews, environments, knowledge, memory, notes, goal, hits };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}
