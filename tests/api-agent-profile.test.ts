import { describe, expect, it } from "vitest";
import type { AgentProfile } from "../apps/api/src/agents/profile.ts";
import { writeWorkingMemory } from "../apps/api/src/knowledge/store.ts";
import { recordModelCall, startRun } from "../apps/api/src/usage/ledger.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Asked for on 02.12.2026: selecting an employee shows what it can do and what it has done. The profile is read from
 * where the runtime reads (skills, workflow steps, working memory, runs), so it cannot drift from what the agent does.
 */
const profileOf = async (h: ReturnType<typeof apiHarness>, agent: string) => ((await h.request(`/api/agents/${agent}/config`)).body as { profile: AgentProfile }).profile;

describe("the profile of an employee", () => {
  it("names the skills of the role and the workflow steps that are its own", async () => {
    const h = apiHarness({});
    const planner = await profileOf(h, "product-owner");
    expect(planner.skills.map((skill) => skill.id)).toEqual(expect.arrayContaining(["architecture-sketch", "backlog-slicing"]));
    expect(planner.skills.every((skill) => skill.rules.length > 0)).toBe(true);
    // In the order of the chain (orchestration plan O1): goal, planning, review.
    expect(planner.workflows.map((flow) => flow.kind)).toEqual(["onboarding", "planning", "review"]);
    // ADR 0059, Z3: the goal of a project is the planner's too.
    expect(planner.workflows[0]!.steps.map((step) => [step.id, step.mine])).toEqual([["goal", true]]);
    expect(planner.workflows[1]!.steps.filter((step) => step.mine).map((step) => step.id)).toEqual(["plan"]);

    const developer = await profileOf(h, "developer");
    expect(developer.workflows.map((flow) => flow.kind)).toEqual(["delivery", "quick"]);
    expect(developer.workflows[0]!.steps.map((step) => [step.id, step.mine])).toEqual([["implement", true], ["qa", false]]);
    // DevOps builds its own tickets (O3): the code step of both ticket flows is its too, and the flows that end with a report (E18).
    const devops = await profileOf(h, "devops");
    expect(devops.workflows.map((flow) => flow.kind)).toEqual(["delivery", "quick", "ci-failure", "upkeep"]);
    expect(devops.workflows[0]!.steps.map((step) => [step.id, step.agentId, step.mine])).toEqual([["implement", "devops", true], ["qa", "reviewer", false]]);
    // A role without a step of its own says so by an empty list, not by an error.
    expect((await profileOf(h, "tech-lead")).workflows).toEqual([]);
  });

  it("shows what it remembers per project and its latest runs, and nothing of another employee", async () => {
    const h = apiHarness({});
    expect((await profileOf(h, "developer")).runs).toMatchObject({ total: 0, latest: [] });

    await writeWorkingMemory(h.env, "owner", "developer", "uguroezdamar", "Tests laufen mit pnpm check.");
    await writeWorkingMemory(h.env, "owner", "developer", "uguroezdamar", "Tests laufen mit pnpm check. Migrationen zuerst.");
    await writeWorkingMemory(h.env, "owner", "chef", "uguroezdamar", "Notiz des Chefs.");
    const base = { tenantId: "owner", agentId: "developer", projectId: "uguroezdamar" };
    await startRun(h.env, { id: "run-1", ...base, kind: "chat", startedAt: Date.now() - 60_000 });
    await recordModelCall(h.env, { ...base, runId: "run-1", provider: "anthropic", model: "claude-sonnet-5-5", status: "ok", tokensIn: 100, tokensOut: 20, costUsd: 0.002 });
    await startRun(h.env, { id: "run-chef", ...base, agentId: "chef", kind: "chat", startedAt: Date.now() });

    const profile = await profileOf(h, "developer");
    expect(profile.memory.working).toHaveLength(1);
    expect(profile.memory.working[0]).toMatchObject({ projectId: "uguroezdamar", content: "Tests laufen mit pnpm check. Migrationen zuerst.", version: 2 });
    expect(profile.runs.total).toBe(1);
    expect(profile.runs.latest[0]).toMatchObject({ id: "run-1", kind: "chat", status: "running", modelCalls: 1, tokensIn: 100 });
  });
});
