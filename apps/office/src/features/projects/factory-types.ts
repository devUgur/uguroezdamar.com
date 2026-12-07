/**
 * The project factory as the agent API says it (apps/api/src/factory; structure plan S7, ADR 0072): a run is a plan
 * the owner approves once, then steps, and an inventory of everything it made. The API decides all of it; the office
 * shows it and never holds a value of the vault.
 */
export type RunKind = "provision" | "teardown";
export type RunStatus = "planned" | "running" | "waiting" | "done" | "failed" | "cancelled";
export type StepState = "done" | "running" | "waiting" | "failed" | "pending";
export type ResourceState = "planned" | "created" | "removed" | "archived" | "kept" | "failed";

export interface FactoryQuestion {
  id: string;
  label: string;
  hint: string;
}

export interface FactoryOptions {
  questions: FactoryQuestion[];
  profiles: { id: string; label: string; summary: string; blueprints: string[] }[];
  blueprints: { id: string; label: string; summary: string; environment: boolean; needs: string[] }[];
  modes: { id: string; label: string }[];
  defaultMode: string;
  groups: { id: string; name: string; note: string | null; variables: number }[];
  mayDecide: boolean;
}

export interface PlanResource {
  kind: string;
  provider: string;
  name: string;
  text: string;
  /** In a teardown: what happens to it. */
  action?: string;
}

export interface PlanProblem {
  text: string;
  /** The plan cannot be approved until this is solved. */
  blocks: boolean;
}

/** What a plan says, for a new project and for a teardown alike. */
export interface FactoryPlan {
  repo?: string;
  blueprint?: { id: string; label: string; environment: boolean };
  mode?: { id: string; label: string };
  project?: { id: string; name: string };
  resources: PlanResource[];
  costs: string[];
  problems: PlanProblem[];
}

export interface FactoryResource {
  id: string;
  runId: string;
  projectId: string | null;
  kind: string;
  provider: string;
  name: string;
  url: string | null;
  state: ResourceState;
  note: string | null;
  updatedAt: number;
}

export interface FactoryRun {
  id: string;
  kind: RunKind;
  projectId: string | null;
  status: RunStatus;
  step: string | null;
  spec: { name?: string; wish?: string };
  plan: FactoryPlan;
  /** The approval names exactly this plan. */
  hash: string;
  note: string | null;
  createdBy: string | null;
  approvedBy: string | null;
  approvedAt: number | null;
  createdAt: number;
  updatedAt: number;
  steps: { id: string; label: string; state: StepState }[];
  resources: FactoryResource[];
}

export const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Tone = "good" | "quiet" | "bad";

export const RUN_STATUS: Record<RunStatus, { label: string; tone: Tone }> = {
  planned: { label: "Wartet auf deine Freigabe", tone: "quiet" },
  running: { label: "Läuft", tone: "good" },
  waiting: { label: "Wartet", tone: "quiet" },
  done: { label: "Fertig", tone: "good" },
  failed: { label: "Angehalten", tone: "bad" },
  cancelled: { label: "Verworfen", tone: "quiet" },
};

export const RESOURCE_STATE: Record<ResourceState, { label: string; tone: Tone }> = {
  planned: { label: "wird angelegt", tone: "quiet" },
  created: { label: "angelegt", tone: "good" },
  removed: { label: "entfernt", tone: "quiet" },
  archived: { label: "archiviert", tone: "quiet" },
  kept: { label: "geblieben", tone: "bad" },
  failed: { label: "gescheitert", tone: "bad" },
};

const KIND: Record<string, string> = { repository: "Repository", project: "Projekt", variables: "Variablen", worker: "Dev-Umgebung" };
const PROVIDER: Record<string, string> = { github: "GitHub", cloudflare: "Cloudflare", platform: "Plattform" };

export const kindLabel = (kind: string): string => KIND[kind] ?? kind;
export const providerLabel = (provider: string): string => PROVIDER[provider] ?? provider;

/** What a run is about, in a few words: the project's name. */
export const runTitle = (run: Pick<FactoryRun, "kind" | "spec" | "plan">): string =>
  run.kind === "teardown" ? `Abbau: ${run.plan.project?.name ?? "Projekt"}` : (run.spec.name ?? "Neues Projekt");

/** A run that still moves by itself: the page looks again while it does. */
export const isMoving = (status: RunStatus): boolean => status === "running" || status === "waiting";

/** What still exists at a provider or in the platform, as far as the inventory knows. */
export const isLive = (resource: Pick<FactoryResource, "state">): boolean => resource.state === "planned" || resource.state === "created" || resource.state === "kept";

/** Whether the plan may be approved: nothing that blocks stands against it. */
export const blockers = (plan: FactoryPlan): PlanProblem[] => plan.problems.filter((problem) => problem.blocks);

/** An address the office links: only https, whatever the API or a provider said. */
export const safeUrl = (url: string | null | undefined): string | null => (url && /^https:\/\/[^\s]+$/.test(url) ? url : null);
