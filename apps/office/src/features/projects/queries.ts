import "server-only";

import { agentsApi, AgentsApiError } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import { type Mode, modeOf } from "@/src/lib/mode";
import type { Level } from "@/src/lib/permissions";
import type { Connections, EnvironmentOverview, GithubApp, GithubRepository, GoalProgress, GoalView, KnowledgeHit, KnowledgeStatus, Part, Project, ProjectEnvironments, ProjectPreviews, ProjectRun, ProjectStanding, ProjectTask, Sprint, WorkingMemoryEntry } from "./types";

/** A part that fails is reported in its place; the rest of the page still works. */
const part = <T>(load: Promise<T>): Promise<Part<T>> =>
  load.then(
    (value) => ({ value, error: null }),
    (error: unknown) => ({ value: null, error: reason(error) }),
  );

/** One project of GET /api/autopilot; an API from before S1 sends neither mode nor level. */
interface RunRow {
  projectId: string;
  mode?: Mode;
  autonomy?: Level;
  ownerMerges?: boolean;
  enabled: boolean;
  pausedReason: string | null;
  lastNote: string | null;
  lastTickAt: number | null;
}

/** How every project runs; empty when the API could not say, and then no place shows a mode. */
async function loadRuns(email: string): Promise<ProjectRun[]> {
  const rows = await agentsApi<{ projects: RunRow[] }>("/api/autopilot", email, { quiet: true }).then((answer) => answer.projects, () => []);
  return rows.map((row) => ({
    projectId: row.projectId,
    mode: modeOf(row.mode, row.enabled, row.autonomy),
    autonomy: row.autonomy ?? null,
    ownerMerges: row.ownerMerges ?? false,
    pausedReason: row.pausedReason,
    lastNote: row.lastNote,
    lastTickAt: row.lastTickAt,
  }));
}

export interface Projects {
  projects: Part<Project[]>;
  canManage: boolean;
  /** The mode of each project; empty when the API could not say. */
  runs: ProjectRun[];
  /** The dev and production links per project; empty when the API could not say. */
  environments: EnvironmentOverview[];
}

/** The repositories GitHub shows, and how the API reaches GitHub. */
export async function fetchConnections(actor: string): Promise<Omit<Connections, "canManage">> {
  const [repositories, app] = await Promise.all([part(agentsApi<GithubRepository[]>("/api/github/repositories", actor)), part(agentsApi<GithubApp>("/api/github/app", actor))]);
  return { repositories, app };
}

/**
 * A project as the office uses it. An API from before ADR 0064 sends neither repositories nor summary; the office and
 * the API deploy separately, so for a while one may be ahead of the other.
 */
function complete(project: Project): Project {
  const repositories =
    project.repositories ??
    (project.repo ? [{ id: `repo-${project.id}`, repo: project.repo, role: null, primary: true, visibility: project.visibility, defaultBranch: project.defaultBranch, createdAt: 0 }] : []);
  return { ...project, summary: project.summary ?? null, repositories };
}

/** The registered projects with how each runs and where. Connecting repositories is the office's own window (ConnectDesk). */
export async function getProjects(): Promise<Projects> {
  const { email, canManage } = await requireSession("/settings/projects");
  const [projects, runs, environments] = await Promise.all([
    part(agentsApi<Project[]>("/api/projects", email).then((list) => list.map(complete))),
    loadRuns(email),
    agentsApi<{ projects: EnvironmentOverview[] }>("/api/environments", email, { quiet: true }).then((answer) => answer.projects, () => []),
  ]);
  return { projects, runs, environments, canManage };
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
  /** The mode and what the autopilot last did; null when the API could not say. */
  run: ProjectRun | null;
  /** What is due and why the project waits; null when the API could not say. Loaded for the overview only. */
  standing: ProjectStanding | null;
  /** Criteria met per milestone of the approved goal (PL7); null without a goal. Loaded for the overview only. */
  progress: GoalProgress | null;
  query: string;
  hits: KnowledgeHit[];
  /** What GitHub shows, for attaching repositories; loaded on the part Apps und Umgebungen only. */
  connections: Part<GithubRepository[]> | null;
  canManage: boolean;
  error: string | null;
}

/**
 * The parts of a project's file (`?tab=`, structure plan 3.5); Übersicht is the default. Variablen is the vault
 * (S5, variable-queries.ts), Verbindungen the bindings (S6, connection-queries.ts); Team joins with its step (S4).
 */
export const PROJECT_TABS = ["overview", "apps", "variables", "connections", "work", "knowledge", "settings"] as const;
export type ProjectTab = (typeof PROJECT_TABS)[number];

/** Addresses from before the file had these parts keep working. */
const FORMER: Record<string, ProjectTab> = { repositories: "apps", planning: "work" };

export function projectTab(value: string | undefined): ProjectTab {
  if (value && FORMER[value]) return FORMER[value];
  return (PROJECT_TABS as readonly string[]).includes(value ?? "") ? (value as ProjectTab) : "overview";
}

/** The project itself, or null when the API does not know it. */
async function loadProject(id: string, email: string): Promise<Project | null> {
  try {
    return complete(await agentsApi<Project>(`/api/projects/${id}`, email, { quiet: true }));
  } catch (error) {
    if (!(error instanceof AgentsApiError && error.status === 404)) throw error;
    // An API from before ADR 0064 has no route for one project; the list still knows it.
    const found = (await agentsApi<Project[]>("/api/projects", email)).find((project) => project.id === id);
    return found ? complete(found) : null;
  }
}

/** One project with planning, knowledge, environments and previews. Without a project and without an error the page is a 404. */
export async function getProject(id: string, search: string, tab: ProjectTab = "overview"): Promise<ProjectDetail> {
  const { email, canManage } = await requireSession("/settings/projects");
  const query = search.trim().slice(0, 300);
  const empty: ProjectDetail = { project: null, sprints: [], tasks: [], previews: { available: false, previews: [] }, environments: null, knowledge: null, memory: [], notes: [], goal: null, run: null, standing: null, progress: null, query, hits: [], connections: null, canManage, error: null };
  if (!PROJECT_ID.test(id)) return empty;
  const path = `/api/projects/${id}`;
  try {
    const [project, sprints, tasks, previews, environments, knowledge, memory, notes, goal, runs, standing, hits, connections, progress] = await Promise.all([
      loadProject(id, email),
      agentsApi<Sprint[]>(`${path}/sprints`, email).catch(() => []),
      agentsApi<ProjectTask[]>(`/api/tasks?project=${id}`, email),
      agentsApi<ProjectPreviews>(`${path}/previews`, email).catch(() => empty.previews),
      agentsApi<ProjectEnvironments>(`${path}/environments`, email).catch(() => null),
      agentsApi<KnowledgeStatus>(`${path}/knowledge`, email).catch(() => null),
      agentsApi<WorkingMemoryEntry[]>(`${path}/memory`, email).catch(() => []),
      agentsApi<ProjectNote[]>(`${path}/notes`, email, { quiet: true }).catch(() => []),
      agentsApi<GoalView>(`${path}/goal`, email).catch(() => null),
      tab === "overview" ? loadRuns(email) : [],
      tab === "overview"
        ? agentsApi<{ projects: ProjectStanding[] }>(`/api/situation?project=${id}`, email, { quiet: true }).then((answer) => answer.projects.find((entry) => entry.id === id) ?? null, () => null)
        : null,
      query ? agentsApi<KnowledgeHit[]>(`${path}/knowledge/search?q=${encodeURIComponent(query)}`, email).catch(() => []) : [],
      tab === "apps" && canManage ? part(agentsApi<GithubRepository[]>("/api/github/repositories", email)) : null,
      tab === "overview" ? agentsApi<GoalProgress | null>(`${path}/progress`, email, { quiet: true }).catch(() => null) : null,
    ]);
    return { ...empty, project, sprints, tasks, previews, environments, knowledge, memory, notes, goal, run: runs.find((run) => run.projectId === id) ?? null, standing, hits, connections, progress };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}
