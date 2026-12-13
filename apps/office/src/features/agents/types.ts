import type { Mode } from "../../lib/mode";
import type { Origin } from "../../lib/origin";
import type { AgentLimit, Automation } from "../../lib/permissions";
import type { Readiness, SeatDevice } from "../../lib/seat";
import type { OfficeWaits, WaitReason } from "../../lib/wait";

/** Shapes of the agent API (apps/api) as the portal chat uses them. */

export interface ModelChoice {
  provider: string;
  model: string;
}

export type { Origin };

export interface Thread {
  id: string;
  agentId: string;
  /** null: the conversation is on the company level, without a repository; a project is an inner scope. */
  projectId: string | null;
  taskId: string | null;
  /** The machine whose developer this conversation is with; null or missing: the cloud, and every other agent. */
  seatId?: string | null;
  title: string | null;
  model: ModelChoice | null;
  createdBy: string | null;
  createdAt: number;
  updatedAt: number;
  lastEvent: string | null;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  /** When an answer was written (ms) and who produced it; missing where the event log no longer has the answer. */
  at?: number;
  by?: Origin;
  /** The choice under the answer (flow-plan K4); the office shows it under the newest answer only. */
  next?: NextOption[];
  /** The agent's heading for that choice. */
  nextQuestion?: string;
  /** On a message of the owner that became work: the order's id and what followed, in numbers (apps/api/src/work/order.ts). */
  order?: OrderMark;
}

export interface OrderMark {
  id: number;
  runs: number;
  tasks: number;
  pullRequests: number;
  costUsd: number;
}

/** One line of a ticket's timeline, as GET /api/tasks/:id/timeline returns it (apps/api/src/work/timeline.ts). Times in ms. */
export type TimelineEntry = { at: number } & (
  | { kind: "status"; from: string; to: string; source: string; actor: string | null; reason: string | null }
  | { kind: "step"; step: string; agentId: string; status: string; attempt: number; summary: string | null; threadId: string; endedAt: number | null }
  | { kind: "run"; runId: string; agentId: string; status: string; steps: number; costUsd: number; endedAt: number | null }
  | { kind: "verdict"; verdict: string | null; status: string; summary: string | null; agentId: string }
  | { kind: "rule"; decision: string; tool: string; reason: string; agentId: string | null }
  | { kind: "link"; link: string; ref: string; title: string | null; state: string | null; url: string | null }
);

/** Everything that followed from one order, as GET /api/usage/orders/:id returns it. */
export interface OrderTrail {
  runs: { id: string; agentId: string; status: string; taskId: string | null; costUsd: number }[];
  tasks: { id: string; key: string | null; kind: string; title: string; status: string; parentId: string | null }[];
  pullRequests: { taskId: string; projectId: string; number: number; state: string | null; title: string | null; url: string | null }[];
  totals: { runs: number; tokensIn: number; tokensOut: number; costUsd: number };
}

/** What a next step does (apps/api/src/work/situation.ts). */
export type NextKind =
  | "answer_questions"
  | "accept"
  | "approvals"
  | "unblock"
  | "start_sprint"
  | "start_task"
  | "goal"
  | "autonomy"
  | "plan"
  // Only in the platform's own notes about handed-on work (orchestration plan O2), never offered by an agent.
  | "conversation"
  | "retry"
  | "cancel"
  | "team"
  | "approve_plan";

export interface NextOption {
  label: string;
  detail?: string;
  recommended?: true;
  /** `on` says what targetId names (the platform sets it), so that a click opens the right place. */
  action?: { kind: NextKind; projectId: string; targetId?: string; on?: "initiative" | "ticket" | "goal" | "sprint" };
}

export interface Approval {
  id: string;
  agentId: string;
  threadId: string | null;
  action: string;
  summary: string | null;
  risk: string | null;
  warnings: string[];
  expiresAt: number | null;
  /** The project the action belongs to; null on the company level or for old records. */
  projectId?: string | null;
  /** The repository it writes to, owner/name; missing from an older API. */
  repo?: string | null;
  /** The ticket whose work asks; null for a conversation without one. */
  taskId?: string | null;
  /** The machine whose developer asks ("cloud", "node:<id>"); null: the cloud or no developer. */
  seatId?: string | null;
  createdAt?: number;
  /** What the action would change, as the API shows it (apps/api/src/approval-preview.ts). */
  preview?: ApprovalPreview;
}

export type ApprovalPreview =
  | { kind: "files"; branch: string | null; message: string | null; files: { path: string; delete: boolean; excerpt: string; lines: number }[] }
  | { kind: "pull_request"; branch: string | null; title: string | null; body: string }
  | null;

export interface AgentEvent {
  id: number;
  ts: number;
  type: string;
  agentId?: string;
  threadId?: string;
  taskId?: string;
  projectId?: string;
  /** The seat whose developer the event is about, as the API read it from the conversation; missing: the cloud. */
  seatId?: string;
  data?: Record<string, unknown>;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
}

/** A registered project a chat can work in (the repository its agent may read and write). */
export interface ThreadProject {
  id: string;
  name: string;
  repo: string | null;
  visibility: "public" | "private";
  /** strict: only providers without data evaluation may see this project (ADR 0033). */
  modelPolicy?: "strict" | "open";
  /** What kind of project it is (ADR 0058, B1): decides whether a new initiative is designed first (O4). */
  profile?: string | null;
}

export interface ThreadDetail {
  thread: Thread;
  /** Active projects, for switching the chat's repository. */
  projects: ThreadProject[];
  messages: ChatMessage[];
  /** private: the thread has read a private repository, so only providers without data evaluation may answer. */
  status: { running: boolean; step: number; startedAt?: number; private?: boolean };
  approvals: Approval[];
  events: AgentEvent[];
}

export interface CatalogProvider {
  id: string;
  label: string;
  shortLabel: string;
  /** The provider may use prompts for training; such models are never used for private repositories. */
  trainsOnData: boolean;
  available: boolean;
  models: { id: string; label: string; note?: string; inputUsdPerM: number | null; outputUsdPerM: number | null; discovered?: boolean }[];
}

export interface ModelCatalog {
  providers: CatalogProvider[];
  agentAliases: Record<string, string>;
}

export interface AgentSummary {
  id: string;
  name: string;
  role: string;
  summary: string;
  modelAlias: string;
  dailyBudgetUsd: number;
  desk: { x: number; y: number };
  lastEvent: string | null;
  lastEventAt: number | null;
  lastThreadId: string | null;
}

/** What every agent does, as the API keeps it; where the figures are is decided in the browser (ADR 0047). */
export interface OfficeSnapshot {
  revision: number;
  serverTime: number;
  agents: Record<string, { activity: "idle" | "working" | "waiting" | "error"; since?: number; seenAt?: number; lastEventId: number }>;
}

/** What became of a message from the office's central input, for one agent. */
export interface SentTo {
  /** The person of the office the message went to: an agent, or the developer of one seat. */
  to: string;
  ok: boolean;
  threadId?: string;
  /** The agent was at work: the message joins its run at the next step. */
  busy?: boolean;
  message?: string;
  error?: string;
}

/** Everything a chat needs, loaded together for a dialog that has no page around it. */
export interface ChatView {
  detail: ThreadDetail;
  catalog: ModelCatalog;
  liveOrigin: string | null;
}

/** Read-only configuration of one agent, as the API describes it (apps/api/src/agents/describe.ts). */
export interface AgentConfig {
  id: string;
  name: string;
  role: string;
  summary: string;
  desk: { x: number; y: number };
  model: { alias: string; chain: { provider: string; providerLabel: string; model: string; available: boolean }[] };
  tools: { name: string; description: string; requiresApproval: boolean; inputs: { name: string; required: boolean }[] }[];
  organization: {
    department: string;
    role: { id: string; name: string; purpose: string; responsibilities: string[]; capabilities: string[]; version: number };
    definition: { id: string; runtimeKey: string; version: number };
  } | null;
  work: {
    byStatus: Record<string, number>;
    active: { id: string; title: string; status: string; priority: string; updatedAt: number; threadId: string | null }[];
  };
  prompt: string;
  limits: {
    maxSteps: number;
    subrequestsPerStage: number;
    historyMessages: number;
    staleRunMinutes: number;
    approvalHours: number;
    dailyBudgetUsd: number;
    spentTodayUsd: number;
  };
  storage: {
    environment: string;
    project: { id: string; name: string; repo: string };
    database: { name: string; region: string; binding: string };
    config: { name: string; binding: string };
    files: { name: string; binding: string };
    conversations: string;
  };
  data: { threads: number; events: number; costUsdTotal: number; pendingApprovals: number; projectNotes: number };
  guardrails: { workBranch: string; agentBranchPrefix: string; neverWritesTo: string; protectedPaths: { path: string; reason: string }[] };
  credentials: { name: string; purpose: string; set: boolean }[];
  /** Missing from an API before the profile. */
  profile?: AgentProfile;
}

/** One employee's memory in one project with its kept versions (apps/api/src/knowledge/memory.ts). */
export interface AgentMemory {
  agentId: string;
  projectId: string;
  /** How long the text may be: it goes into every run. */
  limit: number;
  current: { content: string; version: number; updatedAt: number } | null;
  versions: { version: number; content: string; writtenBy: string; createdAt: number }[];
}

/** What an employee can do and has done (apps/api/src/agents/profile.ts). */
export interface AgentProfile {
  skills: { id: string; description: string; steps: string[]; profiles: string[]; rules: string[] }[];
  workflows: { kind: string; steps: { id: string; label: string; agentId: string; mine: boolean }[] }[];
  memory: {
    working: { projectId: string; project: string; content: string; version: number; updatedAt: number }[];
    shared: { projectId: string; project: string; notes: number }[];
  };
  runs: {
    total: number;
    done: number;
    failed: number;
    latest: { id: string; kind: string; status: string; startedAt: number; endedAt: number | null; projectId: string | null; title: string | null; seatId: string | null; modelCalls: number; toolCalls: number; tokensIn: number; tokensOut: number; costUsd: number }[];
  };
}

/** Settings of one agent (employee) for this tenant (agent API: GET/PUT /api/agents/:id/settings). */
export interface AgentSettings {
  model: ModelChoice | null;
  effort: "low" | "medium" | "high" | null;
  maxSteps: number | null;
  dailyBudgetUsd: number | null;
  version: number;
  updatedBy: string | null;
  updatedAt: number | null;
}

export interface AgentSettingsForm {
  settings: AgentSettings;
  catalog: ModelCatalog;
  canManage: boolean;
}

/** Office scope from the navigation: null is the whole company, otherwise one registered project. */
export type OfficeScope = string | null;

export const TASK_STATUSES = ["backlog", "ready", "in_progress", "review", "qa", "blocked", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Per project the first app's dev and production, and its open previews (GET /api/environments, ADR 0063). */
export interface EnvironmentOverview {
  projectId: string;
  app: string;
  apps: number;
  production: { url: string | null; state: string | null } | null;
  dev: { url: string | null; state: string | null } | null;
  previews: number;
}

/** Since when a ticket's work is in a stage, and where that stage runs now. */
export interface TaskStage {
  since: number;
  sha: string | null;
  url: string | null;
  state: string | null;
}

/** The preview of one of the ticket's open pull requests; current: it shows the pull request's newest commit. */
export interface TaskPreview {
  projectId: string;
  app: string;
  url: string | null;
  state: string;
  sha: string | null;
  updatedAt: number;
  current: boolean;
  pull: { number: number; title: string | null; url: string | null };
}

/** Where a ticket's work runs: per app since when on dev and in production, and its previews (GET /api/tasks/:id/environments, R8). */
export interface TaskEnvironments {
  apps: { projectId: string; app: string; dev: TaskStage | null; production: TaskStage | null }[];
  previews: TaskPreview[];
}

/** A work item as the office board shows it (agent API: GET /api/tasks). */
export interface OfficeTask {
  id: string;
  /** The ticket's key (ADR 0062), e.g. UGR-42; null while its project has no key. */
  key: string | null;
  projectId: string | null;
  title: string;
  status: TaskStatus;
  priority: "low" | "normal" | "high" | "urgent";
  storyPoints: number | null;
  threadId: string | null;
  /** Seconds since the epoch (D1 unixepoch). */
  updatedAt: number;
  agent: { id: string; name: string } | null;
  /** The role the ticket belongs to (planner or Ugur); the team's code step goes to it (O3). Missing in old answers. */
  role?: string | null;
  description: string | null;
  acceptanceCriteria: string | null;
  /** The validation contract the planner wrote (hardening plan H5a). Missing in old answers and for tickets without one. */
  claims?: TaskClaim[];
  completionNote: string | null;
  /** When Ugur ordered it through the Assistent (ADR 0073): it then runs by itself up to its merge. Missing in old answers. */
  ownerOrder?: number | null;
  /** initiative → epic → story/task (ADR 0041). */
  kind: "initiative" | "epic" | "story" | "task";
  parentId: string | null;
  latestReview: { status: string; verdict: "pass" | "changes_requested" | "needs_human" | null; summary: string | null; threadId: string | null } | null;
}

/** A change on the board; the API checks every transition again (apps/api/src/work/tasks.ts). */
export interface TaskPatch {
  status?: TaskStatus;
  agentId?: string | null;
  priority?: OfficeTask["priority"];
  completionNote?: string;
}

export interface NewTask {
  projectId: string;
  title: string;
  description: string;
  acceptanceCriteria: string;
  priority: OfficeTask["priority"];
}

/** A workplace (GET /api/seats, ADR 0048): a paired machine or the cloud, each with a developer of its own. */
export interface Seat {
  id: string;
  kind: "node" | "cloud";
  name: string;
  /** Whether the connection stands; whether the seat can take work is `readiness`. */
  status: "online" | "offline";
  readiness?: Readiness;
  /** An older seat that is the same computer, paired twice. */
  sameMachineAs?: { seatId: string; name: string; certain: boolean } | null;
  occupant: { id: string; role: string; name: string };
  device: SeatDevice | null;
  capabilities: { containers: boolean; coders: string[] } | null;
  /** The project this machine is bound to; null means every project. */
  projectId: string | null;
  lastSeenAt: number | null;
  /** What is being implemented here right now; on a machine one job at most. */
  jobs: { taskId: string; title: string; projectId: string | null; threadId: string; phase: string | null; status?: "running" | "waiting_approval"; startedAt: number }[];
  recent: SeatRun[];
  /** Newest conversations with the developer of this machine; missing from an API before ADR 0051. */
  conversations?: string[];
  /** The conversation this machine's coding CLI answers right now (ADR 0055); missing from an API before it. */
  answering?: string | null;
  /** Why this seat, ready as it is, has no ticket (masterplan R3); null while it works or cannot take one. */
  idle?: WaitReason | null;
}

/** Times in milliseconds, as the usage ledger keeps them; jobs and lastSeenAt count in seconds. */
export interface SeatRun {
  runId: string;
  threadId?: string | null;
  taskId: string | null;
  title: string | null;
  projectId: string | null;
  status: string;
  startedAt: number;
  endedAt: number | null;
}

/** The room: agents, what they do and the projects of the scope menu. Loaded once per page view. */
export interface OfficeRoom {
  agents: AgentSummary[];
  presence: OfficeSnapshot | null;
  presenceError: string | null;
  projects: ThreadProject[];
}

export type AutonomyLevel = "manual" | "balanced" | "high" | "max";

/** A wish Ugur gave the team and its planning (agent API: GET /api/initiatives, ADR 0041). */
export interface OfficeInitiative {
  id: string;
  projectId: string;
  title: string;
  brief: string | null;
  createdAt: number;
  planning: OfficeDelivery | null;
  /**
   * kind and options (Projektfabrik F1): yes_no and choice are answered with one click, proposal is the recommended
   * option; missing from an API before them, which asks free questions only.
   */
  questions: {
    id: string;
    question: string;
    why: string | null;
    proposal: string | null;
    kind?: "yes_no" | "choice" | "text";
    options?: string[];
    answer: string | null;
    askedBy: string | null;
  }[];
  artifacts: { kind: string; version: number; content: string; agentId: string | null; createdAt: number }[];
  backlog: Partial<Record<"epic" | "story" | "task", number>>;
  /** The newest review after a sprint (ADR 0059, Z4); null before the first sprint ended. */
  review?: OfficeDelivery | null;
  /** The review's patch while it waits for Ugur, checked against the plan as it is now. */
  patch?: ReviewPatch | null;
  /** The design before the plan (orchestration plan O4); missing from an API before it. */
  design?: OfficeDesign;
  /** Where the plan's sprints stand: one running, the next one waiting, or all finished; missing from an older API. */
  sprint?: "active" | "planned" | "done" | null;
}

/** An initiative's design (agent API: GET /api/initiatives, O4): whether it gets one, and the newest draft. */
export interface OfficeDesign {
  wanted: boolean;
  /** Ugur chose it for this initiative; false when the project's profile decided. */
  chosen: boolean;
  version: number | null;
  /** The Designer's text in Markdown, the wireframes named in it. */
  text: string | null;
  /** One HTML document per screen, shown in a sandbox without scripts. */
  screens: { name: string; html: string }[];
  /** Why it cannot be approved as it is; empty when it can. */
  problems: string[];
  /** Where it lies in the repository once approved, and its pull request. */
  path: string;
  pullRequest: string | null;
}

/** A review's patch in Ugur's words (agent API: GET /api/initiatives, ADR 0059, Z4). */
export interface ReviewPatch {
  /** The planner's reasons, without the block. */
  reasons: string;
  /** One line per change; empty when nothing changes or the patch cannot be read. */
  lines: string[];
  /** Why it cannot be applied as it is; empty when it can. */
  problems: string[];
}

/** A story or task of a plan, as Ugur reads it before he approves (agent API: GET /api/initiatives/:id/plan). */
export interface PlanTicket {
  id: string;
  kind: string;
  title: string;
  status: TaskStatus;
  epicId: string | null;
  role: string | null;
  storyPoints: number | null;
  /** One checkable condition per entry. */
  acceptanceCriteria: string[];
  /** What has to be finished first; may lie outside the initiative. */
  dependsOn: { id: string; title: string }[];
  issueNumber: number | null;
}

export interface PlanSprint {
  id: string;
  name: string;
  /** One sentence: what can be checked after the sprint. */
  goal: string | null;
  status: "planned" | "active" | "done";
  tickets: PlanTicket[];
}

/** The plan of an initiative: its sprints in the order they run (ADR 0054, Nachtrag 1). */
export interface OfficePlan {
  epics: { id: string; title: string }[];
  sprints: PlanSprint[];
  /** Stories and tasks that lie in no sprint. */
  unplanned: PlanTicket[];
  /** What Ugur asked to change, oldest first. */
  changeRequests: { version: number; text: string; createdAt: number }[];
}

/** A task's way through the team (agent API: GET /api/deliveries, ADR 0040 P3). */
export interface OfficeDelivery {
  id: string;
  taskId: string;
  status: "running" | "waiting_owner" | "awaiting_acceptance" | "done" | "cancelled";
  step: string;
  rework: number;
  note: string | null;
  steps: DeliveryStep[];
}

export interface DeliveryStep {
  step: string;
  label: string;
  agentId: string;
  threadId: string;
  attempt: number;
  status: string;
  summary: string | null;
  /** ms; missing from an API before this field. */
  startedAt?: number;
  /** Where the machine is that works on a running step; null in the cloud. */
  progress?: { machine: string | null; phase: "started" | "source" | "coding" | "verify" | "delivering"; since: number; startedAt: number } | null;
}

/** The policy engine as the office shows it (agent API: GET /api/policies, ADR 0040 P2). */
export interface PolicyCatalog {
  version: string;
  levels: AutonomyLevel[];
  defaultLevel: AutonomyLevel;
  classes: { id: string; label: string; levels: Record<AutonomyLevel, "allow" | "approve">; hard: boolean; frame?: string }[];
  /** `mode` and `ownerMerges` are missing from an API before the structure plan's S1. */
  projects: { projectId: string; level: AutonomyLevel; version: number; updatedBy: string | null; mode?: Mode; ownerMerges?: boolean }[];
  /** What the platform does by itself from a level on; missing from an API before ADR 0054, like the two below. */
  automations?: Automation[];
  /** What each agent can do at all, from its tools. */
  agents?: { id: string; classes: string[] }[];
  /** Where the owner holds one agent below the level of a project. */
  limits?: AgentLimit[];
}

/**
 * The work of every scope at once: all tasks, open approvals and today's spend per project. The office filters it in
 * the browser, so switching the scope needs no request; live events reload it in the background.
 */
export interface OfficeBoard {
  tasks: OfficeTask[];
  approvals: Approval[];
  /** Today (UTC); null when the usage ledger could not be read. */
  usage: { costUsd: number; calls: number; running: number; byProject: Record<string, { costUsd: number; calls: number }> } | null;
  /** Autonomy per project; null when the policy engine could not be read. */
  policies: PolicyCatalog | null;
  /** Open workflows and those of the last two weeks. */
  deliveries: OfficeDelivery[];
  initiatives: OfficeInitiative[];
  /** The workplaces; empty when they could not be read, then the office shows the one developer. */
  seats: Seat[];
  /** Why whoever is free has no work, for the firm and per project; missing from an API before the structure plan's S2. */
  waits?: OfficeWaits | null;
  /** Answers of handed-on conversations Ugur has not read yet (orchestration plan O2). */
  answers: UnreadAnswer[];
}

/** A conversation an agent handed on has answered; it waits in the conversation it came from. */
export interface UnreadAnswer {
  id: string;
  fromThread: string;
  toAgent: string;
  brief: string;
  projectId: string | null;
  at: number;
}

/** One statement of a ticket's validation contract: in which situation what holds, and which proof shows it. */
export interface TaskClaim {
  /** A1, A2, …: how the team names it. */
  key: string;
  when: string;
  then: string;
  evidence: "test" | "command" | "response" | "code";
  /** Which test, command, address or file. */
  with: string;
  state: "open" | "passed" | "failed" | "unverifiable";
  /** What QA found; null while it is open. */
  proof: string | null;
  /** How often QA found it not met. Missing in old answers. */
  failures?: number;
}
