import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import type { GithubApp, GithubRepository, KnowledgeHit, KnowledgeStatus, Project, ProjectPreviews, ProjectTask, Sprint, WorkingMemoryEntry } from "./types";

type Part<T> = { value: T; error: null } | { value: null; error: string };

/** A part that fails is reported in its place; the rest of the page still works. */
const part = <T>(load: Promise<T>): Promise<Part<T>> =>
  load.then(
    (value) => ({ value, error: null }),
    (error: unknown) => ({ value: null, error: reason(error) }),
  );

export interface Projects {
  projects: Part<Project[]>;
  repositories: Part<GithubRepository[]>;
  app: Part<GithubApp>;
  canManage: boolean;
}

/** Registered projects, the repositories GitHub shows, and how the API reaches GitHub. */
export async function getProjects(): Promise<Projects> {
  const { email, canManage } = await requireSession("/settings/projects");
  const [projects, repositories, app] = await Promise.all([
    part(agentsApi<Project[]>("/api/projects", email)),
    part(agentsApi<GithubRepository[]>("/api/github/repositories", email)),
    part(agentsApi<GithubApp>("/api/github/app", email)),
  ]);
  return { projects, repositories, app, canManage };
}

export interface ProjectDetail {
  project: Project | null;
  sprints: Sprint[];
  tasks: ProjectTask[];
  previews: ProjectPreviews;
  knowledge: KnowledgeStatus | null;
  memory: WorkingMemoryEntry[];
  query: string;
  hits: KnowledgeHit[];
  canManage: boolean;
  error: string | null;
}

/** One project with planning, knowledge and previews. Without a project and without an error the page is a 404. */
export async function getProject(id: string, search: string): Promise<ProjectDetail> {
  const { email, canManage } = await requireSession("/settings/projects");
  const query = search.trim().slice(0, 300);
  const empty: ProjectDetail = { project: null, sprints: [], tasks: [], previews: { available: false, previews: [] }, knowledge: null, memory: [], query, hits: [], canManage, error: null };
  if (!PROJECT_ID.test(id)) return empty;
  const path = `/api/projects/${id}`;
  try {
    const [projects, sprints, tasks, previews, knowledge, memory, hits] = await Promise.all([
      agentsApi<Project[]>("/api/projects", email),
      agentsApi<Sprint[]>(`${path}/sprints`, email).catch(() => []),
      agentsApi<ProjectTask[]>(`/api/tasks?project=${id}`, email),
      agentsApi<ProjectPreviews>(`${path}/previews`, email).catch(() => empty.previews),
      agentsApi<KnowledgeStatus>(`${path}/knowledge`, email).catch(() => null),
      agentsApi<WorkingMemoryEntry[]>(`${path}/memory`, email).catch(() => []),
      query ? agentsApi<KnowledgeHit[]>(`${path}/knowledge/search?q=${encodeURIComponent(query)}`, email).catch(() => []) : [],
    ]);
    return { ...empty, project: projects.find((project) => project.id === id) ?? null, sprints, tasks, previews, knowledge, memory, hits };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}
