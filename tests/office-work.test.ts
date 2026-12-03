import { describe, expect, it } from "vitest";
import type { OfficeDelivery, OfficeInitiative } from "../apps/office/src/features/agents/types";
import { FOCUS_CHARS, openQuestions, planningProjects, workOrder } from "../apps/office/src/features/agents/ui/work/work.ts";

/** "Go to work": an initiative whose brief the office writes, and the team's questions as a chat with Ugur. */
const run = (status: OfficeDelivery["status"]): OfficeDelivery => ({ id: "r", taskId: "i", status, step: "intake", rework: 0, note: null, steps: [] });
const question = (id: string, answer: string | null = null, askedBy = "chef") => ({ id, question: `Frage ${id}?`, why: null, proposal: `Vorschlag ${id}`, answer, askedBy });
const initiative = (id: string, projectId: string, status: OfficeDelivery["status"] | null, questions: OfficeInitiative["questions"] = [], createdAt = 1): OfficeInitiative => ({
  id, projectId, title: `Vorhaben ${id}`, brief: null, createdAt, planning: status ? run(status) : null, questions, artifacts: [], backlog: {},
});

describe("sending the team to work", () => {
  it("writes the order: look at the project, ask, plan a small step, with Ugur's hint", () => {
    const order = workOrder("shop");
    expect(order.title).toBe("Nächste Schritte: shop");
    // The API takes a brief of 20 characters and more.
    expect(order.brief.length).toBeGreaterThan(20);
    expect(order.brief).toContain("PRODUCT.md");
    expect(order.brief).toContain("Rückfragen");
    expect(order.brief).not.toContain("Ugurs Hinweis");
    const hinted = workOrder("shop", `  zuerst die Tests ${"x".repeat(FOCUS_CHARS)}`);
    expect(hinted.brief).toContain("Ugurs Hinweis dazu: zuerst die Tests");
    expect(hinted.brief.length).toBeLessThan(order.brief.length + FOCUS_CHARS + 40);
    expect(workOrder("p".repeat(300)).title).toHaveLength(200);
  });

  it("leaves out projects whose team already plans or waits", () => {
    const busy = planningProjects([initiative("a", "p1", "running"), initiative("b", "p2", "waiting_owner"), initiative("c", "p3", "awaiting_acceptance"), initiative("d", "p4", "done"), initiative("e", "p5", "cancelled"), initiative("f", "p6", null)]);
    expect([...busy]).toEqual(["p1", "p2", "p3"]);
  });

  it("lists what waits for an answer, oldest planning first, in the scope", () => {
    const initiatives = [
      initiative("new", "p2", "waiting_owner", [question("q3")], 20),
      initiative("old", "p1", "waiting_owner", [question("q1", "ja"), question("q2", null, "product-owner")], 10),
      // Questions of a planning that runs again are being worked on, not waiting.
      initiative("runs", "p1", "running", [question("q4")], 5),
    ];
    expect(openQuestions(initiatives, null).map((entry) => entry.id)).toEqual(["q2", "q3"]);
    expect(openQuestions(initiatives, null)[0]).toMatchObject({ initiativeId: "old", projectId: "p1", about: "Vorhaben old", askedBy: "product-owner", proposal: "Vorschlag q2" });
    expect(openQuestions(initiatives, "p2").map((entry) => entry.id)).toEqual(["q3"]);
    expect(openQuestions(initiatives, null, new Set(["q2"])).map((entry) => entry.id)).toEqual(["q3"]);
    expect(openQuestions([], null)).toEqual([]);
    // An API before Projektfabrik F1 sends no options: the question is free.
    expect(openQuestions(initiatives, null)[0]!.options).toEqual([]);
    const choice = { ...question("q5"), kind: "yes_no" as const, options: ["Ja", "Nein"] };
    expect(openQuestions([initiative("yn", "p1", "waiting_owner", [choice], 1)], null)[0]!.options).toEqual(["Ja", "Nein"]);
  });
});
