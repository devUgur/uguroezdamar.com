import { afterEach, describe, expect, it, vi } from "vitest";
// The scenario first: it loads the engine before the work modules, as the API's entry does.
import { OWNER, PROJECT, projectScenario as setup, ticket } from "./_helpers/project-scenario.ts";
import { runAutopilot } from "../apps/api/src/work/autopilot.ts";
import { NEXT_INITIATIVE_TITLE } from "../apps/api/src/work/autopilot-plan.ts";
import { modeOf } from "../apps/api/src/policy/mode.ts";
import { startGuided } from "../apps/api/src/work/start-guided.ts";

/**
 * Structure plan, S1 (06.12.2026): one choice per project. In "Selbstständig" two tickets that depend on each other run
 * to their merge, the sprint closes and the next initiative begins, without a click. In "Begleitet" the team works up
 * to the pull request, and every finished ticket says that it waits for Ugur's merge.
 *
 * Before this, switching the autopilot on lifted a project to "high" only: every ticket waited for a click, a ticket
 * that built on it never started, and the sprint never closed (finding U8).
 *
 * Since S2 no tick of the clock is in between: picking the mode and every finished flow wake the autopilot (work/wake.ts).
 */
afterEach(() => vi.unstubAllGlobals());

describe("the mode of a project", () => {
  it("is what the autopilot's switch and the level say together", () => {
    expect(modeOf(false, "max")).toBe("off");
    expect(modeOf(true, "manual")).toBe("guided");
    expect(modeOf(true, "high")).toBe("guided");
    expect(modeOf(true, "max")).toBe("autonomous");
  });

  it("is set by the owner in one step: switch and level together, and off leaves the level alone", async () => {
    const h = await setup();
    expect(await h.view()).toMatchObject({ mode: "off", autonomy: "manual", ownerMerges: false });
    expect((await h.mode("autonomous", {})).status).toBe(403);
    expect((await h.mode("vollgas")).status).toBe(400);
    expect((await h.request("/api/projects/gibtsnicht/mode", { method: "PUT", body: { mode: "guided" }, headers: OWNER })).status).toBe(404);

    expect((await h.mode("guided")).body).toMatchObject({ mode: "guided", label: "Begleitet", autonomy: "high", autopilot: { enabled: true } });
    expect((await h.mode("autonomous")).body).toMatchObject({ mode: "autonomous", label: "Selbstständig", autonomy: "max", merged: 0, waiting: 0 });
    // Back to guided lowers the level again: from here Ugur merges himself.
    expect((await h.mode("guided")).body).toMatchObject({ mode: "guided", autonomy: "high" });
    expect((await h.mode("off")).body).toMatchObject({ mode: "off", autonomy: "high", autopilot: { enabled: false } });
    expect(await h.view()).toMatchObject({ mode: "off", autonomy: "high", enabled: false });
    // The platform's own repository changes only through Ugur, in every mode.
    expect(await h.view("uguroezdamar")).toMatchObject({ ownerMerges: true });
  });
});

describe("a project registered anew (ADR 0083)", () => {
  it("starts in „Begleitet“, and a project that already has a mode keeps it", async () => {
    const h = await setup();
    expect(await h.view()).toMatchObject({ mode: "off", autonomy: "manual" });
    await startGuided(h.env, "owner", PROJECT);
    expect(await h.view()).toMatchObject({ mode: "guided", autonomy: "high", enabled: true });
    // The owner switched it off: registering the repository again changes nothing.
    await h.mode("off");
    await startGuided(h.env, "owner", PROJECT);
    expect(await h.view()).toMatchObject({ mode: "off", autonomy: "high", enabled: false });
  });
});

describe("a project in „Selbstständig“", () => {
  it("takes two tickets that depend on each other to their merge, closes the sprint and starts the next initiative, without a click", async () => {
    const h = await setup();
    const initiativeId = await h.planned([ticket("login", "Login"), ticket("reset", "Passwort zurücksetzen", ["login"])]);

    // Picking the mode is the wake-up call: the autopilot approves the plan at once, and the sprint starts with the
    // ticket nothing depends on.
    await h.mode("autonomous");
    expect(await h.ledger()).toEqual(["approve_plan"]);
    expect(await h.statusOf("Login")).toBe("in_progress");
    expect(await h.statusOf("Passwort zurücksetzen")).toBe("ready");

    // QA passes: the platform merges, and the ticket that builds on it starts from the merged code.
    await h.deliver("Login", "agent/login");
    expect(h.merges).toEqual([11]);
    expect(await h.db.prepare("SELECT status, completed_by FROM tasks WHERE title = 'Login'").first()).toEqual({ status: "done", completed_by: "qa" });
    expect(await h.statusOf("Passwort zurücksetzen")).toBe("in_progress");

    await h.deliver("Passwort zurücksetzen", "agent/reset");
    expect(h.merges).toEqual([11, 12]);
    expect(await h.db.prepare("SELECT status FROM sprints WHERE project_id = ?").bind(PROJECT).first()).toEqual({ status: "done" });

    // The sprint of an approved plan ends in a review; with nothing to change the plan is through.
    expect(await h.stepOf(initiativeId)).toMatchObject({ kind: "review" });
    await h.finish(initiativeId, "Sprint 1 hat geliefert, was er sollte.\nÜbergabe:\n- fertig\n\n```patch\n{\"ops\":[]}\n```");

    // Nothing runs and nothing is planned: the autopilot plans the next milestone of PRODUCT.md, woken by the review's end.
    expect(await h.ledger()).toEqual(["approve_plan", "next_initiative"]);
    const next = await h.db.prepare("SELECT t.id, t.created_by, r.kind, r.status FROM tasks t JOIN workflow_runs r ON r.task_id = t.id WHERE t.project_id = ? AND t.title = ?").bind(PROJECT, NEXT_INITIATIVE_TITLE).first();
    expect(next).toMatchObject({ created_by: "autopilot", kind: "planning", status: "running" });
    // Nobody but the platform accepted anything.
    expect(await h.db.rows("SELECT DISTINCT completed_by FROM tasks WHERE project_id = '" + PROJECT + "' AND kind = 'story'")).toEqual([{ completed_by: "qa" }]);
  });
});

describe("a project in „Begleitet“", () => {
  it("works up to the pull request and says at every finished ticket that it waits for Ugur's merge", async () => {
    const h = await setup();
    await h.planned([ticket("login", "Login"), ticket("reset", "Passwort zurücksetzen", ["login"]), ticket("profil", "Profil bearbeiten")]);
    await h.mode("guided");
    expect(await h.ledger()).toEqual(["approve_plan"]);

    await h.deliver("Login", "agent/login");
    // Not merged: the ticket waits, and the one without a dependency goes on meanwhile.
    expect(h.merges).toEqual([]);
    expect(await h.statusOf("Profil bearbeiten")).toBe("in_progress");
    await h.deliver("Profil bearbeiten", "agent/profil");

    for (const title of ["Login", "Profil bearbeiten"]) {
      const waiting = await h.run(title);
      expect(waiting?.status, title).toBe("awaiting_acceptance");
      expect(waiting?.note, title).toMatch(/^Wartet auf deinen Merge: QA bestanden\./);
      expect(waiting?.note, title).toContain("Betriebsart „Selbstständig“");
    }
    // What builds on the unmerged ticket has not begun.
    expect(await h.statusOf("Passwort zurücksetzen")).toBe("ready");

    // The situation and the autopilot say the same, in the same words.
    const situation = (await h.request(`/api/situation?project=${PROJECT}`)).body as { projects: { next: { kind: string; on?: string; label: string; detail?: string }[] }[] };
    const accepts = situation.projects[0]!.next.filter((step) => step.kind === "accept" && step.on === "ticket");
    expect(accepts.map((step) => step.label).sort()).toEqual(["Ticket abnehmen: „Login“", "Ticket abnehmen: „Profil bearbeiten“"]);
    for (const step of accepts) expect(step.detail).toMatch(/^Wartet auf deinen Merge: /);
    expect((await runAutopilot(h.env))[0]).toMatchObject({ outcome: "waiting", detail: expect.stringMatching(/^Ticket abnehmen: „[^“]+“\. Wartet auf deinen Merge: /) });
    expect((await h.view()).lastNote).toContain("Wartet auf deinen Merge");

    // Ugur switches to „Selbstständig“: what waited is merged now, and the dependent ticket starts.
    expect((await h.mode("autonomous")).body).toMatchObject({ mode: "autonomous", merged: 2, waiting: 0 });
    expect([...h.merges].sort()).toEqual([11, 13]);
    expect(await h.statusOf("Passwort zurücksetzen")).toBe("in_progress");
  });

  it("keeps a ticket waiting that may never be merged by the platform, with the reason", async () => {
    const h = await setup();
    // The platform's own repository: Ugur merges, whatever the mode.
    await h.db.prepare("UPDATE projects SET repo = 'devUgur/uguroezdamar.com' WHERE id = ?").bind(PROJECT).run();
    await h.planned([ticket("login", "Login")]);
    await h.mode("autonomous");
    await h.deliver("Login", "agent/login");
    expect(h.merges).toEqual([]);
    expect((await h.run("Login"))?.note).toBe("Wartet auf deinen Merge: Repository der Plattform: Merge nur durch Ugur");
    expect(await h.view()).toMatchObject({ mode: "autonomous", ownerMerges: true });
  });
});
