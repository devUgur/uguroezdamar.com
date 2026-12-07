import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { startGoal } from "../projects/goal.ts";
import { setProjectProfile } from "../projects/policy.ts";
import { ProjectError, registerProject } from "../projects/repositories.ts";
import { setProjectGroups } from "../variables/groups.ts";
import { setMode } from "../work/mode.ts";
import { WorkflowError } from "../workflow/engine.ts";
import { BLUEPRINTS, DEV_BRANCH, devWorker, STARTER_APP } from "./blueprints.ts";
import type { ProjectSpec, ProvisionPlan, ProvisionStep } from "./plan.ts";
import { commitStarter, createRepository, FactoryError, findRepository, teamSees } from "./providers.ts";
import { adoptResources, type FactoryRun, markResource, resourcesOfRun, setRun, writeAhead } from "./store.ts";

/**
 * The steps that build a project (ADR 0072), in the plan's order. Each one can be repeated: it first looks at what its
 * earlier attempt left (the inventory line, the provider's state) and only does what is still missing. A step either
 * finishes, waits for something outside (`wait`), or throws with the reason; the run then stops there and continues
 * from the same step.
 */
export type StepResult = { done: true; run: FactoryRun } | { wait: string; run: FactoryRun };

export interface StepContext {
  env: Env;
  caller: Caller;
  run: FactoryRun;
}

const specOf = (run: FactoryRun) => run.spec as ProjectSpec;
const planOf = (run: FactoryRun) => run.plan as ProvisionPlan;
const POSITION = { repository: 0, project: 1, variables: 2, worker: 3 } as const;

function projectOf(run: FactoryRun): string {
  if (!run.projectId) throw new FactoryError("Das Projekt ist noch nicht angelegt; der Lauf beginnt von vorn.", 409);
  return run.projectId;
}

async function repository({ env, run }: StepContext): Promise<StepResult> {
  const spec = specOf(run);
  const plan = planOf(run);
  const { resource, fresh } = await writeAhead(env, run, { kind: "repository", provider: "github", name: plan.repo, position: POSITION.repository });
  if (resource.state === "created") return { done: true, run };
  if (resource.state === "failed") throw new FactoryError(`Der Name ${plan.repo} war beim Anlegen schon vergeben. Lege einen neuen Plan mit einem anderen Namen an.`, 409);
  // The name was free when the plan was approved. Found now by the first attempt, the repository is somebody else's.
  if (fresh && (await findRepository(env, run.tenantId, plan.repo))) {
    await markResource(env, run.tenantId, resource.id, { state: "failed", note: "Name inzwischen vergeben; nichts angelegt." });
    throw new FactoryError(`Ein Repository ${plan.repo} gibt es inzwischen. Lege einen neuen Plan mit einem anderen Namen an.`, 409);
  }
  const created = await createRepository(env, run.tenantId, { owner: plan.account, name: spec.slug, description: spec.wish, private: spec.private });
  await markResource(env, run.tenantId, resource.id, { state: "created", externalId: String(created.id), url: created.url });
  return { done: true, run };
}

async function access({ env, run }: StepContext): Promise<StepResult> {
  const plan = planOf(run);
  const repo = await findRepository(env, run.tenantId, plan.repo);
  if (!repo) throw new FactoryError(`Das Repository ${plan.repo} ist nicht mehr da.`, 409);
  const seen = await teamSees(env, run.tenantId, repo);
  if (!seen.sees) throw new FactoryError(seen.hint ?? `Das Team erreicht ${plan.repo} nicht.`, 409);
  return { done: true, run };
}

async function project({ env, caller, run }: StepContext): Promise<StepResult> {
  const spec = specOf(run);
  const plan = planOf(run);
  const { resource } = await writeAhead(env, run, { kind: "project", provider: "platform", name: spec.name, position: POSITION.project });
  let registered: { id: string; created: boolean };
  try {
    registered = await registerProject(env, run.tenantId, plan.repo);
  } catch (error) {
    if (error instanceof ProjectError) throw new FactoryError(error.message, error.status);
    throw error;
  }
  // Agents of a project with a dev environment start from dev and merge into dev; main changes by a release only.
  const writeMode = BLUEPRINTS[spec.blueprint].environment ? "dev-first" : "pr-only";
  await env.DB.prepare("UPDATE projects SET name = ?, write_mode = ? WHERE tenant_id = ? AND id = ?").bind(spec.name, writeMode, run.tenantId, registered.id).run();
  await setProjectProfile(env, run.tenantId, registered.id, { profile: spec.profile });
  await markResource(env, run.tenantId, resource.id, { state: "created", externalId: registered.id });
  const next = await setRun(env, run, { projectId: registered.id });
  await adoptResources(env, next, registered.id);
  await emit(env, { tenantId: run.tenantId, projectId: registered.id, type: "project_changed", data: { by: caller.actor, factory: run.id } });
  return { done: true, run: next };
}

async function variables({ env, caller, run }: StepContext): Promise<StepResult> {
  const plan = planOf(run);
  const projectId = projectOf(run);
  const { resource } = await writeAhead(env, run, { kind: "variables", provider: "platform", name: "Variablengruppen", position: POSITION.variables });
  if (resource.state !== "created") {
    await setProjectGroups(env, run.tenantId, caller.actor, projectId, plan.groups.map((group) => group.id));
    await markResource(env, run.tenantId, resource.id, { state: "created", note: plan.groups.map((group) => group.name).join(", ") });
  }
  return { done: true, run };
}

async function scaffold({ env, run }: StepContext): Promise<StepResult> {
  const spec = specOf(run);
  const plan = planOf(run);
  projectOf(run);
  // The Worker does not exist yet: the first run of the workflow creates it. Its line is written now, before the push
  // that starts that run, so the inventory knows of it whatever happens after.
  await writeAhead(env, run, { kind: "worker", provider: "cloudflare", name: devWorker(spec.slug), position: POSITION.worker });
  const repo = await findRepository(env, run.tenantId, plan.repo);
  if (!repo) throw new FactoryError(`Das Repository ${plan.repo} ist nicht mehr da.`, 409);
  const files = BLUEPRINTS[spec.blueprint].files({ slug: spec.slug, name: spec.name, wish: spec.wish, owner: plan.account, platformRepo: env.DEFAULT_REPO, vault: plan.vault });
  await commitStarter(env, run.tenantId, plan.repo, { branch: DEV_BRANCH, from: repo.defaultBranch, message: `Start: ${spec.name} (Projektfabrik)`, files });
  return { done: true, run };
}

async function goal({ env, caller, run }: StepContext): Promise<StepResult> {
  try {
    await startGoal(env, caller, projectOf(run), specOf(run).wish);
  } catch (error) {
    // An earlier attempt of this step already started the draft.
    if (!(error instanceof WorkflowError && error.status === 409)) throw error instanceof WorkflowError ? new FactoryError(error.message, error.status) : error;
  }
  return { done: true, run };
}

async function mode({ env, caller, run }: StepContext): Promise<StepResult> {
  const projectId = projectOf(run);
  // Null means somebody changed the level in between; the second try reads the new version.
  const changed = (await setMode(env, caller, projectId, specOf(run).mode)) ?? (await setMode(env, caller, projectId, specOf(run).mode));
  if (!changed) throw new FactoryError("Die Betriebsart ließ sich nicht setzen: Die Stufe des Projekts wurde gleichzeitig geändert.", 409);
  return { done: true, run };
}

/** The last step of a project with an environment: done when its dev address runs. Called again by every deployment. */
async function dev({ env, run }: StepContext): Promise<StepResult> {
  const projectId = projectOf(run);
  const slot = await env.DB.prepare("SELECT state, url FROM environments WHERE tenant_id = ? AND project_id = ? AND app = ? AND slot = 'dev'").bind(run.tenantId, projectId, STARTER_APP).first<{ state: string; url: string | null }>();
  if (slot?.state === "active") {
    const worker = (await resourcesOfRun(env, run.tenantId, run.id)).find((entry) => entry.kind === "worker");
    if (worker) await markResource(env, run.tenantId, worker.id, { state: "created", url: slot.url });
    return { done: true, run };
  }
  if (slot?.state === "failed") return { wait: "Das erste Dev-Deployment ist gescheitert. Das Reparatur-Ticket steht im Projekt; sobald Dev läuft, ist dieser Lauf fertig.", run };
  return { wait: "Der Ablauf auf GitHub baut die Dev-Umgebung; das dauert einige Minuten. Die Adresse erscheint hier und in der Projektakte von selbst.", run };
}

export const PROVISION_STEPS: Record<ProvisionStep, (context: StepContext) => Promise<StepResult>> = { repository, access, project, variables, scaffold, goal, mode, dev };

/** The order of this run's steps, as its plan fixed it. */
export const provisionOrder = (run: FactoryRun): string[] => planOf(run).steps.map((step) => step.id);
