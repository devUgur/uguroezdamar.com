import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { OfficeInitiative, OfficePlan, PlanTicket } from "../apps/office/src/features/agents/types";
import { InitiativePlan } from "../apps/office/src/features/agents/ui/initiatives/InitiativePlan";
import { placeDependencies, planKey, sprintSummary, startsTogether } from "../apps/office/src/features/agents/ui/initiatives/plan";

/** The plan Ugur reads before he approves (ADR 0054, Nachtrag 1): sprints with goal, tickets, criteria, dependencies. */
const ticket = (id: string, title: string, dependsOn: string[] = [], more: Partial<PlanTicket> = {}): PlanTicket => ({
  id, kind: "story", title, status: "backlog", epicId: "epic", role: "developer", storyPoints: 2, acceptanceCriteria: [`${title} funktioniert`],
  dependsOn: dependsOn.map((dependency) => ({ id: dependency, title: dependency.toUpperCase() })), issueNumber: null, ...more,
});

const plan: OfficePlan = {
  epics: [{ id: "epic", title: "Anmeldung" }],
  sprints: [
    { id: "s1", name: "Sprint 1", goal: "Kunden melden sich an", status: "planned", tickets: [ticket("schema", "Schema"), ticket("magic", "Magic Link"), ticket("login", "Login", ["schema"])] },
    { id: "s2", name: "Sprint 2", goal: "Kunden ändern ihr Profil", status: "planned", tickets: [ticket("profile", "Profil", ["login", "extern"])] },
  ],
  unplanned: [ticket("imprint", "Impressum", ["login"], { acceptanceCriteria: [] })],
  changeRequests: [],
};

describe("reading a plan", () => {
  it("says which tickets of a sprint can run side by side", () => {
    expect(startsTogether(plan.sprints[0]!).map((entry) => entry.title)).toEqual(["Schema", "Magic Link"]);
    expect(sprintSummary(plan.sprints[0]!)).toBe("3 Tickets · 6 Punkte · 2 können nebeneinander starten");
    expect(sprintSummary(plan.sprints[1]!)).toBe("1 Ticket · 2 Punkte");
    expect(sprintSummary({ ...plan.sprints[0]!, tickets: [ticket("a", "A", [], { storyPoints: null }), ticket("b", "B", ["a"], { storyPoints: null })] })).toBe("2 Tickets · läuft nacheinander");
  });

  it("places every dependency: same sprint, an earlier one, outside, and never later", () => {
    expect(placeDependencies(plan, 0, plan.sprints[0]!.tickets[2]!)).toEqual([{ id: "schema", title: "SCHEMA", place: "same", sprint: "Sprint 1" }]);
    expect(placeDependencies(plan, 1, plan.sprints[1]!.tickets[0]!).map((entry) => [entry.place, entry.sprint])).toEqual([["earlier", "Sprint 1"], ["outside", null]]);
    // a plan that sprint_propose would refuse still shows what is wrong with it
    expect(placeDependencies(plan, 0, ticket("x", "X", ["profile"]))[0]!.place).toBe("later");
    // a ticket in no sprint comes after all of them
    expect(placeDependencies(plan, -1, plan.unplanned[0]!)[0]!.place).toBe("earlier");
  });

  it("reloads when the planning moved on", () => {
    const initiative = (status: string, steps: number, story: number) => ({ id: "i", planning: { status, steps: Array(steps).fill({}) }, backlog: { epic: 1, story } }) as unknown as OfficeInitiative;
    const keys = [initiative("running", 2, 0), initiative("awaiting_acceptance", 2, 3), initiative("running", 3, 0), initiative("awaiting_acceptance", 3, 4)].map(planKey);
    expect(new Set(keys).size).toBe(4);
    expect(planKey(initiative("running", 2, 0))).toBe(keys[0]);
  });

  it("shows each sprint with its goal and its tickets with criteria and dependencies", () => {
    const html = renderToStaticMarkup(<InitiativePlan plan={plan} approved={false} />);
    expect(html).toContain("2 Sprints · 5 Tickets");
    expect(html).toContain("Kunden melden sich an");
    expect(html).toContain("Kunden ändern ihr Profil");
    expect(html).toContain("Login funktioniert");
    expect(html).toContain("Braucht: SCHEMA (gleicher Sprint)");
    expect(html).toContain("Braucht: LOGIN (Sprint 1), EXTERN (außerhalb der Sprints)");
    expect(html).toContain("Ohne Abnahmekriterien");
    expect(html).toContain("In keinem Sprint");
    // before the approval every ticket is a draft: its status is not shown
    expect(html).not.toContain("2 Punkte · Backlog");
    expect(renderToStaticMarkup(<InitiativePlan plan={plan} approved />)).toContain("Anmeldung · developer · 2 Punkte · Backlog");
    expect(renderToStaticMarkup(<InitiativePlan plan={{ epics: [], sprints: [], unplanned: [], changeRequests: [] }} approved={false} />)).toBe("");
  });
});
