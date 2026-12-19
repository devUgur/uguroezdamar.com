import { afterEach, describe, expect, it, vi } from "vitest";
// The scenario first: it loads the engine before the work modules, as the API's entry does.
import { OWNER, PROJECT, projectScenario as setup, ticket } from "./_helpers/project-scenario.ts";
import { mergeHold, openIncidents } from "../apps/api/src/environments/incidents.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { followDev } from "../apps/api/src/work/dev-health.ts";
import { heldByDev, ticketWait, WAITS_FOR_DEV } from "../apps/api/src/work/reason.ts";

/**
 * Structure plan S7, SD8 (ADR 0072): the state after a deployment counts. A dev deployment that failed on purpose
 * makes exactly one ticket with the run as evidence, and the project merges nothing else until dev runs again; then
 * the held ticket is merged without a click.
 *
 * Before this the mirror stored the failed deployment and showed it, and the project merged on (finding 2.6).
 */
afterEach(() => vi.unstubAllGlobals());

const RUN = "https://github.com/devUgur/mein-neues-projekt/actions/runs/77";
const REPAIR = "Dev läuft nicht: App „web“";

async function scenario() {
  const h = await setup();
  await ensureProjectKeys(h.env, "owner");
  /** The mirror's state of the dev slot, as a deployment status leaves it (environments/deployments.ts). */
  const dev = async (id: number, state: "success" | "failure") => {
    const sha = String(id).padStart(40, "a");
    await h.db.prepare(
      "INSERT INTO deployments (tenant_id, project_id, id, environment, app, slot, stage, sha, ref, state, log_url, created_at, updated_at) VALUES ('owner', ?, ?, 'web-dev', 'web', 'dev', 'dev', ?, 'dev', ?, ?, unixepoch(), unixepoch())",
    ).bind(PROJECT, id, sha, state, RUN).run();
    await h.db.prepare(
      `INSERT INTO environments (tenant_id, project_id, app, slot, stage, environment, state, deployment_id, sha) VALUES ('owner', ?, 'web', 'dev', 'dev', 'web-dev', ?, ?, ?)
       ON CONFLICT (tenant_id, project_id, app, slot) DO UPDATE SET state = excluded.state, deployment_id = excluded.deployment_id, sha = excluded.sha`,
    ).bind(PROJECT, state === "success" ? "active" : "failed", id, sha).run();
    return followDev(h.env, "owner", PROJECT);
  };
  const repairs = () => h.db.rows<{ id: string; status: string; priority: string; role: string | null; description: string; sprint_id: string | null }>(
    `SELECT id, status, priority, role, description, sprint_id FROM tasks WHERE project_id = '${PROJECT}' AND title = '${REPAIR}' ORDER BY created_at`,
  );
  const situation = async () => ((await h.request(`/api/situation?projectId=${PROJECT}`)).body as {
    projects: { incident: { app: string; text: string; taskKey: string | null; logUrl: string | null } | null; next: { kind: string; label: string }[]; waits: { title: string; code: string; text: string }[] }[];
  }).projects[0]!;
  return { ...h, dev, repairs, situation };
}

describe("a dev deployment that failed", () => {
  it("makes exactly one ticket with the run as evidence, however often the state is looked at", async () => {
    const h = await scenario();
    expect(await h.dev(501, "failure")).toMatchObject({ opened: ["web"], closed: [] });
    // The webhook again, then the cron: the same state changes nothing.
    expect(await followDev(h.env, "owner", PROJECT)).toMatchObject({ opened: [], closed: [] });
    expect(await followDev(h.env, "owner", PROJECT)).toMatchObject({ opened: [], closed: [] });

    const tickets = await h.repairs();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({ status: "ready", priority: "urgent", role: "devops", sprint_id: null });
    expect(tickets[0]!.description).toContain(RUN);
    expect(tickets[0]!.description).toContain("Deployment 501");
    expect(tickets[0]!.description).toContain("devUgur/mein-neues-projekt/commit/");
    // The ticket's way to "ready" names the deployment as its evidence.
    expect(await h.db.rows(`SELECT evidence, source FROM task_transitions WHERE task_id = '${tickets[0]!.id}'`)).toEqual([{ evidence: "deployment:501", source: "workflow" }]);

    const [incident] = await openIncidents(h.env, "owner", PROJECT);
    expect(incident).toMatchObject({ app: "web", slot: "dev", deploymentId: 501, logUrl: RUN, taskId: tickets[0]!.id });
    expect(incident!.taskKey).toMatch(/^[A-Z]+-\d+$/);
    expect((await h.db.rows<{ data: string }>("SELECT data FROM events WHERE type = 'deployment_incident'")).map((row) => JSON.parse(row.data).state)).toEqual(["opened"]);

    // The situation says it, with the run and the repair, and offers the repair as the next ticket.
    const view = await h.situation();
    expect(view.incident).toMatchObject({ app: "web", logUrl: RUN, taskKey: incident!.taskKey });
    expect(view.next.some((step) => step.kind === "start_task" && step.label.includes(REPAIR))).toBe(true);
  });

  it("holds the next merge until dev runs again, and then merges without a click", async () => {
    const h = await scenario();
    await h.planned([ticket("login", "Login"), ticket("profil", "Profil")]);
    await h.mode("autonomous");
    expect(await h.statusOf("Login")).toBe("in_progress");

    await h.dev(501, "failure");
    await h.deliver("Login", "agent/login");
    // QA passed, the mode would merge, and nothing was merged.
    expect(h.merges).toEqual([]);
    const held = await h.run("Login");
    expect(held).toMatchObject({ status: "awaiting_acceptance" });
    expect(heldByDev(held!.note)).toBe(true);
    expect(held!.note).toContain("Deployment 501");

    // It waits for dev, not for Ugur: no step of his, and its reason says so.
    const view = await h.situation();
    expect(view.next.some((step) => step.kind === "accept" && step.label.includes("Login"))).toBe(false);
    expect(view.waits.find((entry) => entry.title === "Login")).toMatchObject({ code: "dev_broken" });
    // Ugur's own click does not pile the change onto a broken dev either.
    const click = await h.request(`/api/tasks/${await h.idOf("Login")}/delivery/complete`, { method: "POST", headers: OWNER });
    expect(click.body).toMatchObject({ merged: false });
    expect(h.merges).toEqual([]);

    // The repair itself is never held: without its merge dev would not run again.
    const [repair] = await h.repairs();
    expect(await mergeHold(h.env, "owner", PROJECT, repair!.id)).toBeNull();
    expect(await mergeHold(h.env, "owner", PROJECT, await h.idOf("Login"))).toContain("Dev läuft nicht");

    // Dev runs again: the incident closes, and the held ticket is merged by the platform.
    expect(await h.dev(502, "success")).toMatchObject({ opened: [], closed: ["web"], merged: 1 });
    expect(h.merges).toEqual([11]);
    expect(await h.statusOf("Login")).toBe("done");
    expect(await openIncidents(h.env, "owner", PROJECT)).toEqual([]);
    expect((await h.situation()).incident).toBeNull();

    // A later failure is a new incident with its own ticket.
    expect(await h.dev(503, "failure")).toMatchObject({ opened: ["web"] });
    expect(await h.repairs()).toHaveLength(2);
    expect(await h.db.rows("SELECT deployment_id, closed_at IS NULL AS open FROM deployment_incidents ORDER BY deployment_id")).toEqual([{ deployment_id: 501, open: 0 }, { deployment_id: 503, open: 1 }]);
  });

  it("leaves a project alone whose dev never failed, and one whose failed deployment is not on dev", async () => {
    const h = await scenario();
    expect(await h.dev(500, "success")).toEqual({ opened: [], closed: [], merged: 0 });
    await h.db.prepare("INSERT INTO environments (tenant_id, project_id, app, slot, stage, environment, state, deployment_id, sha) VALUES ('owner', ?, 'web', 'pr-4', 'preview', 'web-preview', 'failed', 90, ?)").bind(PROJECT, "b".repeat(40)).run();
    expect(await followDev(h.env, "owner", PROJECT)).toEqual({ opened: [], closed: [], merged: 0 });
    expect(await h.repairs()).toEqual([]);
  });
});

describe("the reason of a ticket held for dev", () => {
  it("is dev, in the ticket's own words, and not Ugur", () => {
    const flow = { status: "awaiting_acceptance", note: `${WAITS_FOR_DEV}: Dev läuft nicht: Das Deployment 501 der App „web“ ist gescheitert.`, parked: null };
    expect(ticketWait({ id: "t", title: "Login", projectId: "p", status: "qa", flow, heldBy: null }, { project: null, hold: null })).toMatchObject({ code: "dev_broken", label: "Dev läuft nicht" });
    expect(ticketWait({ id: "t", title: "Login", projectId: "p", status: "qa", flow: { ...flow, note: "Wartet auf deinen Merge: Stufe high" }, heldBy: null }, { project: null, hold: null })).toMatchObject({ code: "owner" });
  });
});
