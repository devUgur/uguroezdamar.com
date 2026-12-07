import type { Caller } from "../auth.ts";
import { openIncidents } from "../environments/incidents.ts";
import type { Env } from "../env.ts";
import { MODE_LABEL, MODES } from "../policy/mode.ts";
import { PROFILE_IDS, PROFILES } from "../profiles/catalog.ts";
import { listGroups } from "../variables/groups.ts";
import { BLUEPRINT_IDS, BLUEPRINTS, blueprintsFor } from "./blueprints.ts";
import { checkSpec, DEFAULT_MODE, planHash, planProject, type ProvisionPlan, QUESTIONS, slugOf } from "./plan.ts";
import { advance, viewRun } from "./runs.ts";
import { approveRun, createRun, type FactoryRun, inventoryOf, listRuns, loadRun, setRun } from "./store.ts";
import { planTeardown, type TeardownPlan } from "./teardown.ts";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * Creating or removing something at a provider is a hard action (policy/catalog.ts, class "infra"): no level of
 * autonomy does it, and no agent has a tool for it. Its frame is the approval of a run's plan, by the owner, with
 * both rights a new project touches: the organization and GitHub.
 */
const SCOPES = ["organization:write", "github:write"] as const;
const mayDecide = (caller: Caller) => SCOPES.every((scope) => caller.scopes.includes(scope));
const REFUSED = "Nur der Owner plant und gibt einen Lauf der Projektfabrik frei.";

/**
 * The project factory over HTTP (structure plan S7, ADR 0072):
 * - GET  /api/factory/options               the questions, kinds, blueprints, modes and variable groups of the form
 * - GET  /api/factory/runs                  the latest runs
 * - POST /api/factory/plans {answers}       the plan of a new project: what will exist, what it costs, what is missing
 * - GET  /api/factory/runs/:id              a run: plan, steps, what it made
 * - POST /api/factory/runs/:id/approve {hash}   the one approval, of exactly this plan; the steps run at once
 * - POST /api/factory/runs/:id/resume       again from the step it stopped at
 * - POST /api/factory/runs/:id/cancel       drop a plan that was not approved
 * - GET  /api/projects/:id/resources        the inventory of a project, its runs and whether dev runs
 * - POST /api/projects/:id/teardown         the plan of taking it down; approved like any plan
 *
 * No answer carries a value of the vault; a plan names variables, never what they hold.
 */
export async function handleFactory(request: Request, env: Env, caller: Caller, path: string, url: URL): Promise<Response | null> {
  const method = request.method;
  const body = async () => ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

  if (path === "/api/factory/options" && method === "GET") {
    const groups = await listGroups(env, caller.tenantId);
    return json({
      questions: QUESTIONS,
      profiles: PROFILE_IDS.map((id) => ({ id, label: PROFILES[id].label, summary: PROFILES[id].summary, blueprints: blueprintsFor(id).map((blueprint) => blueprint.id) })),
      blueprints: BLUEPRINT_IDS.map((id) => ({ id, label: BLUEPRINTS[id].label, summary: BLUEPRINTS[id].summary, environment: BLUEPRINTS[id].environment, needs: BLUEPRINTS[id].needs })),
      modes: MODES.map((id) => ({ id, label: MODE_LABEL[id] })),
      defaultMode: DEFAULT_MODE,
      groups: groups.map((group) => ({ id: group.id, name: group.name, note: group.note, variables: group.variables })),
      mayDecide: mayDecide(caller),
    });
  }

  if (path === "/api/factory/slug" && method === "GET") return json({ slug: slugOf(url.searchParams.get("name") ?? "") });

  if (path === "/api/factory/runs" && method === "GET") {
    const runs = await listRuns(env, caller.tenantId);
    return json({ runs: await Promise.all(runs.map((run) => viewRun(env, run))) });
  }

  if (path === "/api/factory/plans" && method === "POST") {
    if (!mayDecide(caller)) return json({ error: REFUSED }, 403);
    const checked = checkSpec(await body());
    if ("errors" in checked) return json({ error: checked.errors.join(" "), errors: checked.errors }, 400);
    const plan = await planProject(env, caller.tenantId, checked.spec, url.origin);
    const run = await createRun(env, caller.tenantId, { kind: "provision", projectId: null, spec: checked.spec, plan, hash: await planHash(checked.spec, plan), actor: caller.actor });
    return json({ run: await viewRun(env, run) }, 201);
  }

  const runMatch = path.match(/^\/api\/factory\/runs\/([0-9a-f-]{36})(?:\/(approve|resume|cancel))?$/);
  if (runMatch) {
    const run = await loadRun(env, caller.tenantId, runMatch[1] as string);
    if (!run) return json({ error: "Lauf nicht gefunden." }, 404);
    const action = runMatch[2];
    if (!action && method === "GET") return json({ run: await viewRun(env, run) });
    if (method !== "POST" || !action) return json({ error: "Methode nicht erlaubt." }, 405);
    if (!mayDecide(caller)) return json({ error: REFUSED }, 403);

    if (action === "cancel") {
      if (run.status !== "planned") return json({ error: "Nur ein Plan, der noch nicht freigegeben ist, lässt sich verwerfen." }, 409);
      return json({ run: await viewRun(env, await setRun(env, run, { status: "cancelled", note: `Verworfen von ${caller.actor}` })) });
    }
    if (action === "resume") {
      if (run.status !== "failed" && run.status !== "waiting") return json({ error: "Dieser Lauf wartet nicht auf eine Fortsetzung." }, 409);
      return json({ run: await viewRun(env, await advance(env, caller, run)) });
    }
    // approve: of exactly the plan the owner saw, and only while nothing stands against it.
    const input = await body();
    if (run.status !== "planned") return json({ error: "Dieser Plan ist schon freigegeben oder verworfen." }, 409);
    if (input.hash !== run.hash) return json({ error: "Der Plan hat sich geändert: Die Freigabe gilt genau dem Plan, den du gesehen hast. Lade ihn neu." }, 409);
    const fresh = await again(env, caller, run);
    if ("error" in fresh) return json({ error: fresh.error }, fresh.status);
    const blocking = fresh.problems.filter((problem) => problem.blocks);
    if (blocking.length) return json({ error: `Noch nicht freigebbar: ${blocking.map((problem) => problem.text).join(" ")}`, problems: fresh.problems }, 409);
    if (!(await approveRun(env, run, caller.actor))) return json({ error: "Dieser Plan wurde gleichzeitig freigegeben oder verworfen." }, 409);
    const approved = (await loadRun(env, caller.tenantId, run.id)) as FactoryRun;
    return json({ run: await viewRun(env, await advance(env, caller, approved)) });
  }

  const projectMatch = path.match(/^\/api\/projects\/([^/]+)\/(resources|teardown)$/);
  if (projectMatch) {
    const projectId = decodeURIComponent(projectMatch[1] as string);
    if (projectMatch[2] === "resources" && method === "GET") {
      const [resources, runs, incidents] = await Promise.all([inventoryOf(env, caller.tenantId, projectId), listRuns(env, caller.tenantId, projectId, 5), openIncidents(env, caller.tenantId, projectId)]);
      return json({ resources, runs: await Promise.all(runs.map((run) => viewRun(env, run))), incidents, mayDecide: mayDecide(caller) });
    }
    if (projectMatch[2] === "teardown" && method === "POST") {
      if (!mayDecide(caller)) return json({ error: REFUSED }, 403);
      const open = (await listRuns(env, caller.tenantId, projectId, 5)).find((run) => run.kind === "teardown" && (run.status === "planned" || run.status === "running" || run.status === "failed"));
      if (open && open.status !== "planned") return json({ error: "Für dieses Projekt läuft schon ein Abbau; setze ihn fort.", run: await viewRun(env, open) }, 409);
      const plan = await planTeardown(env, caller.tenantId, projectId);
      if ("error" in plan) return json({ error: plan.error }, plan.status);
      // A plan that was shown and not approved is replaced: the inventory may have changed since.
      if (open) await setRun(env, open, { status: "cancelled", note: "Durch einen neuen Plan ersetzt." });
      const spec = { projectId };
      const run = await createRun(env, caller.tenantId, { kind: "teardown", projectId, spec, plan, hash: await planHash(spec, plan), actor: caller.actor });
      return json({ run: await viewRun(env, run) }, 201);
    }
  }
  return null;
}

/** The problems of a plan as they are now: a name taken or a variable removed since the plan was made counts. */
async function again(env: Env, caller: Caller, run: FactoryRun): Promise<{ problems: ProvisionPlan["problems"] } | { error: string; status: number }> {
  if (run.kind === "teardown") {
    const plan = await planTeardown(env, caller.tenantId, run.projectId ?? "");
    if ("error" in plan) return plan;
    // What would be taken down must still be what was shown.
    if ((await planHash(run.spec, plan)) !== run.hash) return { error: "Das Inventar hat sich seit dem Plan geändert. Lege den Abbau neu an.", status: 409 };
    return { problems: (plan as TeardownPlan).problems };
  }
  const checked = checkSpec(run.spec as Record<string, unknown>);
  if ("errors" in checked) return { error: checked.errors.join(" "), status: 400 };
  const plan = await planProject(env, caller.tenantId, checked.spec, (run.plan as ProvisionPlan).vault);
  if ((await planHash(checked.spec, plan)) !== run.hash) return { error: "Was der Plan anlegen würde, hat sich geändert. Lege ihn neu an.", status: 409 };
  return { problems: plan.problems };
}
