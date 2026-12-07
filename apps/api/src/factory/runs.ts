import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { GithubAccessError } from "../github/app.ts";
import { VaultError } from "../variables/crypto.ts";
import { STEP_LABEL } from "./plan.ts";
import { PROVISION_STEPS, provisionOrder, type StepContext, type StepResult } from "./provision.ts";
import { FactoryError } from "./providers.ts";
import { type FactoryRun, inventoryOf, type Resource, resourcesOfRun, setRun, waitingRuns } from "./store.ts";
import { TEARDOWN_LABEL, TEARDOWN_STEPS, teardownNote, teardownOrder } from "./teardown.ts";

/**
 * Runs the steps of an approved plan, one after the other (ADR 0072). A step that fails stops the run at that step
 * with the reason; "Fortsetzen" starts again from there, and since every step looks first at what is already done, a
 * repeat does no harm. A step that waits for something outside leaves the run "waiting"; the event that brings it
 * (a deployment) calls `advance` again.
 */
const stepsOf = (run: FactoryRun): { order: string[]; table: Record<string, (context: StepContext) => Promise<StepResult>>; labels: Record<string, string> } =>
  run.kind === "provision" ? { order: provisionOrder(run), table: PROVISION_STEPS, labels: STEP_LABEL } : { order: teardownOrder(run), table: TEARDOWN_STEPS, labels: TEARDOWN_LABEL };

/** A fault a step may end with: the reason is Ugur's to read. Anything else is a defect and is thrown on. */
function reasonOf(error: unknown): string | null {
  if (error instanceof FactoryError || error instanceof VaultError || error instanceof GithubAccessError) return error.message;
  return null;
}

export async function advance(env: Env, caller: Caller, start: FactoryRun): Promise<FactoryRun> {
  const { order, table } = stepsOf(start);
  let run = start;
  let index = Math.max(0, run.step ? order.indexOf(run.step) : 0);
  run = await setRun(env, run, { status: "running", step: order[index] ?? null, note: null });
  while (index < order.length) {
    const id = order[index] as string;
    const step = table[id];
    if (!step) return setRun(env, run, { status: "failed", step: id, note: `Unbekannter Schritt „${id}“.` });
    let result: StepResult;
    try {
      result = await step({ env, caller, run });
    } catch (error) {
      const reason = reasonOf(error);
      if (reason === null) {
        await setRun(env, run, { status: "failed", step: id, note: "Der Schritt ist an einem Fehler der Plattform gescheitert; die Ursache steht im Log." });
        throw error;
      }
      return setRun(env, run, { status: "failed", step: id, note: reason });
    }
    run = result.run;
    if ("wait" in result) return setRun(env, run, { status: "waiting", step: id, note: result.wait });
    index += 1;
    if (index < order.length) run = await setRun(env, run, { step: order[index] ?? null });
  }
  const note = run.kind === "teardown" ? await teardownNote(env, run) : "Fertig: Das Projekt steht, und das Team hat mit dem Ziel begonnen.";
  return setRun(env, run, { status: "done", step: null, note });
}

/** A deployment changed the dev environment: the runs of this project that waited for it look again. */
export async function advanceWaiting(env: Env, tenantId: string, projectId: string): Promise<number> {
  let moved = 0;
  for (const run of await waitingRuns(env, tenantId, projectId)) {
    const after = await advance(env, { actor: "factory", tenantId, scopes: [] }, run);
    if (after.status !== "waiting") moved += 1;
  }
  return moved;
}

export interface RunView extends Omit<FactoryRun, "tenantId"> {
  steps: { id: string; label: string; state: "done" | "running" | "waiting" | "failed" | "pending" }[];
  resources: Resource[];
}

/** A run as the Office shows it: its plan, where it stands, and what it has made. */
export async function viewRun(env: Env, run: FactoryRun): Promise<RunView> {
  const { order, labels } = stepsOf(run);
  const at = run.step ? order.indexOf(run.step) : -1;
  const stateOf = (index: number): RunView["steps"][number]["state"] => {
    if (run.status === "done") return "done";
    if (run.status === "planned" || run.status === "cancelled" || at < 0) return "pending";
    if (index < at) return "done";
    if (index > at) return "pending";
    return run.status === "failed" ? "failed" : run.status === "waiting" ? "waiting" : "running";
  };
  const { tenantId: _tenant, ...rest } = run;
  return { ...rest, steps: order.map((id, index) => ({ id, label: labels[id] ?? id, state: stateOf(index) })), resources: run.kind === "teardown" && run.projectId ? await inventoryOf(env, run.tenantId, run.projectId) : await resourcesOfRun(env, run.tenantId, run.id) };
}
