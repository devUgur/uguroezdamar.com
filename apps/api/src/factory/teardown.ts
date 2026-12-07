import type { Env } from "../env.ts";
import { ProjectError, unregisterProject } from "../projects/repositories.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { setProjectGroups } from "../variables/groups.ts";
import { deliver, projectVariables } from "../variables/store.ts";
import { listTokens, revokeToken } from "../variables/tokens.ts";
import { setMode } from "../work/mode.ts";
import { cancelWorkflow, WorkflowError } from "../workflow/engine.ts";
import type { PlanProblem, PlanResource } from "./plan.ts";
import type { StepContext, StepResult } from "./provision.ts";
import { archiveRepository, deleteWorker, FactoryError } from "./providers.ts";
import { type FactoryRun, inventoryOf, markResource, type Resource } from "./store.ts";

/**
 * Taking a project of the factory down (project factory plan B6; ADR 0072): the teardown walks the inventory and
 * nothing else. What a provider holds is removed there first, while the project still has its access; then the
 * grants, the repository and the project. A repository is archived, never deleted: that is undone with one click at
 * GitHub, a deletion is not. What could not be removed stays in the inventory as "kept" with the reason.
 */
export const TEARDOWN_LABEL = {
  stop: "Arbeit anhalten",
  worker: "Dev-Umgebung beim Anbieter löschen",
  variables: "Variablen und Lese-Tokens lösen",
  repository: "Repository archivieren",
  project: "Projekt in der Plattform archivieren",
} as const;
export type TeardownStep = keyof typeof TEARDOWN_LABEL;

export interface TeardownPlan {
  project: { id: string; name: string };
  resources: (PlanResource & { id: string; state: string; action: string })[];
  steps: { id: TeardownStep; label: string }[];
  costs: string[];
  problems: PlanProblem[];
}

const HOSTING = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"] as const;
/** What still exists, as far as the inventory knows. */
const live = (resource: Resource) => resource.state === "planned" || resource.state === "created" || resource.state === "kept";

const ACTION: Record<string, string> = {
  repository: "wird archiviert (nur noch lesbar; bei GitHub mit einem Klick rückgängig)",
  project: "wird archiviert; Tickets, Gespräche und Verlauf bleiben lesbar",
  variables: "Gruppen werden gelöst, Lese-Tokens widerrufen; die Gruppen und ihre Werte bleiben im Tresor",
  worker: "wird gelöscht, mit allen Vorschauen",
};

export async function planTeardown(env: Env, tenantId: string, projectId: string): Promise<TeardownPlan | { error: string; status: number }> {
  if (tenantId === OWNER_TENANT && projectId === "uguroezdamar") return { error: "Das Hauptprojekt lässt sich nicht abbauen.", status: 409 };
  const project = await env.DB.prepare("SELECT id, name FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, projectId).first<{ id: string; name: string }>();
  if (!project) return { error: "Projekt nicht gefunden oder nicht aktiv.", status: 404 };
  const inventory = (await inventoryOf(env, tenantId, projectId)).filter(live);
  if (!inventory.length) return { error: "Für dieses Projekt hat die Fabrik nichts angelegt. Ein verbundenes Repository entfernst du unter Einstellungen des Projekts; es bleibt bei GitHub unberührt.", status: 409 };

  const problems: PlanProblem[] = [];
  if (inventory.some((entry) => entry.kind === "worker")) {
    const names = new Set((await projectVariables(env, tenantId, projectId, { plain: false })).matrix.filter((row) => row.stages.development).map((row) => row.name));
    const missing = HOSTING.filter((name) => !names.has(name));
    if (missing.length) problems.push({ text: `Im Tresor fehlt für dieses Projekt ${missing.join(", ")} (Stufe „Entwicklung“). Ohne sie bleibt der Worker beim Anbieter stehen und im Inventar als „geblieben“.`, blocks: false });
  }
  const order: TeardownStep[] = ["stop", "worker", "variables", "repository", "project"];
  const has = (kind: string) => inventory.some((entry) => entry.kind === kind);
  return {
    project,
    resources: inventory.map((entry) => ({ id: entry.id, kind: entry.kind, provider: entry.provider, name: entry.name, state: entry.state, text: entry.note ?? "", action: ACTION[entry.kind] ?? "wird entfernt" })),
    steps: order.filter((id) => id === "stop" || id === "project" || has(id)).map((id) => ({ id, label: TEARDOWN_LABEL[id] })),
    costs: ["Der Abbau kostet nichts. Danach entstehen für dieses Projekt keine Läufe, keine Aufrufe und keine Arbeit des Teams mehr."],
    problems,
  };
}

const projectOf = (run: FactoryRun): string => run.projectId as string;
const mine = async (env: Env, run: FactoryRun, kind: string) => (await inventoryOf(env, run.tenantId, projectOf(run))).filter((entry) => entry.kind === kind && live(entry));

async function stop({ env, caller, run }: StepContext): Promise<StepResult> {
  const projectId = projectOf(run);
  await setMode(env, caller, projectId, "off");
  const { results } = await env.DB.prepare("SELECT task_id FROM workflow_runs WHERE tenant_id = ? AND project_id = ? AND status IN ('running', 'waiting_owner', 'awaiting_acceptance') LIMIT 50").bind(run.tenantId, projectId).all<{ task_id: string }>();
  for (const row of results) {
    await cancelWorkflow(env, caller, row.task_id).catch((error: unknown) => {
      if (!(error instanceof WorkflowError)) throw error;
    });
  }
  return { done: true, run };
}

async function worker({ env, caller, run }: StepContext): Promise<StepResult> {
  const workers = await mine(env, run, "worker");
  if (!workers.length) return { done: true, run };
  // The platform uses the project's own access to its hosting, read here and handed to the provider; no model sees it.
  const delivered = await deliver(env, run.tenantId, projectOf(run), "development", `factory:${caller.actor}`);
  const token = delivered.find((entry) => entry.name === HOSTING[0])?.value;
  const accountId = delivered.find((entry) => entry.name === HOSTING[1])?.value;
  for (const entry of workers) {
    if (!token || !accountId) {
      await markResource(env, run.tenantId, entry.id, { state: "kept", note: `Nicht gelöscht: Im Tresor fehlt der Zugang zum Hosting (${HOSTING.join(", ")}). Im Dashboard des Anbieters löschen.` });
      continue;
    }
    try {
      const outcome = await deleteWorker({ token, accountId }, entry.name);
      await markResource(env, run.tenantId, entry.id, { state: "removed", note: outcome === "gone" ? "Beim Anbieter war keiner (mehr) da." : "Beim Anbieter gelöscht." });
    } catch (error) {
      if (!(error instanceof FactoryError) || error.status !== 403) throw error;
      await markResource(env, run.tenantId, entry.id, { state: "kept", note: `Nicht gelöscht: ${error.message}` });
    }
  }
  return { done: true, run };
}

async function variables({ env, caller, run }: StepContext): Promise<StepResult> {
  const projectId = projectOf(run);
  await setProjectGroups(env, run.tenantId, caller.actor, projectId, []);
  for (const token of await listTokens(env, run.tenantId, projectId)) await revokeToken(env, run.tenantId, caller.actor, projectId, token.id);
  for (const entry of await mine(env, run, "variables")) await markResource(env, run.tenantId, entry.id, { state: "removed", note: "Gruppen gelöst, Lese-Tokens widerrufen." });
  return { done: true, run };
}

async function repository({ env, run }: StepContext): Promise<StepResult> {
  for (const entry of await mine(env, run, "repository")) {
    try {
      const outcome = await archiveRepository(env, run.tenantId, entry.name);
      await markResource(env, run.tenantId, entry.id, outcome === "gone" ? { state: "removed", note: "Bei GitHub nicht mehr vorhanden." } : { state: "archived", note: "Archiviert: nur noch lesbar, bei GitHub rückgängig zu machen." });
    } catch (error) {
      if (!(error instanceof FactoryError) || error.status !== 403) throw error;
      await markResource(env, run.tenantId, entry.id, { state: "kept", note: `Nicht archiviert: ${error.message}` });
    }
  }
  return { done: true, run };
}

async function project({ env, run }: StepContext): Promise<StepResult> {
  try {
    await unregisterProject(env, run.tenantId, projectOf(run));
  } catch (error) {
    if (error instanceof ProjectError) throw new FactoryError(error.message, error.status);
    throw error;
  }
  for (const entry of await inventoryOf(env, run.tenantId, projectOf(run))) {
    if (entry.kind === "project" && live(entry)) await markResource(env, run.tenantId, entry.id, { state: "archived", note: "Archiviert; der Verlauf bleibt lesbar." });
  }
  return { done: true, run };
}

export const TEARDOWN_STEPS: Record<TeardownStep, (context: StepContext) => Promise<StepResult>> = { stop, worker, variables, repository, project };

export const teardownOrder = (run: FactoryRun): string[] => (run.plan as TeardownPlan).steps.map((step) => step.id);

/** What a finished teardown says: everything gone, or what stayed and why. */
export async function teardownNote(env: Env, run: FactoryRun): Promise<string> {
  const kept = (await inventoryOf(env, run.tenantId, projectOf(run))).filter((entry) => entry.state === "kept");
  if (!kept.length) return "Abgebaut: Alles aus dem Inventar ist entfernt oder archiviert.";
  return `Abgebaut bis auf ${kept.length === 1 ? "eine Ressource" : `${kept.length} Ressourcen`}: ${kept.map((entry) => entry.name).join(", ")}. Der Grund steht im Inventar.`;
}
