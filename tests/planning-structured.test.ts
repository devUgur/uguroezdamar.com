import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { overlappingAreas, PLAN_DRAFT, type PlanDraft, planProblems } from "../apps/api/src/workflow/plan-draft.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0058, B3: the planner files the whole plan in one call; the platform checks it and files it whole or not at all. */
const ticket = (key: string, extra: Partial<PlanDraft["epics"][number]["tickets"][number]> = {}) => ({
  key,
  title: `Ticket ${key}`,
  kind: "story" as const,
  description: `Ziel von ${key}, mit Umfang und Testanforderung.`,
  acceptanceCriteria: [`${key} ist erfüllt`],
  points: 3,
  areas: [`src/${key}`],
  ...extra,
});

const plan = (): PlanDraft => ({
  epics: [{ key: "auth", title: "Anmeldung", goal: "Kunden können sich anmelden.", tickets: [ticket("login"), ticket("reset", { dependsOn: ["login"] })] }],
  sprints: [{ name: "Sprint 1", goal: "Kunden können sich anmelden und ihr Passwort zurücksetzen.", tickets: ["login", "reset"] }],
});

describe("a plan as one structured answer", () => {
  it("accepts a sound plan and names every problem of a broken one", () => {
    expect(planProblems(plan())).toEqual([]);
    const broken = plan();
    broken.epics[0]!.tickets.push(ticket("loop", { dependsOn: ["loop2"] }), ticket("loop2", { dependsOn: ["loop"] }), ticket("orphan", { dependsOn: ["ghost"] }));
    broken.sprints.unshift({ name: "Sprint 0", goal: "Erst das Zurücksetzen, das braucht aber den Login.", tickets: ["reset"] });
    broken.sprints[1]!.tickets = ["login", "reset", "loop", "loop2"];
    const problems = planProblems(broken).join("\n");
    expect(problems).toMatch(/reset liegt in zwei Sprints/);
    expect(problems).toMatch(/reset braucht login, das erst in einem späteren Sprint liegt/);
    expect(problems).toMatch(/unbekannten Tickets ab: ghost/);
    expect(problems).toMatch(/In keinem Sprint: orphan/);
    expect(problems).toMatch(/im Kreis: loop → loop2 → loop/);
  });

  it("refuses tickets larger than five points by its schema", () => {
    const large = plan();
    large.epics[0]!.tickets[0]!.points = 8;
    expect(PLAN_DRAFT.safeParse(large).success).toBe(false);
  });

  it("tells overlapping areas apart", () => {
    expect(overlappingAreas(["apps/api/src/work"], ["apps/api/src/work/tasks.ts"])).toBe(true);
    expect(overlappingAreas(["apps/office"], ["apps/api"])).toBe(false);
  });

  it("files epics, tickets, dependencies, areas and sprints in one call, and the plan step can finish", async () => {
    const chats: { agentId: string; text: string }[] = [];
    const { request, env, db } = apiHarness({ AGENTS: { get: () => ({ chat: async (input: { agentId: string; text: string }) => (chats.push(input), { accepted: true }), stop: async () => undefined }) } });
    const created = await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihre Projekte sehen können." } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    const step = () => db.prepare("SELECT thread_id, step FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string; step: string }>();
    // Intake reads the brief (ADR 0058, B2): without a profile it names the type it derives.
    expect(chats.at(-1)?.text).toContain("Projektprofil: noch nicht festgelegt");
    await stepFinished(env as Env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output: "Ziel.\nÜbergabe:\n- klar" });
    expect((await step())?.step).toBe("plan");
    // The planner reads the profile part of the plan prompt: without a profile it is asked to set one.
    expect(chats.at(-1)?.text).toContain("project_profile");
    expect(chats.at(-1)?.text).toContain("plan_submit");

    const submit = toolByName("plan_submit")!;
    const planner: ToolContext = { env: env as Env, tenantId: "owner", agentId: "product-owner", threadId: "t", projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com", taskId: initiativeId, budget: new SubrequestBudget() };
    expect(submit.check?.({ ...plan(), sprints: [{ name: "S1", goal: "Nur der Login, Zurücksetzen fehlt.", tickets: ["login"] }] })).toMatch(/In keinem Sprint: reset/);
    const filed = (await submit.run(plan(), planner)) as { tickets: number; sprints: { tickets: number }[] };
    expect(filed).toMatchObject({ epics: 1, tickets: 2, sprints: [{ name: "Sprint 1", tickets: 2 }] });

    const rows = await db.prepare("SELECT title, kind, sprint_id, areas, story_points FROM tasks WHERE kind IN ('story', 'task') ORDER BY rowid").all<{ title: string; sprint_id: string | null; areas: string; story_points: number }>();
    expect(rows.results.map((row) => row.title)).toEqual(["Ticket login", "Ticket reset"]);
    expect(rows.results.every((row) => row.sprint_id)).toBe(true);
    expect(JSON.parse(rows.results[0]!.areas)).toEqual(["src/login"]);
    const dependency = await db.prepare("SELECT COUNT(*) AS n FROM task_dependencies").first<{ n: number }>();
    expect(dependency?.n).toBe(1);

    await stepFinished(env as Env, { tenantId: "owner", threadId: (await step())!.thread_id, outcome: "done", output: "Plan.\nÜbergabe:\n- bitte freigeben" });
    const [initiative] = (await request("/api/initiatives?project=uguroezdamar")).body as { planning: { status: string }; backlog: Record<string, number> }[];
    expect(initiative!.planning.status).toBe("awaiting_acceptance");
    expect(initiative!.backlog).toEqual({ epic: 1, story: 2 });
  });
});
