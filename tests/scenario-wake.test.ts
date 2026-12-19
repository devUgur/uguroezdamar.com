import { afterEach, describe, expect, it, vi } from "vitest";
// The scenario first: it loads the engine before the work modules, as the API's entry does.
import { PROJECT, projectScenario as setup, ticket } from "./_helpers/project-scenario.ts";
import { runAutopilot } from "../apps/api/src/work/autopilot.ts";
import { NEXT_INITIATIVE_TITLE } from "../apps/api/src/work/autopilot-plan.ts";
import type { ProjectSituation } from "../apps/api/src/work/situation.ts";
import type { WaitReason } from "../apps/api/src/work/reason.ts";
import { refOf } from "../apps/api/src/work/plan-patch.ts";
import { holdWakes } from "../apps/api/src/work/wake.ts";

/**
 * Structure plan, S2 (06.12.2026): the wake-up call and the reason (platform masterplan, R2 and R3), and U10.
 *
 * R2: the autopilot acted only with the clock, every five minutes; a chain of goal, plan, sprint and ticket lost that
 * time at every link. Now the event itself calls it: a finished flow, a picked mode. No test here runs a tick where the
 * call is meant to do the work.
 * R3: whatever stands still says why, in the situation and at the seats.
 * U10: a ticket the autopilot laid aside went to the backlog and stayed there until its sprint's review. Now the
 * planner gets it at once.
 */
afterEach(() => vi.unstubAllGlobals());

type Harness = Awaited<ReturnType<typeof setup>>;
const situation = async (h: Harness) => ((await h.request(`/api/situation?project=${PROJECT}`)).body as { projects: ProjectSituation[] }).projects[0]!;
/** What the engine does when a flow hands a ticket to Ugur (waitForOwner with a block), dated back by `hours`. */
const handToUgur = (h: Harness, id: string, note: string, hours: number) =>
  h.db.exec(`UPDATE workflow_runs SET status = 'waiting_owner', note = '${note}', updated_at = unixepoch() - ${hours * 3_600} WHERE task_id = '${id}' AND status IN ('running', 'waiting_owner');
    UPDATE workflow_steps SET status = 'done', finished_at = unixepoch() WHERE status = 'running' AND run_id IN (SELECT id FROM workflow_runs WHERE task_id = '${id}');
    UPDATE tasks SET status = 'blocked' WHERE id = '${id}'`);

describe("the wake-up call", () => {
  it("takes a project from the picked mode to its first running ticket, with no tick of the clock in between", async () => {
    const h = await setup();
    // Nothing is planned. Picking the mode is the first event: the autopilot plans the next milestone itself.
    await h.mode("guided");
    expect(await h.ledger()).toEqual(["next_initiative"]);
    const initiative = await h.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND title = ?").bind(PROJECT, NEXT_INITIATIVE_TITLE).first<{ id: string }>();

    // The team plans; the finished plan is the next event, and its approval starts the sprint.
    await h.plan(initiative!.id, [ticket("login", "Login")]);
    expect(await h.ledger()).toEqual(["next_initiative", "approve_plan"]);
    expect(await h.statusOf("Login")).toBe("in_progress");
    // The ledger is the same as the clock's, and so is what the Office reads.
    expect((await h.view()).lastNote).toBe("Nichts zu tun: Es läuft, was laufen kann.");
  });

  it("starts a ticket Ugur writes by hand at once, not with the next tick (structure plan 2.6)", async () => {
    const h = await setup();
    // The mode was picked earlier and the autopilot found nothing to do; nothing runs, nothing is planned.
    holdWakes(true);
    await h.mode("guided");
    holdWakes(false);
    expect(await h.ledger()).toEqual([]);

    const created = (await h.request("/api/tasks", { method: "POST", body: { title: "Impressum", projectId: PROJECT } })).body as { id: string };
    await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
    // Writing it wakes the autopilot (which plans, as the clock would), marking it ready wakes it again: it starts.
    expect((await h.ledger()).at(-1)).toBe("start_task");
    expect(await h.statusOf("Impressum")).toBe("in_progress");
  });

  it("calls nobody where the mode is off, and nobody but the owner picks it", async () => {
    const h = await setup();
    const initiativeId = await h.planned([ticket("login", "Login")]);
    expect(await h.ledger()).toEqual([]);
    expect((await h.mode("guided", {})).status).toBe(403);
    expect(await h.ledger()).toEqual([]);
    expect(await h.db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(initiativeId).first()).toEqual({ status: "awaiting_acceptance" });
  });
});

describe("the reason", () => {
  it("is told per project, per ticket and per free seat, from the first wish to the tickets that wait for the merge", async () => {
    const h = await setup();
    // One ticket at a time in this project, so that a ready ticket has a limit to wait for.
    await h.db.exec(`INSERT INTO work_limits (tenant_id, scope, scope_id, max_parallel) VALUES ('owner', 'project', '${PROJECT}', 1)`);

    // Off and nothing planned: the next step is Ugur's click.
    expect((await situation(h)).waiting).toMatchObject({ code: "autopilot_off", label: "Betriebsart „Aus“", projectId: PROJECT });
    await h.db.exec(`UPDATE projects SET goal_at = NULL WHERE id = '${PROJECT}'`);
    expect((await situation(h)).waiting).toMatchObject({ code: "autopilot_off", text: expect.stringContaining("hat noch kein Ziel") });
    await h.db.exec(`UPDATE projects SET goal_at = unixepoch() WHERE id = '${PROJECT}'`);

    await h.planned([ticket("login", "Login"), ticket("reset", "Passwort zurücksetzen", ["login"]), ticket("profil", "Profil bearbeiten")]);
    expect((await situation(h)).waiting).toMatchObject({ code: "owner", text: expect.stringContaining("Plan freigeben"), on: "initiative" });

    // The sprint runs: the project has no reason, and each ticket that does not run has its own.
    await h.mode("guided");
    const running = await situation(h);
    expect(running.waiting).toBeNull();
    expect(running.waits.map((entry) => [entry.title, entry.code])).toEqual([["Passwort zurücksetzen", "dependency"], ["Profil bearbeiten", "quota"]]);
    expect(running.waits[0]?.text).toBe("Baut auf „Login“ auf (in Arbeit) und startet, sobald das gemergt ist.");
    expect(running.waits[1]?.text).toMatch(/In diesem Projekt läuft schon ein Ticket \(Obergrenze 1\)/);
    const busy = (await h.request("/api/seats")).body as { seats: { id: string; idle: WaitReason | null }[] };
    expect(busy.seats.find((seat) => seat.id === "cloud")?.idle).toBeNull();

    // Both tickets without a dependency are delivered; in "Begleitet" they wait for Ugur's merge.
    await h.deliver("Login", "agent/login");
    await h.deliver("Profil bearbeiten", "agent/profil");
    const waiting = await situation(h);
    expect(waiting.waiting).toMatchObject({ code: "owner", label: "Wartet auf dich", text: expect.stringContaining("Wartet auf deinen Merge") });
    expect(waiting.waits.map((entry) => [entry.title, entry.code]).sort()).toEqual([["Login", "owner"], ["Passwort zurücksetzen", "dependency"], ["Profil bearbeiten", "owner"]]);
    expect(waiting.waits.find((entry) => entry.title === "Login")?.text).toMatch(/^Wartet auf deinen Merge: QA bestanden\./);

    // The free seat and whoever else is free say the same, with the project's name.
    const seats = (await h.request("/api/seats")).body as { seats: { id: string; idle: WaitReason | null }[]; idle: WaitReason; projects: { id: string; waiting: WaitReason | null }[] };
    expect(seats.seats.find((seat) => seat.id === "cloud")?.idle).toMatchObject({ code: "owner", projectId: PROJECT, text: expect.stringMatching(/^„Mein neues Projekt“: .*Wartet auf deinen Merge/) });
    expect(seats.idle).toMatchObject({ code: "owner", projectId: PROJECT });
    expect(seats.projects.find((entry) => entry.id === PROJECT)?.waiting?.code).toBe("owner");
  });
});

describe("a flow that waits for Ugur's approval", () => {
  it("is not work in progress: the project says it waits for him (07.12.2026)", async () => {
    const h = await setup();
    await h.planned([ticket("login", "Login")]);
    await h.mode("guided");
    expect((await situation(h)).waiting).toBeNull();
    // Mode off, and the developer's commit waits for approval: before, the project counted as at work and said nothing.
    await h.mode("off");
    await h.db.prepare("UPDATE workflow_steps SET status = 'waiting_approval' WHERE status = 'running' AND run_id IN (SELECT r.id FROM workflow_runs r JOIN tasks t ON t.id = r.task_id WHERE t.title = 'Login')").run();
    expect((await situation(h)).waiting).toMatchObject({ code: "owner", projectId: PROJECT, text: expect.stringContaining("Freigabe") });
  });
});

describe("a ticket the autopilot laid aside", () => {
  it("goes to the planner at once: the review starts with the reason, and its patch is applied without a tick", async () => {
    const h = await setup();
    const initiativeId = await h.planned([ticket("login", "Login"), ticket("profil", "Profil bearbeiten")]);
    await h.mode("guided");
    const login = await h.idOf("Login");

    // Login ends with Ugur and stays beyond his grace period: one last round first (R1), then back to the backlog.
    await handToUgur(h, login, "QA braucht deine Einschätzung: Messwerte vom Gerät fehlen.", 3);
    expect((await runAutopilot(h.env))[0]).toMatchObject({ move: "last_round" });
    await handToUgur(h, login, "QA braucht deine Einschätzung: Messwerte vom Gerät fehlen weiter.", 3);
    const aside = await runAutopilot(h.env);
    expect(aside[0]).toMatchObject({ move: "lay_aside", outcome: "done", detail: expect.stringContaining("der Planer plant neu") });
    expect(await h.statusOf("Login")).toBe("backlog");

    // Before U10 nothing happened now until the sprint ended. The planner is asked at once, with the reason.
    expect(await h.stepOf(initiativeId)).toMatchObject({ kind: "review" });
    const brief = h.chats.at(-1) ?? "";
    expect(brief).toContain("Zurückgelegt:");
    expect(brief).toContain(`[${refOf(login)}] Login`);
    expect(brief).toContain("Messwerte vom Gerät fehlen weiter");
    // The sprint itself goes on meanwhile.
    expect(await h.statusOf("Profil bearbeiten")).toBe("in_progress");

    // The planner cuts the ticket anew; the finished review wakes the autopilot, which applies the patch.
    const patch = { ops: [{ op: "drop", ticket: refOf(login), reason: "Braucht eine Messung am Gerät, die nur Ugur machen kann." }] };
    await h.finish(initiativeId, `Login braucht Ugur am Gerät.\nÜbergabe:\n- Login gestrichen\n\n\`\`\`patch\n${JSON.stringify(patch)}\n\`\`\``);
    expect(await h.ledger()).toEqual(["approve_plan", "last_round", "lay_aside", "approve_review"]);
    expect(await h.db.prepare("SELECT status FROM workflow_runs WHERE task_id = ? AND kind = 'review'").bind(initiativeId).first()).toEqual({ status: "done" });
  });

  it("is still told to the review after the sprint when the planner could not be asked at once", async () => {
    const h = await setup();
    const initiativeId = await h.planned([ticket("login", "Login"), ticket("profil", "Profil bearbeiten")]);
    await h.mode("guided");
    // An open flow of the initiative (here: a review Ugur has not answered) keeps a second one from starting.
    const login = await h.idOf("Login");
    await h.db.prepare("INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('held', 'owner', ?, ?, 'review', 'waiting_owner', 'review', 'test')").bind(initiativeId, PROJECT).run();
    await handToUgur(h, login, "QA braucht deine Einschätzung.", 3);
    await runAutopilot(h.env);
    await handToUgur(h, login, "QA braucht deine Einschätzung weiter.", 3);
    expect((await runAutopilot(h.env))[0]).toMatchObject({ move: "lay_aside", detail: expect.not.stringContaining("der Planer plant neu") });
    expect(await h.statusOf("Login")).toBe("backlog");
    // The note stays on the ticket: the review that is open, or the one after the sprint, reads it (review-brief.ts).
    expect(await h.db.prepare("SELECT status, sprint_id, output FROM tasks WHERE id = ?").bind(login).first()).toMatchObject({ status: "backlog", sprint_id: null, output: expect.stringContaining("zurück ins Backlog gelegt") });
  });
});
