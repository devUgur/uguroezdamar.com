import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { fileMachinePlan } from "../apps/api/src/nodes/plan.ts";
import { runAutopilot } from "../apps/api/src/work/autopilot.ts";
import { NEXT_INITIATIVE_TITLE } from "../apps/api/src/work/autopilot-plan.ts";
import { modeOf } from "../apps/api/src/policy/mode.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";

/**
 * Structure plan, S1 (06.12.2026): one choice per project. In "Selbstständig" two tickets that depend on each other run
 * to their merge, the sprint closes and the next initiative begins, without a click. In "Begleitet" the team works up
 * to the pull request, and every finished ticket says that it waits for Ugur's merge.
 *
 * Before this, switching the autopilot on lifted a project to "high" only: every ticket waited for a click, a ticket
 * that built on it never started, and the sprint never closed (finding U8).
 */
afterEach(() => vi.unstubAllGlobals());

const OWNER = { "x-portal-scopes": "organization:write,github:write" };
const PROJECT = "mnp";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** The pull request and the verified head of each ticket's branch. */
const PULLS: Record<string, { number: number; sha: string }> = {
  "agent/login": { number: 11, sha: "1".repeat(40) },
  "agent/reset": { number: 12, sha: "2".repeat(40) },
  "agent/profil": { number: 13, sha: "3".repeat(40) },
};

const ticket = (key: string, title: string, dependsOn: string[] = []) => ({
  key, title, kind: "story", description: `${title}, mit Tests.`, acceptanceCriteria: [`${title} klappt`], points: 2, dependsOn, areas: [`src/${key}`],
});

async function setup() {
  const agents = { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, INDEXER: { get: () => ({ start: async () => undefined }) }, AGENT_GITHUB_TOKEN: "test-token" });
  const merges: number[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const open = url.match(/\/pulls\?state=open&head=([^&]+)/);
    if (open) {
      const branch = decodeURIComponent(open[1] ?? "").split(":")[1] ?? "";
      const pull = PULLS[branch];
      return json(pull && !merges.includes(pull.number) ? [{ number: pull.number, head: { sha: pull.sha, ref: branch }, base: { ref: "main" } }] : []);
    }
    if (/\/pulls\/\d+\/files/.test(url)) return json([{ filename: "src/auth/login.ts" }]);
    const merge = url.match(/\/pulls\/(\d+)\/merge$/);
    if (merge && init?.method === "PUT") {
      merges.push(Number(merge[1]));
      return json({ sha: `abcdef${merge[1]}`.padEnd(40, "0"), merged: true });
    }
    return json({ message: "Not Found" }, 404);
  }));
  await aroundTheClock(h);
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, goal_at) VALUES (?, 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only', unixepoch())").bind(PROJECT).run();
  const env = h.env as Env;

  const stepOf = (taskId: string) =>
    h.db.prepare(
      `SELECT s.thread_id, s.step, r.kind FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
        WHERE r.task_id = ? AND s.status IN ('running', 'waiting_approval') ORDER BY s.started_at DESC, s.rowid DESC`,
    ).bind(taskId).first<{ thread_id: string; step: string; kind: string }>();
  const finish = async (taskId: string, output: string) => stepFinished(env, { tenantId: "owner", threadId: (await stepOf(taskId))!.thread_id, outcome: "done", output });
  const idOf = async (title: string) => (await h.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND title = ?").bind(PROJECT, title).first<{ id: string }>())!.id;
  const statusOf = async (title: string) => (await h.db.prepare("SELECT status FROM tasks WHERE project_id = ? AND title = ?").bind(PROJECT, title).first<{ status: string }>())?.status;
  const run = async (title: string) =>
    h.db.prepare("SELECT r.status, r.note FROM workflow_runs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND t.title = ? ORDER BY r.created_at DESC LIMIT 1").bind(PROJECT, title).first<{ status: string; note: string | null }>();

  /** Ugur's wish, planned by the team as one sprint; the plan waits for approval. */
  async function planned(tickets: ReturnType<typeof ticket>[]) {
    const created = await h.request("/api/initiatives", { method: "POST", body: { projectId: PROJECT, title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihr Passwort zurücksetzen können." } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    await finish(initiativeId, "Ziel.\nÜbergabe:\n- klar");
    const plan = { epics: [{ key: "auth", title: "Anmeldung", goal: "Kunden können sich anmelden.", tickets }], sprints: [{ name: "Sprint 1", goal: "Kunden melden sich an.", tickets: tickets.map((entry) => entry.key) }] };
    const filed = await fileMachinePlan(env, { tenantId: "owner", agentId: "product-owner", projectId: PROJECT, initiativeId }, `Plan.\nÜbergabe:\n- ein Sprint\n\n\`\`\`plan\n${JSON.stringify(plan)}\n\`\`\``);
    await finish(initiativeId, (filed as { text: string }).text);
    return initiativeId;
  }

  /** The team delivers a ticket: a pull request from its branch, a green run of its head, and a QA that passes. */
  async function deliver(title: string, branch: string) {
    const taskId = await idOf(title);
    const implement = (await stepOf(taskId))!;
    await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES (?, 'owner', 'developer', ?, 'repo_open_pull_request', ?, 'approved')")
      .bind(`pr-${branch}`, implement.thread_id, JSON.stringify({ args: { branch } })).run();
    await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'code_verified', ?)")
      .bind(implement.thread_id, JSON.stringify({ way: "node", state: "passed", ref: branch, commit: PULLS[branch]!.sha })).run();
    await finish(taskId, `PR #${PULLS[branch]!.number}\nÜbergabe:\n- PR #${PULLS[branch]!.number}`);
    const qa = (await stepOf(taskId))!;
    await h.db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'pass', summary = 'ok' WHERE thread_id = ?").bind(qa.thread_id).run();
    await stepFinished(env, { tenantId: "owner", threadId: qa.thread_id, outcome: "done", output: "{\"verdict\":\"pass\"}" });
  }

  const mode = (chosen: string, headers: Record<string, string> = OWNER) => h.request(`/api/projects/${PROJECT}/mode`, { method: "PUT", body: { mode: chosen }, headers });
  const view = async (projectId = PROJECT) =>
    ((await h.request("/api/autopilot")).body as { projects: { projectId: string; mode: string; autonomy: string; ownerMerges: boolean; enabled: boolean; lastNote: string | null }[] }).projects.find((entry) => entry.projectId === projectId)!;
  return { ...h, env, merges, planned, deliver, finish, idOf, statusOf, run, stepOf, mode, view };
}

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

describe("a project in „Selbstständig“", () => {
  it("takes two tickets that depend on each other to their merge, closes the sprint and starts the next initiative, without a click", async () => {
    const h = await setup();
    await h.mode("autonomous");
    const initiativeId = await h.planned([ticket("login", "Login"), ticket("reset", "Passwort zurücksetzen", ["login"])]);

    // The autopilot approves the plan; the sprint starts with the ticket nothing depends on.
    expect((await runAutopilot(h.env))[0]).toMatchObject({ move: "approve_plan", outcome: "done" });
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

    // Nothing runs and nothing is planned: the autopilot plans the next milestone of PRODUCT.md.
    expect((await runAutopilot(h.env))[0]).toMatchObject({ move: "next_initiative", outcome: "done" });
    const next = await h.db.prepare("SELECT t.id, t.created_by, r.kind, r.status FROM tasks t JOIN workflow_runs r ON r.task_id = t.id WHERE t.project_id = ? AND t.title = ?").bind(PROJECT, NEXT_INITIATIVE_TITLE).first();
    expect(next).toMatchObject({ created_by: "autopilot", kind: "planning", status: "running" });
    // Nobody but the platform accepted anything.
    expect(await h.db.rows("SELECT DISTINCT completed_by FROM tasks WHERE project_id = '" + PROJECT + "' AND kind = 'story'")).toEqual([{ completed_by: "qa" }]);
  });
});

describe("a project in „Begleitet“", () => {
  it("works up to the pull request and says at every finished ticket that it waits for Ugur's merge", async () => {
    const h = await setup();
    await h.mode("guided");
    await h.planned([ticket("login", "Login"), ticket("reset", "Passwort zurücksetzen", ["login"]), ticket("profil", "Profil bearbeiten")]);
    expect((await runAutopilot(h.env))[0]).toMatchObject({ move: "approve_plan", outcome: "done" });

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
    await h.mode("autonomous");
    await h.planned([ticket("login", "Login")]);
    await runAutopilot(h.env);
    await h.deliver("Login", "agent/login");
    expect(h.merges).toEqual([]);
    expect((await h.run("Login"))?.note).toBe("Wartet auf deinen Merge: Repository der Plattform: Merge nur durch Ugur");
    expect(await h.view()).toMatchObject({ mode: "autonomous", ownerMerges: true });
  });
});
