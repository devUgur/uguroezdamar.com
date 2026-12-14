import type { Mode } from "@/src/lib/mode";
import type { Level } from "@/src/lib/permissions";
import type { CoderId } from "@/src/lib/seat";
import type { TicketWait, WaitReason } from "@/src/lib/wait";

/** Shapes of the agent API's project routes (apps/api/src/projects, apps/api/src/index.ts). */
export interface Project {
  id: string;
  /** Short key of the project (ADR 0062), e.g. UGR; its tickets read UGR-42. Null until the API gave it one. */
  key: string | null;
  name: string;
  /** The owner's order of the projects (PL7): 1 goes first when tickets compete for a place; null after the ranked ones. */
  rank: number | null;
  /** What the project is, in a sentence or two; null until the owner writes one. */
  summary: string | null;
  /** The primary repository: the one agents write to (ADR 0064). Its further ones are in `repositories`. */
  repo: string | null;
  /** Every repository of the project, the primary one first (ADR 0064). */
  repositories: ProjectRepository[];
  domain: string | null;
  status: string;
  visibility: "public" | "private";
  defaultBranch: string;
  writeMode: "dev-first" | "pr-only";
  /** Which model providers may see the content (ADR 0033): strict = only those without data evaluation. */
  modelPolicy: "strict" | "open";
  /** False while the policy just follows the repository's visibility. */
  modelPolicyExplicit: boolean;
  /** Where tickets are implemented (ADR 0055): the owner's machines first, only there, or only in the cloud. */
  placement: "local-first" | "local-only" | "cloud-only";
  /** The plan for this project on the owner's machines (ADR 0052); null: the platform chooses. */
  coder: CoderId | null;
  /** What kind of project it is, how far along and how it is versioned (ADR 0058, B1); null: the planner derives it. */
  profile: ProfileId | null;
  stage: ProjectStage | null;
  versioning: "semver" | "continuous" | null;
}

/** What a repository is for within its project (apps/api/src/projects/repositories.ts, REPOSITORY_ROLES). */
export const ROLE_LABELS = { web: "Web", api: "API", mobile: "Mobile", infra: "Infrastruktur", docs: "Doku", library: "Bibliothek", other: "Sonstiges" } as const;
export type RepositoryRole = keyof typeof ROLE_LABELS;

/** A repository of a project (GET /api/projects/:id). Only the primary one is writable for agents until P2. */
export interface ProjectRepository {
  id: string;
  repo: string;
  role: RepositoryRole | null;
  primary: boolean;
  visibility: "public" | "private";
  defaultBranch: string;
  createdAt: number;
}

/** The profiles of the agent API (apps/api/src/profiles/catalog.ts); a test keeps both lists equal. */
export const PROFILE_LABELS = {
  "web-app": "Web-App",
  "mobile-app": "Mobile-App",
  game: "Spiel",
  library: "Bibliothek",
  service: "Service / API",
  website: "Website",
} as const;
export type ProfileId = keyof typeof PROFILE_LABELS;

/** The stages of apps/api/src/core/profile.ts. */
export const STAGE_LABELS = { idea: "Idee", mvp: "MVP", v1: "Version 1", maintenance: "Pflege" } as const;
export type ProjectStage = keyof typeof STAGE_LABELS;

/** A repository the agent token can see; `projectId` is set once it is registered as a project. */
export interface GithubRepository {
  fullName: string;
  name: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  archived: boolean;
  fork: boolean;
  description: string | null;
  pushedAt: string | null;
  projectId: string | null;
}

export type SprintStatus = "planned" | "active" | "done";

/** A sprint of one project (GET /api/projects/:id/sprints). */
export interface Sprint {
  id: string;
  projectId: string;
  name: string;
  goal: string | null;
  status: SprintStatus;
  startsAt: number | null;
  endsAt: number | null;
  tasksTotal: number;
  tasksDone: number;
  pointsTotal: number | null;
}

export type TaskStatus = "backlog" | "ready" | "in_progress" | "review" | "qa" | "blocked" | "done";

/** The part of a task the project page shows (GET /api/tasks?project=…). */
export interface ProjectTask {
  id: string;
  /** The ticket's key (ADR 0062), e.g. UGR-42; null for tickets without a project key yet. */
  key: string | null;
  projectId: string | null;
  sprintId: string | null;
  title: string;
  status: TaskStatus;
  priority: "low" | "normal" | "high" | "urgent";
  storyPoints: number | null;
  agent: { id: string; name: string } | null;
  threadId: string | null;
}

/** A preview URL of a branch or pull request (GET /api/projects/:id/previews, ADR 0036). */
export interface Preview {
  ref: string;
  alias: string;
  url: string;
  versionId: string | null;
  status: "ready" | "failed";
  commit: string | null;
  updatedAt: number;
}

/** Previews of a project; `available` is false until workstations and the preview token are set up. */
export interface ProjectPreviews {
  available: boolean;
  previews: Preview[];
}

/** One environment of an app: production, dev or a pull request's preview (GET /api/projects/:id/environments, ADR 0063). */
export interface EnvironmentSlot {
  slot: string;
  stage: "production" | "dev" | "preview";
  /** GitHub's name of the environment. */
  environment: string;
  url: string | null;
  state: "pending" | "active" | "failed" | "inactive";
  sha: string | null;
  ref: string | null;
  updatedAt: number;
  pull: { number: number; title: string | null; state: string | null; url: string | null } | null;
  deployment: { id: number; state: string | null; url: string | null; logUrl: string | null; creator: string | null; createdAt: number | null } | null;
  /** Tickets the newest deployment brought (R8). */
  tickets: { id: string; key: string | null; title: string }[];
}

export interface ProjectApp {
  id: string;
  kind: string | null;
  target: string | null;
  path: string | null;
  health: string | null;
  preview: boolean;
  /** manifest: from .github/platform.json; observed: from the names of GitHub's environments. */
  source: "manifest" | "observed";
  environments: EnvironmentSlot[];
}

/** Addresses only: a store's project id and an account id, never a credential. */
export interface EnvironmentProfile {
  mode: "platform" | "own";
  secrets: { store: "vault" } | { store: "infisical"; project: string; domain: string; stages: { dev: string; production: string } };
  accounts: Record<string, { provider: "cloudflare" | "vercel"; id: string; credentials: "profile" | "secrets" }>;
  deploy: "workflow" | "project";
}

export interface ProjectEnvironments {
  repo: string | null;
  manifest: { path: string; state: "present" | "absent" | "invalid" | "unread"; ref: string | null; error: string | null; readAt: number | null; projectKey: string | null };
  /** What the project runs as (ADR 0074); `declared` is false where it runs the platform's way by default. */
  environment: { declared: boolean; profile: EnvironmentProfile };
  apps: ProjectApp[];
}

/** Per project the first app's production and dev, and how many previews are open (GET /api/environments). */
export interface EnvironmentOverview {
  projectId: string;
  app: string;
  apps: number;
  production: { url: string | null; state: string | null } | null;
  dev: { url: string | null; state: string | null } | null;
  previews: number;
}

/** Knowledge index of a project (agent API: GET /api/projects/:id/knowledge). */
export interface KnowledgeStatus {
  sources: number;
  chunks: number;
  embedded: number;
  lastIndexedAt: number | null;
  job: { status: "queued" | "running" | "done" | "failed"; indexed: number; skipped: number; queued: number; vectorsMissing: boolean; startedAt: number; finishedAt: number | null; error: string | null } | null;
}

export interface KnowledgeHit {
  chunkId: string;
  source: string;
  heading: string | null;
  text: string;
  via: ("text" | "vector")[];
}

export interface WorkingMemoryEntry {
  agentId: string;
  agent: string;
  content: string;
  version: number;
  updatedAt: number;
}

/** A part of a page that loads on its own: what failed is said in its place. */
export type Part<T> = { value: T; error: null } | { value: null; error: string };

/** How the API reaches the repositories, and which ones it sees. */
/** How a project runs (GET /api/autopilot; structure plan S1): its mode, and what the autopilot last did or why it stopped. */
export interface ProjectRun {
  projectId: string;
  mode: Mode;
  /** The level behind the mode; null when the API did not say. */
  autonomy: Level | null;
  /** The platform's own repository: Ugur merges, in every mode. */
  ownerMerges: boolean;
  pausedReason: string | null;
  lastNote: string | null;
  lastTickAt: number | null;
}

/** A step that is due in a project (GET /api/situation, apps/api/src/work/situation.ts). */
export interface NextStep {
  kind: string;
  label: string;
  detail?: string;
  projectId: string;
  targetId?: string;
  /** What targetId names: ticket, initiative, goal or sprint. */
  on?: string;
  /** For a flow that is stuck: why it waits, as the flow wrote it. */
  stuck?: string;
}

/** How one project stands (GET /api/situation?project=): what is due, and why it waits. */
export interface ProjectStanding {
  id: string;
  next: NextStep[];
  /** Null while somebody works in the project; missing from an API before the structure plan's S2. */
  waiting?: WaitReason | null;
  /** Its tickets that do not run, each with its reason; missing from an API before S2. */
  waits?: TicketWait[];
  /** A dev environment that does not run: the project merges only its repair until it does (S7); missing before S7. */
  incident?: DevIncident | null;
}

export interface DevIncident {
  app: string;
  text: string;
  /** The repair ticket. */
  taskId: string | null;
  taskKey: string | null;
  /** The run that failed, at GitHub. */
  logUrl: string | null;
  since: number;
}

export interface Connections {
  repositories: Part<GithubRepository[]>;
  app: Part<GithubApp>;
  canManage: boolean;
}

/** The platform's GitHub App (GET /api/github/app, ADR 0046). */
export interface GithubApp {
  source: "database" | "secrets" | "none";
  app: { slug: string; ownerLogin?: string } | null;
  installations: { id: number; account: string; selection: string; missing: string[]; reviewUrl: string }[];
  user: { login: string } | null;
  error: string | null;
  legacyToken: boolean;
}

/** The approved goal of a project (agent API: GET /api/projects/:id/goal, ADR 0059 Z3); the text is PRODUCT.md in the repository. */
export interface ProjectGoal {
  sha: string;
  commit: string | null;
  prUrl: string | null;
  /** When the owner approved it (s). */
  at: number | null;
}

export interface GoalDraft {
  initiativeId: string;
  status: "running" | "waiting_owner" | "awaiting_acceptance" | "done" | "cancelled";
  note: string | null;
  threadId: string | null;
  version: number | null;
  assessment: string | null;
  product: string | null;
  problems: string[];
  /** options: the answers to click (Projektfabrik F1), proposal one of them; missing from an API before them. */
  openQuestions: { id: string; question: string; proposal: string | null; options?: string[] }[];
  updatedAt: number;
}

export interface GoalView {
  goal: ProjectGoal | null;
  draft: GoalDraft | null;
}

/** Progress against the approved goal (PL7), as apps/api/src/projects/progress.ts counts it. */
export interface GoalCriterion {
  id: string;
  text: string;
  tickets: number;
  done: number;
  met: boolean;
}

export interface GoalMilestone {
  id: string;
  number: number;
  title: string;
  criteria: GoalCriterion[];
  met: number;
}

export interface GoalProgress {
  projectId: string;
  milestones: GoalMilestone[];
  current: string | null;
  unassigned: number;
}
