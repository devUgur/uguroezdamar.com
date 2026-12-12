import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { fileMachinePlan, machinePlanRules, planDraftEmpty, planIn } from "../apps/api/src/nodes/plan.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0058, B3 on a machine: the CLI ends its answer with the plan as one block; the platform checks and files it. */
const plan = {
  profile: { profile: "web-app", stage: "mvp" },
  epics: [{
    key: "auth",
    title: "Anmeldung",
    goal: "Kunden können sich anmelden.",
    tickets: [
      { key: "login", title: "Login", kind: "story", description: "Anmeldung per E-Mail, mit Tests.", acceptanceCriteria: ["Login klappt"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], serves: "Meilenstein 1: Anmeldung klappt", points: 3, areas: ["src/auth"] },
      { key: "reset", title: "Passwort zurücksetzen", kind: "story", description: "Link per E-Mail, mit Tests.", acceptanceCriteria: ["Reset klappt"], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], serves: "Meilenstein 1: Anmeldung klappt", points: 2, dependsOn: ["login"], areas: ["src/auth/reset"] },
    ],
  }],
  sprints: [{ name: "Sprint 1", goal: "Kunden melden sich an und setzen ihr Passwort zurück.", tickets: ["login", "reset"] }],
};
const answer = (body: string) => `Ziel: Kundenportal.\nÜbergabe:\n- zwei Tickets\n\n\`\`\`plan\n${body}\n\`\`\``;

describe("planning on a machine", () => {
  it("tells the CLI to answer with a block instead of tools, within the node's answer limit", () => {
    const rules = machinePlanRules("Laptop");
    expect(rules).toContain("```plan");
    expect(rules).toContain("kein plan_submit");
    expect(rules.length).toBeLessThan(2_200);
  });

  it("reads a sound block and names why another one cannot be used", () => {
    const found = planIn(answer(JSON.stringify(plan)));
    expect(found.problems).toEqual([]);
    expect(found.plan?.epics[0]?.tickets).toHaveLength(2);
    expect(found.profile).toEqual({ profile: "web-app", stage: "mvp" });
    expect(found.text).not.toContain("```");

    expect(planIn("Ich brauche erst eine Antwort: Welche Datenbank?").problems[0]).toMatch(/Kein Plan-Block/);
    expect(planIn(answer(JSON.stringify(plan).slice(0, 200))).problems[0]).toMatch(/kein gültiges JSON/);
    const orphan = { ...plan, sprints: [{ ...plan.sprints[0]!, tickets: ["login"] }] };
    expect(planIn(answer(JSON.stringify(orphan))).problems.join()).toMatch(/In keinem Sprint: reset/);
  });

  it("files the plan below the initiative, sets the missing profile, and only plans an empty draft", async () => {
    const { request, env, db } = apiHarness({ AGENTS: { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined }) } });
    const created = await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihre Projekte sehen können." } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    const step = () => db.prepare("SELECT thread_id, step FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string; step: string }>();
    await stepFinished(env as Env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output: "Ziel.\nÜbergabe:\n- klar" });
    expect((await step())?.step).toBe("plan");
    expect(await planDraftEmpty(env as Env, "owner", initiativeId)).toBe(true);

    const run = { tenantId: "owner", agentId: "product-owner", projectId: "uguroezdamar", initiativeId };
    expect(await fileMachinePlan(env as Env, run, "Keine Ahnung.")).toMatchObject({ reason: expect.stringMatching(/keinen verwendbaren Plan/) });
    const filed = await fileMachinePlan(env as Env, run, answer(JSON.stringify(plan)));
    expect(filed).toMatchObject({ text: expect.stringMatching(/1 Epics, 2 Tickets; Sprints: Sprint 1 \(2\)/) });

    const tickets = await db.prepare("SELECT title, sprint_id FROM tasks WHERE kind = 'story' ORDER BY rowid").all<{ title: string; sprint_id: string | null }>();
    expect(tickets.results.map((row) => row.title)).toEqual(["Login", "Passwort zurücksetzen"]);
    expect(tickets.results.every((row) => row.sprint_id)).toBe(true);
    const project = await db.prepare("SELECT profile, stage FROM projects WHERE id = 'uguroezdamar'").first<{ profile: string; stage: string }>();
    expect(project).toEqual({ profile: "web-app", stage: "mvp" });
    // A draft with tickets is the cloud planner's: only it can list what is there.
    expect(await planDraftEmpty(env as Env, "owner", initiativeId)).toBe(false);
  });
});
