import { describe, expect, it } from "vitest";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { answerOptions, normalizeQuestion } from "../apps/api/src/work/questions.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Projektfabrik F1: the team asks Ugur so that he answers with one click where possible. yes_no and choice carry the
 * agent's recommendation; every answer is still text, so he can always write his own.
 */
describe("a question to Ugur", () => {
  it("brings yes_no to Ja or Nein and keeps the recommendation", () => {
    expect(normalizeQuestion({ question: " PDF-Rechnungen? ", kind: "yes_no", proposal: "ja, als Download", why: "Umfang" })).toEqual({
      question: "PDF-Rechnungen?", why: "Umfang", kind: "yes_no", options: null, proposal: "Ja",
    });
    expect(normalizeQuestion({ question: "Google-Anmeldung?", kind: "yes_no", proposal: "no" }).proposal).toBe("Nein");
    expect(normalizeQuestion({ question: "Google-Anmeldung?", kind: "yes_no" }).proposal).toBeNull();
    expect(() => normalizeQuestion({ question: "Google-Anmeldung?", kind: "yes_no", proposal: "vielleicht" })).toThrow(/Ja“ oder „Nein/);
  });

  it("makes a choice from its options and holds the recommendation to one of them", () => {
    expect(normalizeQuestion({ question: "Datenbank?", options: ["Postgres", " postgres ", "SQLite", ""], proposal: "POSTGRES" })).toEqual({
      question: "Datenbank?", why: null, kind: "choice", options: ["Postgres", "SQLite"], proposal: "Postgres",
    });
    expect(() => normalizeQuestion({ question: "Datenbank?", kind: "choice", options: ["Postgres"] })).toThrow(/2 bis 6/);
    expect(() => normalizeQuestion({ question: "Datenbank?", options: ["Postgres", "SQLite"], proposal: "MySQL" })).toThrow(/eine der options/);
  });

  it("stays a free question without kind or options, as before", () => {
    expect(normalizeQuestion({ question: "Wer nutzt das Portal?", proposal: "Kunden" })).toEqual({
      question: "Wer nutzt das Portal?", why: null, kind: "text", options: null, proposal: "Kunden",
    });
  });

  it("offers Ugur the answers to click", () => {
    expect(answerOptions("yes_no", null)).toEqual(["Ja", "Nein"]);
    expect(answerOptions("choice", JSON.stringify(["A", "B"]))).toEqual(["A", "B"]);
    expect(answerOptions("choice", "kaputt")).toEqual([]);
    expect(answerOptions("text", null)).toEqual([]);
    expect(answerOptions(null, null)).toEqual([]);
  });

  it("reaches the office with kind, options and recommendation, and takes a clicked answer", async () => {
    const agents = { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined }) };
    const { request, env } = apiHarness({ AGENTS: agents });
    const created = await request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihre Rechnungen sehen können." } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    const context: ToolContext = {
      env, tenantId: "owner", agentId: "chef", threadId: "t", projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com", taskId: initiativeId, budget: new SubrequestBudget(),
    };
    const ask = toolByName("ask_owner")!;
    await expect(ask.run({ questions: [{ question: "Datenbank?", options: ["Postgres"] }] }, context)).rejects.toThrow(/2 bis 6/);
    await ask.run({
      questions: [
        { question: "Rechnungen als PDF?", kind: "yes_no", proposal: "ja", why: "bestimmt den Umfang" },
        { question: "Anmeldung?", options: ["E-Mail", "Google", "Beides"], proposal: "E-Mail" },
        { question: "Wie heißt das Portal?" },
      ],
    }, context);

    const [initiative] = (await request("/api/initiatives")).body as { questions: { id: string; kind: string; options: string[]; proposal: string | null }[] }[];
    expect(initiative!.questions.map(({ kind, options, proposal }) => ({ kind, options, proposal }))).toEqual([
      { kind: "yes_no", options: ["Ja", "Nein"], proposal: "Ja" },
      { kind: "choice", options: ["E-Mail", "Google", "Beides"], proposal: "E-Mail" },
      { kind: "text", options: [], proposal: null },
    ]);
    const [pdf, login] = initiative!.questions;
    const answered = await request(`/api/initiatives/${initiativeId}/answers`, { method: "POST", body: { answers: [{ id: pdf!.id, answer: "Ja" }, { id: login!.id, answer: "Nur Google, E-Mail später" }] } });
    expect(answered.body).toMatchObject({ open: 1 });
  });
});
