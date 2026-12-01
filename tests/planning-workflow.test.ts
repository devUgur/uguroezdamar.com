import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { PLAN_REVISE, planConversationTools } from "../apps/api/src/tools/work.ts";
import { planConversation } from "../apps/api/src/work/plan.ts";
import { continueSprint, stepFinished } from "../apps/api/src/workflow/engine.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0041: Ugur describes a wish; the team asks, designs, reviews, builds the backlog and proposes a sprint; after
 * his approval the sprint starts with the first ticket whose dependencies are met. Agent runs are stubbed, the
 * workflow engine, the tools and SQL are real.
 */
function setup() {
  const chats: { agentId: string; text: string }[] = [];
  const agents = {
    get: () => ({
      chat: async (input: { agentId: string; text: string }) => {
        chats.push({ agentId: input.agentId, text: input.text });
        return { accepted: true };
      },
      stop: async () => undefined,
    }),
  };
  return { ...apiHarness({ AGENTS: agents }), chats };
}

type Harness = ReturnType<typeof setup>;
type Db = Harness["db"];
const open = (db: Db) =>
  db.prepare("SELECT step, agent_id, thread_id, attempt FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, rowid DESC")
    .first<{ step: string; agent_id: string; thread_id: string; attempt: number }>();
const done = (env: Env, threadId: string, output: string) => stepFinished(env, { tenantId: "owner", threadId, outcome: "done", output });
const context = (env: Env, agentId: string, taskId: string): ToolContext => ({
  env, tenantId: "owner", agentId, threadId: "t", projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com", taskId, budget: new SubrequestBudget(),
});

/** An initiative whose intake is done: the planner is at work on the step "plan". */
async function planned({ request, env, db }: Pick<Harness, "request" | "env" | "db">, title = "Kundenportal") {
  const created = await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title, brief: `${title}: Kunden sollen sich anmelden und ihre Projekte und Rechnungen sehen können.` } });
  const initiativeId = (created.body as { initiativeId: string }).initiativeId;
  const intake = await db.prepare("SELECT s.thread_id FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id WHERE r.task_id = ? AND s.status = 'running'").bind(initiativeId).first<{ thread_id: string }>();
  await done(env, intake!.thread_id, "Ziel, Umfang, Annahmen.\nÜbergabe:\n- klar");
  return { initiativeId, planner: context(env, "product-owner", initiativeId) };
}

interface Plan {
  epics: { id: string; title: string }[];
  sprints: { id: string; name: string; goal: string; tickets: { id: string; title: string; acceptanceCriteria: string[]; dependsOn: { id: string; title: string }[]; epicId: string | null }[] }[];
  unplanned: { title: string }[];
  changeRequests: { version: number; text: string }[];
}

describe("planning an initiative", () => {
  it("goes from a wish to an approved sprint in two steps, asking Ugur on the way", async () => {
    const { request, env, db, chats } = setup();
    const created = await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihre Projekte und Rechnungen sehen können." } });
    expect(created.status).toBe(202);
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    expect(await db.prepare("SELECT kind, status FROM tasks WHERE id = ?").bind(initiativeId).first()).toEqual({ kind: "initiative", status: "backlog" });
    expect(await open(db)).toMatchObject({ step: "intake", agent_id: "chef" });

    // the chef asks; the workflow waits for Ugur and runs the intake again with his answer
    await toolByName("ask_owner")!.run({ questions: [{ question: "Rechnungen als PDF?", why: "bestimmt den Umfang", proposal: "ja" }] }, context(env, "chef", initiativeId));
    await done(env, (await open(db))!.thread_id, "Ziel: Kundenportal.\nÜbergabe:\n- Frage offen");
    expect(await db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(initiativeId).first()).toEqual({ status: "waiting_owner" });
    const [question] = ((await request("/api/initiatives")).body as { questions: { id: string }[] }[])[0]!.questions;
    expect((await request(`/api/initiatives/${initiativeId}/answers`, { method: "POST", body: { answers: [{ id: question!.id, answer: "Ja, als PDF zum Download" }] } })).body).toMatchObject({ open: 0 });
    expect(await open(db)).toMatchObject({ step: "intake", attempt: 2 });
    expect(chats.at(-1)?.text).toContain("Ja, als PDF zum Download");

    await done(env, (await open(db))!.thread_id, "Ziel, Umfang, Annahmen.\nÜbergabe:\n- klar");
    // The slimmed flow (durchstich-plan.md): one planner writes requirements, architecture, backlog and sprint.
    expect(await open(db)).toMatchObject({ step: "plan", agent_id: "product-owner" });
    expect(chats.at(-1)?.text).toContain("Ziel, Umfang, Annahmen.");
    // the planner is asked for nothing task_create cannot keep: the platform classifies the tickets itself
    expect(chats.at(-1)?.text).not.toMatch(/Task-Patterns|uncertainty/);

    const create = toolByName("task_create")!;
    const planner = context(env, "product-owner", initiativeId);
    const epic = (await create.run({ kind: "epic", title: "Anmeldung", acceptanceCriteria: "Kunden können sich anmelden" }, planner)) as { id: string; parentId: string };
    expect(epic.parentId).toBe(initiativeId);
    const login = (await create.run({ kind: "story", parentId: epic.id, title: "Login-Seite", acceptanceCriteria: "Login mit E-Mail", role: "developer", storyPoints: 3 }, planner)) as { id: string };
    const reset = (await create.run({ kind: "story", parentId: epic.id, title: "Passwort zurücksetzen", acceptanceCriteria: "Mail mit Link", role: "developer", dependsOn: [login.id] }, planner)) as { id: string };
    await expect(create.run({ kind: "epic", parentId: login.id, title: "falsch", acceptanceCriteria: "x" }, planner)).rejects.toThrow(/Epic hängt an einem Vorhaben/);
    await expect(toolByName("sprint_propose")!.run({ name: "S1", goal: "Kunden können sich anmelden", taskIds: [epic.id] }, planner)).rejects.toThrow(/Nicht im Backlog/);
    await toolByName("sprint_propose")!.run({ name: "Sprint 1", goal: "Kunden können sich anmelden", taskIds: [login.id, reset.id] }, planner);
    await done(env, (await open(db))!.thread_id, "Plan: Anforderungen, Architektur, Backlog, Sprint 1.\nÜbergabe:\n- bitte freigeben");
    expect(await open(db)).toBeNull();

    const [initiative] = (await request("/api/initiatives?project=uguroezdamar")).body as { planning: { status: string }; artifacts: { kind: string; version: number }[]; backlog: Record<string, number> }[];
    expect(initiative!.planning.status).toBe("awaiting_acceptance");
    expect(initiative!.artifacts.map((artifact) => `${artifact.kind}:${artifact.version}`)).toEqual(["intake:2", "plan:1"]);
    expect(initiative!.backlog).toEqual({ epic: 1, story: 2 });

    // Ugur approves: the sprint is active, its stories ready, and the team starts the one without open dependencies
    const approved = (await request(`/api/initiatives/${initiativeId}/approve`, { method: "POST" })).body as { sprintId: string; started: string };
    expect(approved.started).toBe(login.id);
    expect(await db.prepare("SELECT status FROM sprints WHERE id = ?").bind(approved.sprintId).first()).toEqual({ status: "active" });
    expect(await db.prepare("SELECT status FROM tasks WHERE id = ?").bind(reset.id).first()).toEqual({ status: "ready" });
    expect(await open(db)).toMatchObject({ step: "implement", agent_id: "developer" });

    // reset builds on login: it waits while login is in the team's hands, and also while login awaits Ugur's
    // acceptance, because its code is not on the target branch before the merge (E13). Once login is done, it follows.
    expect(await continueSprint(env, "owner", approved.sprintId)).toBeNull();
    await db.prepare("UPDATE workflow_runs SET status = 'awaiting_acceptance' WHERE task_id = ?").bind(login.id).run();
    await db.prepare("UPDATE tasks SET status = 'qa' WHERE id = ?").bind(login.id).run();
    expect(await continueSprint(env, "owner", approved.sprintId)).toBeNull();
    await db.prepare("UPDATE workflow_runs SET status = 'done' WHERE task_id = ?").bind(login.id).run();
    await db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").bind(login.id).run();
    expect(await continueSprint(env, "owner", approved.sprintId)).toBe(reset.id);
  });

  it("lets Ugur send the plan back, and the new pass doubles nothing", async () => {
    const harness = setup();
    const { request, env, db, chats } = harness;
    const { initiativeId, planner } = await planned(harness);
    const create = toolByName("task_create")!;
    const propose = toolByName("sprint_propose")!;
    const epic = ((await create.run({ kind: "epic", title: "Anmeldung", acceptanceCriteria: "Kunden können sich anmelden" }, planner)) as { id: string }).id;
    const story = async (title: string, acceptanceCriteria: string, dependsOn: string[] = []) =>
      ((await create.run({ kind: "story", parentId: epic, title, acceptanceCriteria, role: "developer", dependsOn }, planner)) as { id: string }).id;
    const oldLogin = await story("Login-Seite", "Login mit E-Mail\nFehler bei falschem Passwort");
    const oldReset = await story("Passwort zurücksetzen", "Mail mit Link", [oldLogin]);
    await propose.run({ name: "Sprint 1", goal: "Kunden können sich anmelden und ihr Passwort zurücksetzen", taskIds: [oldLogin, oldReset] }, planner);
    await done(env, (await open(db))!.thread_id, "Plan v1: Anmeldung mit Login und Passwort-Reset.\nÜbergabe:\n- bitte freigeben");

    // the plan as Ugur reads it: the sprint with its goal, the tickets with criteria and what they wait for
    const plan = (await request(`/api/initiatives/${initiativeId}/plan`)).body as Plan;
    expect(plan.epics).toEqual([{ id: epic, title: "Anmeldung" }]);
    expect(plan.sprints).toHaveLength(1);
    expect(plan.sprints[0]).toMatchObject({ name: "Sprint 1", goal: "Kunden können sich anmelden und ihr Passwort zurücksetzen" });
    expect(plan.sprints[0]!.tickets.map((ticket) => ticket.title)).toEqual(["Login-Seite", "Passwort zurücksetzen"]);
    expect(plan.sprints[0]!.tickets[0]).toMatchObject({ acceptanceCriteria: ["Login mit E-Mail", "Fehler bei falschem Passwort"], epicId: epic, dependsOn: [] });
    expect(plan.sprints[0]!.tickets[1]!.dependsOn).toEqual([{ id: oldLogin, title: "Login-Seite" }]);
    expect(plan.changeRequests).toEqual([]);
    expect((await request("/api/initiatives/00000000-0000-4000-8000-000000000000/plan")).status).toBe(404);

    // a ticket Ugur wrote into the plan himself is his: no new pass removes it or its epic
    expect((await request("/api/tasks", { method: "POST", body: { projectId: "uguroezdamar", kind: "task", parentId: epic, title: "Impressum verlinken", acceptanceCriteria: "Link im Footer" } })).status).toBe(201);

    expect((await request(`/api/initiatives/${initiativeId}/revise`, { method: "POST", body: { changes: "kurz" } })).status).toBe(400);
    const changes = "Bitte zusätzlich Anmeldung per Magic Link, und das Zurücksetzen in einen eigenen zweiten Sprint.";
    expect((await request(`/api/initiatives/${initiativeId}/revise`, { method: "POST", body: { changes } })).status).toBe(202);
    expect(await open(db)).toMatchObject({ step: "plan", agent_id: "product-owner", attempt: 2 });
    expect(await db.prepare("SELECT status FROM workflow_runs WHERE task_id = ?").bind(initiativeId).first()).toEqual({ status: "running" });
    // while the planner works on it there is nothing to approve and nothing to send back
    expect((await request(`/api/initiatives/${initiativeId}/revise`, { method: "POST", body: { changes } })).status).toBe(409);
    expect((await request(`/api/initiatives/${initiativeId}/approve`, { method: "POST" })).status).toBe(409);

    // the planner gets Ugur's words and its own last plan; its draft is gone, Ugur's ticket and its epic are not
    const prompt = chats.at(-1)!.text;
    expect(prompt).toContain(changes);
    expect(prompt).toContain("Plan v1: Anmeldung mit Login und Passwort-Reset.");
    expect(prompt).toContain("(2 Tickets, 1 Sprints) wurde verworfen");
    expect(await db.rows("SELECT title FROM tasks WHERE kind IN ('epic', 'story', 'task') ORDER BY title")).toEqual([{ title: "Anmeldung" }, { title: "Impressum verlinken" }]);
    expect(Number((await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM sprints"))!.n)).toBe(0);
    expect(Number((await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM task_dependencies"))!.n)).toBe(0);

    // second pass: the planner writes the plan anew under the epic that stayed
    const login = await story("Login-Seite", "Login mit E-Mail");
    const magic = await story("Magic Link", "Anmeldung per Link aus der Mail");
    const reset = await story("Passwort zurücksetzen", "Mail mit Link", [login]);
    const one = (await propose.run({ name: "Sprint 1", goal: "Kunden melden sich mit Passwort oder Magic Link an", taskIds: [login, magic] }, planner)) as { sprintId: string; startsTogether: string[] };
    expect(one.startsTogether).toEqual(["Login-Seite", "Magic Link"]);
    await propose.run({ name: "Sprint 2", goal: "Kunden setzen ihr Passwort selbst zurück", taskIds: [reset] }, planner);
    await done(env, (await open(db))!.thread_id, "Plan v2: Magic Link dazu, Reset in Sprint 2.\nÜbergabe:\n- bitte freigeben");

    const [initiative] = (await request("/api/initiatives?project=uguroezdamar")).body as { planning: { status: string }; artifacts: { kind: string; version: number }[]; backlog: Record<string, number> }[];
    expect(initiative!.planning.status).toBe("awaiting_acceptance");
    expect(initiative!.artifacts.map((artifact) => `${artifact.kind}:${artifact.version}`)).toEqual(["intake:1", "plan:2"]);
    expect(initiative!.backlog).toEqual({ epic: 1, story: 3, task: 1 });
    expect(await db.rows("SELECT title FROM tasks WHERE kind IN ('epic', 'story', 'task') GROUP BY title HAVING COUNT(*) > 1")).toEqual([]);
    const revised = (await request(`/api/initiatives/${initiativeId}/plan`)).body as Plan;
    expect(revised.sprints.map((sprint) => [sprint.name, sprint.tickets.map((ticket) => ticket.title)])).toEqual([["Sprint 1", ["Login-Seite", "Magic Link"]], ["Sprint 2", ["Passwort zurücksetzen"]]]);
    expect(revised.unplanned.map((ticket) => ticket.title)).toEqual(["Impressum verlinken"]);
    expect(revised.changeRequests).toMatchObject([{ version: 1, text: changes }]);

    // the approval starts the sprint proposed first; after it nothing can be sent back any more
    const approved = (await request(`/api/initiatives/${initiativeId}/approve`, { method: "POST" })).body as { sprintId: string; started: string };
    expect(approved.sprintId).toBe(one.sprintId);
    expect(approved.started).toBe(login);
    expect((await request(`/api/initiatives/${initiativeId}/revise`, { method: "POST", body: { changes } })).status).toBe(409);
  });

  it("starts the planning step from an empty draft when it runs again after Ugur's answers", async () => {
    const harness = setup();
    const { request, env, db, chats } = harness;
    const { initiativeId, planner } = await planned(harness);
    const create = toolByName("task_create")!;
    const epic = ((await create.run({ kind: "epic", title: "Anmeldung", acceptanceCriteria: "Kunden können sich anmelden" }, planner)) as { id: string }).id;
    await create.run({ kind: "story", parentId: epic, title: "Login-Seite", acceptanceCriteria: "Login mit E-Mail" }, planner);
    await toolByName("ask_owner")!.run({ questions: [{ question: "Auch Anmeldung über Google?" }] }, planner);
    await done(env, (await open(db))!.thread_id, "Plan, soweit ohne Antwort möglich.\nÜbergabe:\n- Frage offen");
    const [question] = ((await request("/api/initiatives")).body as { questions: { id: string }[] }[])[0]!.questions;
    await request(`/api/initiatives/${initiativeId}/answers`, { method: "POST", body: { answers: [{ id: question!.id, answer: "Nein, nur E-Mail" }] } });

    expect(await open(db)).toMatchObject({ step: "plan", attempt: 2 });
    expect(chats.at(-1)!.text).toContain("(1 Tickets, 0 Sprints) wurde verworfen");
    expect(await db.rows("SELECT title FROM tasks WHERE kind IN ('epic', 'story', 'task')")).toEqual([]);
  });

  it("proposes only sprints that make sense", async () => {
    const harness = setup();
    const { db } = harness;
    const { planner } = await planned(harness);
    const blog = await planned(harness, "Blog");
    const create = toolByName("task_create")!;
    const propose = (input: Record<string, unknown>) => toolByName("sprint_propose")!.run(input, planner);
    const story = async (title: string, parentId: string, dependsOn: string[] = [], as = planner) =>
      ((await create.run({ kind: "story", parentId, title, acceptanceCriteria: `${title} funktioniert`, role: "developer", dependsOn }, as)) as { id: string }).id;
    const epic = ((await create.run({ kind: "epic", title: "Anmeldung", acceptanceCriteria: "Kunden können sich anmelden" }, planner)) as { id: string }).id;
    const articles = ((await create.run({ kind: "epic", title: "Artikel", acceptanceCriteria: "Artikel erscheinen" }, blog.planner)) as { id: string }).id;
    const schema = await story("Schema", epic);
    const login = await story("Login", epic, [schema]);
    const profile = await story("Profil", epic, [login]);
    const feed = await story("RSS-Feed", articles, [], blog.planner);

    // a goal is one sentence that says what can be checked
    for (const goal of ["", "Login", "Erste Zeile\nzweite Zeile mit mehr Text", "x".repeat(201)]) {
      await expect(propose({ name: "S", goal, taskIds: [schema] })).rejects.toThrow(/Sprintziel|"goal" fehlt/);
    }
    // only tickets of the planner's own initiative
    await expect(propose({ name: "S", goal: "Schema und Feed sind da", taskIds: [schema, feed] })).rejects.toThrow(/Gehört nicht zu diesem Vorhaben: „RSS-Feed“/);
    // nothing a ticket waits for may come later: Login needs Schema, which lies in no sprint yet
    await expect(propose({ name: "S", goal: "Kunden melden sich an", taskIds: [login] })).rejects.toThrow(/späteren Sprint: „Login“ braucht „Schema“/);
    expect(Number((await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM sprints"))!.n)).toBe(0);

    // a dependency in the same sprint or in an earlier one is fine
    const first = (await propose({ name: "Sprint 1", goal: "Kunden melden sich an", taskIds: [schema, login] })) as { sprintId: string; startsTogether: string[] };
    expect(first.startsTogether).toEqual(["Schema"]);
    const second = (await propose({ name: "Sprint 2", goal: "Kunden sehen und ändern ihr Profil", taskIds: [profile] })) as { sprintId: string };
    // a ticket lies in one sprint
    await expect(propose({ name: "Sprint 3", goal: "Noch einmal das Profil ausliefern", taskIds: [profile] })).rejects.toThrow(/Liegt schon in einem Sprint: „Profil“/);
    // proposed within the same second, the sprints still have their order
    expect((await db.rows<{ id: string }>("SELECT id FROM sprints ORDER BY created_at, id")).map((row) => row.id)).toEqual([first.sprintId, second.sprintId]);
  });

  it("opens one conversation with the planner per initiative, where a change request goes back into the planning", async () => {
    const harness = setup();
    const { request, env, db } = harness;
    const { initiativeId, planner } = await planned(harness);
    const create = toolByName("task_create")!;
    const epic = ((await create.run({ kind: "epic", title: "Anmeldung", acceptanceCriteria: "Kunden können sich anmelden" }, planner)) as { id: string }).id;
    const login = ((await create.run({ kind: "story", parentId: epic, title: "Login-Seite", acceptanceCriteria: "Login mit E-Mail", storyPoints: 3 }, planner)) as { id: string }).id;
    await toolByName("sprint_propose")!.run({ name: "Sprint 1", goal: "Kunden können sich anmelden", taskIds: [login] }, planner);
    const step = (await open(db))!.thread_id;

    // the conversation is a thread of the planner on the initiative that is no step; the next visit finds it again
    const opened = await request(`/api/initiatives/${initiativeId}/conversation`, { method: "POST" });
    expect(opened.status).toBe(201);
    const { threadId } = opened.body as { threadId: string };
    expect(threadId).not.toBe(step);
    expect(await db.prepare("SELECT agent_id, project_id, task_id FROM threads WHERE id = ?").bind(threadId).first()).toEqual({ agent_id: "product-owner", project_id: "uguroezdamar", task_id: initiativeId });
    expect((await request(`/api/initiatives/${initiativeId}/conversation`, { method: "POST" })).body).toEqual({ threadId, created: false });
    expect((await request("/api/initiatives/00000000-0000-4000-8000-000000000000/conversation", { method: "POST" })).status).toBe(404);

    // there the planner knows the plan and where it stands; a step of the planning gets its own prompt instead
    const talk = await planConversation(env, "owner", initiativeId, threadId, PLAN_REVISE);
    expect(talk).toContain("Der Planer arbeitet gerade am Plan");
    expect(talk).toContain("1. Sprint 1 (planned). Ziel: Kunden können sich anmelden");
    expect(talk).toContain("- Login-Seite (3 Punkte)");
    expect(talk).toContain("· Login mit E-Mail");
    expect(await planConversation(env, "owner", initiativeId, step, PLAN_REVISE)).toBeNull();
    expect(await planConversation(env, "owner", login, threadId, PLAN_REVISE)).toBeNull();
    // it reads and sends the plan back; the draft itself only the planning step writes
    const tools = planConversationTools(AGENTS["product-owner"]!.tools);
    expect(tools).toContain(PLAN_REVISE);
    expect(tools).toContain("tasks_list");
    expect(tools.filter((name) => ["task_create", "task_refine", "sprint_propose", "ask_owner"].includes(name))).toEqual([]);
    expect(AGENTS["product-owner"]!.tools).not.toContain(PLAN_REVISE);

    // while the planner is still at work nothing can be sent back; once the plan waits for Ugur, it can
    const talking = { ...planner, threadId };
    const revise = toolByName(PLAN_REVISE)!;
    await expect(revise.run({ changes: "Bitte den Login in zwei Tickets teilen." }, talking)).rejects.toThrow(/wartet gerade nicht auf deine Freigabe/);
    await done(env, step, "Plan v1.\nÜbergabe:\n- bitte freigeben");
    expect(await planConversation(env, "owner", initiativeId, threadId, PLAN_REVISE)).toContain("wartet auf Ugurs Freigabe");
    expect(await revise.run({ changes: "Bitte den Login in zwei Tickets teilen." }, talking)).toMatchObject({ round: 1 });
    expect(await open(db)).toMatchObject({ step: "plan", attempt: 2 });
    expect(await db.rows("SELECT title FROM tasks WHERE kind IN ('epic', 'story', 'task')")).toEqual([]);
    // the conversation stays what it is: the new pass has a thread of its own
    expect((await request(`/api/initiatives/${initiativeId}/conversation`, { method: "POST" })).body).toEqual({ threadId, created: false });
  });

  it("refuses a wish without substance and a plan that is not ready", async () => {
    const { request } = setup();
    expect((await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "x", brief: "kurz" } })).status).toBe(400);
    const created = (await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Blog", brief: "Ein Blog mit Kategorien und RSS-Feed für die Website." } })).body as { initiativeId: string };
    expect((await request(`/api/initiatives/${created.initiativeId}/approve`, { method: "POST" })).status).toBe(409);
    expect((await request(`/api/initiatives/${created.initiativeId}/revise`, { method: "POST", body: { changes: "Bitte alles in einen Sprint." } })).status).toBe(409);
    expect((await request(`/api/initiatives/${created.initiativeId}/cancel`, { method: "POST" })).status).toBe(200);
  });
});
