import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { goalProblems, overlappingAreas, PLAN_DRAFT, type PlanDraft, planProblems, repositoryWork } from "../apps/api/src/workflow/plan-draft.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0058, B3: the planner files the whole plan in one call; the platform checks it and files it whole or not at all. */
const ticket = (key: string, extra: Partial<PlanDraft["epics"][number]["tickets"][number]> = {}) => ({
  key,
  title: `Ticket ${key}`,
  kind: "story" as const,
  description: `Ziel von ${key}, mit Umfang und Testanforderung.`,
  acceptanceCriteria: [`${key} ist erfüllt`], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }],
  serves: `Meilenstein 1: ${key}`,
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

  it("stops a plan that works on the repository instead of the goal (PL4)", () => {
    // 07.12.2026 on dev: every first sprint was check script, CI and aligned documents, and none of it ever passed.
    expect(repositoryWork({ title: "pnpm check im Root einführen und CI darauf umstellen", areas: ["package.json", ".github/workflows/ci.yml"] })).toBe(true);
    expect(repositoryWork({ title: "SYSTEM.md und REPOSITORY.md an den realen Code angleichen", areas: ["SYSTEM.md", "docs/REPOSITORY.md"] })).toBe(true);
    expect(repositoryWork({ title: "Kapitel zur Installation schreiben", areas: ["docs/install.md"] })).toBe(false);
    expect(repositoryWork({ title: "Severity-Modell: Rang und Parser", areas: ["internal/model/"] })).toBe(false);
    expect(repositoryWork({ title: "Spezielle Filter", areas: ["docs/filter.md"] })).toBe(false);

    const meta = plan();
    meta.epics[0]!.tickets.push(
      ticket("ci", { title: "CI auf pnpm check umstellen", areas: [".github/workflows/ci.yml"], serves: undefined }),
      ticket("lint", { title: "Linter einrichten", areas: [".eslintrc.json", "package.json"], enabler: true, serves: undefined }),
    );
    meta.epics[0]!.tickets[1]!.serves = undefined;
    meta.sprints = [{ name: "Fundament", goal: "Nur Arbeit am Repository, nichts vom Ziel.", tickets: ["ci", "lint"] }, { name: "Ziel", goal: "Kunden können sich anmelden.", tickets: ["login", "reset"] }];
    const problems = goalProblems(meta).join("\n");
    expect(problems).toMatch(/Arbeit am Repository selbst .*: ci\./);
    expect(problems).toMatch(/Ohne serves: reset, ci\./);
    expect(problems).toMatch(/2 Befähiger \(enabler\) bei 4 Tickets; höchstens 1/);
    expect(problems).toMatch(/Sprint „Fundament“ hat 2 Befähiger/);
    expect(problems).toMatch(/Sprint „Fundament“ besteht nur aus Arbeit am Repository/);

    // One enabler beside the goal's work is fine.
    const fair = plan();
    fair.epics[0]!.tickets.push(ticket("lint", { title: "Linter einrichten", areas: [".eslintrc.json"], enabler: true, serves: undefined }), ticket("profil"), ticket("logout"));
    fair.sprints[0]!.tickets.push("lint", "profil", "logout");
    expect(planProblems(fair)).toEqual([]);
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
