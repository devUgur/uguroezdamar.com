import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import { continueSprint, stepFinished } from "../apps/api/src/workflow/engine.ts";
import { fileMachinePlan } from "../apps/api/src/nodes/plan.ts";
import { patchProblems, planText, refOf } from "../apps/api/src/work/plan-patch.ts";
import type { PlanTicket, PlanView } from "../apps/api/src/work/plan.ts";
import { machineReviewRules, type PlanPatch, patchIn } from "../apps/api/src/workflow/review.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";

/**
 * ADR 0059, Z4: a sprint of an approved plan ends in a review. The planner answers with a patch against the plan, not
 * a new plan; an empty patch lets the next sprint start by itself, any change waits for Ugur.
 */
const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const ticket = (n: number, status: string, dependsOn: number[] = []): PlanTicket => ({
  id: id(n), kind: "story", title: `T${n}`, status, epicId: id(90), role: "developer", storyPoints: 2, acceptanceCriteria: [`K${n}`], dependsOn: dependsOn.map((d) => ({ id: id(d), title: `T${d}` })), issueNumber: null,
});
const PLAN: PlanView = {
  epics: [{ id: id(90), title: "Anmeldung" }],
  sprints: [
    { id: id(81), name: "Sprint 1", goal: "Login", status: "done", tickets: [ticket(1, "done")] },
    { id: id(82), name: "Sprint 2", goal: "Reset", status: "planned", tickets: [ticket(2, "backlog", [1])] },
    { id: id(83), name: "Sprint 3", goal: "Profil", status: "planned", tickets: [ticket(3, "backlog", [2])] },
  ],
  unplanned: [],
  changeRequests: [],
};
const r = (n: number) => refOf(id(n));
const add = (key: string, sprint: string, dependsOn: string[] = []) => ({
  op: "add" as const, key, epic: r(90), sprint, title: `Neu ${key}`, kind: "story" as const, description: "Was fehlt, mit Tests.", acceptanceCriteria: ["klappt"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], points: 2, dependsOn, areas: ["src/"],
});
const check = (ops: PlanPatch["ops"]) => patchProblems({ ops }, PLAN);

describe("a patch against a plan", () => {
  it("adds, moves and drops what has not begun, in an order the dependencies allow", () => {
    expect(check([])).toEqual([]);
    expect(check([add("mail", r(82), [r(2)]), { op: "move", ticket: r(3), sprint: r(82) }])).toEqual([]);
    expect(check([{ op: "sprint", key: "s4", name: "Sprint 4", goal: "Aufräumen und Doku" }, add("doku", "s4", [r(3)])])).toEqual([]);
    expect(check([{ op: "drop", ticket: r(3), reason: "Nicht mehr nötig" }])).toEqual([]);
  });

  it("refuses what would break the plan, in words the planner can act on", () => {
    expect(check([{ op: "drop", ticket: r(2), reason: "Doch nicht" }]).join()).toMatch(/T|00000003 braucht 00000002, das gestrichen wird/);
    expect(check([{ op: "drop", ticket: r(1), reason: "Doch nicht" }]).join()).toMatch(/schon begonnen \(done\)/);
    expect(check([{ op: "move", ticket: r(2), sprint: r(83) }, { op: "move", ticket: r(3), sprint: r(82) }]).join()).toMatch(/erst in einem späteren Sprint/);
    expect(check([add("x", r(81))]).join()).toMatch(/unbekannt oder schon begonnen/);
    expect(check([{ op: "sprint", key: "leer", name: "Leer", goal: "Nichts darin bisher" }]).join()).toMatch(/bleibt leer/);
    expect(check([add("a", r(82), ["b"]), add("b", r(82), ["a"])]).join()).toMatch(/im Kreis/);
    expect(check([{ op: "move", ticket: "nix", sprint: r(82) }]).join()).toMatch(/unbekanntes Ticket nix/);
    expect(check([add(r(2), r(82))]).join()).toMatch(/Schlüssel doppelt/);
  });

  it("is handed in with patch_submit in the form the engine reads, and a wrong shape goes back at once (audit C1)", async () => {
    const tool = toolByName("patch_submit")!;
    expect(tool.check!({ reasons: "Passt.", ops: [{ op: "drop" }] })).toMatch(/ticket|reason/);
    let handed = "";
    const context = { tenantId: "owner", agentId: "product-owner", projectId: "shop", repo: "devUgur/shop", submitResult: async (text: string) => void (handed = text) } as unknown as ToolContext;
    await tool.run({ reasons: "Passt.\nÜbergabe:\n- nichts", ops: [{ op: "drop", ticket: r(3), reason: "x".repeat(340) }] }, context);
    const found = patchIn(handed);
    expect(found).toMatchObject({ text: "Passt.\nÜbergabe:\n- nichts", problems: [] });
    expect(found.patch?.ops).toHaveLength(1);
  });

  it("is read from the end of the answer, and the plan is shown with the references a patch uses", () => {
    expect(patchIn('Passt.\nÜbergabe:\n- nichts\n\n```patch\n{"ops":[]}\n```')).toMatchObject({ text: "Passt.\nÜbergabe:\n- nichts", patch: { ops: [] }, problems: [] });
    expect(patchIn("Kein Block.").problems[0]).toMatch(/Kein Block/);
    expect(patchIn('```patch\n{"ops":[{"op":"drop"}]}\n```').problems.join()).toMatch(/ops/);
    // A long reason is cut, not a reason to drop the whole review (skip_review on dev, 07.12.2026).
    const long = patchIn("```patch\n" + JSON.stringify({ ops: [{ op: "drop", ticket: "T1", reason: "x".repeat(340) }] }) + "\n```");
    expect(long.problems).toEqual([]);
    const reason = (long.patch?.ops[0] as { reason: string }).reason;
    expect(reason).toHaveLength(300);
    expect(reason.endsWith("…")).toBe(true);
    const text = planText(PLAN);
    expect(text).toContain(`[${r(82)}] Sprint 2 (planned)`);
    expect(text).toContain(`[${r(3)}] T3 · backlog · 2 P. · braucht ${r(2)}`);
    expect(text).toContain("· K3");
    // Done tickets without their criteria: the plan stays short.
    expect(text).not.toContain("· K1");
    expect(machineReviewRules("Laptop")).toContain("```patch");
  });
});

function setup(extra: Record<string, unknown> = {}) {
  const chats: string[] = [];
  const agents = { get: () => ({ chat: async (input: { text: string }) => (chats.push(input.text), { accepted: true }), stop: async () => undefined }) };
  return { ...apiHarness({ AGENTS: agents, INDEXER: { get: () => ({ start: async () => undefined }) }, ...extra }), chats };
}

const PLANNED = {
  epics: [{
    key: "auth", title: "Anmeldung", goal: "Kunden können sich anmelden.",
    tickets: [
      { key: "login", title: "Login", kind: "story", description: "Anmeldung per E-Mail, mit Tests.", acceptanceCriteria: ["Login klappt"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], serves: "Meilenstein 1: Anmeldung klappt", points: 3, areas: ["src/auth"] },
      { key: "reset", title: "Passwort zurücksetzen", kind: "story", description: "Link per E-Mail, mit Tests.", acceptanceCriteria: ["Reset klappt"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], serves: "Meilenstein 1: Anmeldung klappt", points: 2, dependsOn: ["login"], areas: ["src/auth/reset"] },
    ],
  }],
  sprints: [
    { name: "Sprint 1", goal: "Kunden melden sich an.", tickets: ["login"] },
    { name: "Sprint 2", goal: "Kunden setzen ihr Passwort zurück.", tickets: ["reset"] },
  ],
};
const answer = (patch: unknown) => `Sprint 1 hat geliefert, was er sollte.\nÜbergabe:\n- weiter\n\n\`\`\`patch\n${JSON.stringify(patch)}\n\`\`\``;

/** An approved plan of two sprints whose first sprint has just been finished: the review runs. */
async function reviewing(h: ReturnType<typeof setup>) {
  const step = () => h.db.prepare("SELECT s.thread_id, s.step, r.kind FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id WHERE s.status = 'running' ORDER BY s.started_at DESC, s.rowid DESC").first<{ thread_id: string; step: string; kind: string }>();
  const created = await h.request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihr Passwort zurücksetzen können." } });
  const initiativeId = (created.body as { initiativeId: string }).initiativeId;
  await stepFinished(h.env as Env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output: "Ziel.\nÜbergabe:\n- klar" });
  const filed = await fileMachinePlan(h.env as Env, { tenantId: "owner", agentId: "product-owner", projectId: "uguroezdamar", initiativeId }, `Plan.\nÜbergabe:\n- zwei Sprints\n\n\`\`\`plan\n${JSON.stringify(PLANNED)}\n\`\`\``);
  await stepFinished(h.env as Env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output: (filed as { text: string }).text });
  const approved = (await h.request(`/api/initiatives/${initiativeId}/approve`, { method: "POST" })).body as { sprintId: string };
  // The team delivered sprint 1.
  await h.db.prepare("UPDATE workflow_runs SET status = 'done' WHERE kind = 'delivery'").run();
  await h.db.prepare("UPDATE tasks SET status = 'done' WHERE sprint_id = ?").bind(approved.sprintId).run();
  await continueSprint(h.env as Env, "owner", approved.sprintId);
  const sprints = () => h.db.prepare("SELECT name, status FROM sprints ORDER BY created_at, rowid").all<{ name: string; status: string }>().then((rows) => rows.results);
  const finish = async (output: string) => stepFinished(h.env as Env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output });
  const initiative = async () => ((await h.request("/api/initiatives?project=uguroezdamar")).body as { id: string; review: { status: string } | null; patch: { lines: string[]; problems: string[]; reasons: string } | null; sprint: string | null }[]).find((entry) => entry.id === initiativeId)!;
  return { initiativeId, step, sprints, finish, initiative };
}

describe("the review after a sprint", () => {
  it("runs when a sprint of an approved plan ends, and an empty patch starts the next sprint without Ugur", async () => {
    const h = setup();
    const { step, sprints, finish, initiative } = await reviewing(h);
    expect(await step()).toMatchObject({ kind: "review", step: "review" });
    expect(await sprints()).toEqual([{ name: "Sprint 1", status: "done" }, { name: "Sprint 2", status: "planned" }]);
    expect((await initiative()).sprint).toBe("planned");
    const prompt = h.chats.at(-1)!;
    expect(prompt).toContain("Rückblick auf das Vorhaben");
    expect(prompt).toMatch(/\[[0-9a-f]{8}\] Sprint 2 \(planned\)/);
    expect(prompt).toContain("Bericht: 1 von 1 Tickets");
    // Only its own round: the planning's artifacts stay out.
    expect(prompt).not.toContain("## Artefakt");

    await finish(answer({ ops: [] }));
    expect((await initiative()).review?.status).toBe("done");
    expect(await sprints()).toEqual([{ name: "Sprint 1", status: "done" }, { name: "Sprint 2", status: "active" }]);
    expect((await initiative()).sprint).toBe("active");
  });

  it("waits for Ugur with a change, applies it on approval and starts the next sprint", async () => {
    const h = setup();
    const { initiativeId, sprints, finish, initiative } = await reviewing(h);
    const plan = (await h.request(`/api/initiatives/${initiativeId}/plan`)).body as PlanView;
    const sprint2 = refOf(plan.sprints[1]!.id);
    const epic = refOf(plan.epics[0]!.id);
    await finish(answer({ ops: [
      { op: "add", key: "mail", epic, sprint: sprint2, title: "Mailversand einrichten", kind: "task", description: "SMTP für den Reset-Link, mit Test.", acceptanceCriteria: ["Mail kommt an"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], points: 2, areas: ["src/mail"] },
      { op: "sprint", key: "s3", name: "Sprint 3", goal: "Kunden ändern ihr Profil." },
      { op: "add", key: "profil", epic, sprint: "s3", title: "Profil bearbeiten", kind: "story", description: "Name und E-Mail ändern, mit Tests.", acceptanceCriteria: ["Profil speichert"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], points: 3, areas: ["src/profile"] },
    ] }));
    const waiting = await initiative();
    expect(waiting.review?.status).toBe("awaiting_acceptance");
    expect(waiting.patch).toMatchObject({ problems: [], reasons: expect.stringMatching(/^Sprint 1 hat geliefert/) });
    expect(waiting.patch?.lines).toEqual(["Neues Ticket „Mailversand einrichten“ (2 Punkte) in „Sprint 2“", "Neuer Sprint „Sprint 3“: Kunden ändern ihr Profil.", "Neues Ticket „Profil bearbeiten“ (3 Punkte) in neuer Sprint „Sprint 3“"]);
    expect((await sprints()).map((sprint) => sprint.status)).toEqual(["done", "planned"]);

    const approved = await h.request(`/api/initiatives/${initiativeId}/review/approve`, { method: "POST" });
    expect(approved.body).toMatchObject({ applied: { added: 2, moved: 0, dropped: 0, sprints: 1 } });
    expect(await sprints()).toEqual([{ name: "Sprint 1", status: "done" }, { name: "Sprint 2", status: "active" }, { name: "Sprint 3", status: "planned" }]);
    const mail = await h.db.prepare("SELECT t.status, s.name FROM tasks t JOIN sprints s ON s.id = t.sprint_id WHERE t.title = 'Mailversand einrichten'").first();
    // In the sprint that just started: the team already picked it up.
    expect(mail).toEqual({ status: "in_progress", name: "Sprint 2" });
    expect((await h.request(`/api/initiatives/${initiativeId}/review/approve`, { method: "POST" })).status).toBe(409);
  });

  it("lets Ugur send a review back or go on without it, and refuses a patch that does not fit", async () => {
    const h = setup();
    const { initiativeId, step, sprints, finish, initiative } = await reviewing(h);
    await finish(answer({ ops: [{ op: "drop", ticket: "gibtsnicht", reason: "Doch nicht nötig" }] }));
    expect((await initiative()).patch?.problems.join()).toMatch(/unbekanntes Ticket/);
    expect((await h.request(`/api/initiatives/${initiativeId}/review/approve`, { method: "POST" })).status).toBe(409);

    expect((await h.request(`/api/initiatives/${initiativeId}/revise`, { method: "POST", body: { changes: "Der Reset braucht noch einen Mailversand." } })).status).toBe(202);
    expect(await step()).toMatchObject({ kind: "review" });
    expect(h.chats.at(-1)).toContain("Schreibe den Patch vollständig neu");
    expect(h.chats.at(-1)).toContain("Der Reset braucht noch einen Mailversand.");
    await finish("Ich weiß es nicht.");
    expect((await initiative()).review?.status).toBe("awaiting_acceptance");

    expect((await h.request(`/api/initiatives/${initiativeId}/review/skip`, { method: "POST" })).status).toBe(200);
    expect((await sprints()).map((sprint) => sprint.status)).toEqual(["done", "active"]);
  });

  it("notes a pushed change of PRODUCT.md, and the next review reads it", async () => {
    const h = setup({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET });
    await h.db.prepare("UPDATE projects SET repo = 'devUgur/uguroezdamar.com', default_branch = 'main', write_mode = 'pr-only' WHERE id = 'uguroezdamar'").run();
    const raw = JSON.stringify({ ref: "refs/heads/main", repository: { full_name: "devUgur/uguroezdamar.com" }, commits: [{ added: [], modified: ["PRODUCT.md", "README.md"], removed: [] }] });
    const pushed = await h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": "push", "x-github-delivery": crypto.randomUUID() } });
    expect(pushed.status).toBe(202);
    expect(await h.db.prepare("SELECT goal_changed_at IS NOT NULL AS changed FROM projects WHERE id = 'uguroezdamar'").first()).toEqual({ changed: 1 });

    const { finish } = await reviewing(h);
    expect(h.chats.at(-1)).toContain("Die PRODUCT.md wurde seit der letzten Freigabe im Repository geändert");
    await finish(answer({ ops: [] }));
    expect(await h.db.prepare("SELECT goal_changed_at FROM projects WHERE id = 'uguroezdamar'").first()).toEqual({ goal_changed_at: null });
  });
});
