import { describe, expect, it } from "vitest";
import { defineScorer, runScorers } from "../apps/api/src/core/scorer.ts";
import { STEP_SCORERS, type StepScoreInput } from "../apps/api/src/workflow/scorers.ts";

/** Scorers rate workflow steps from recorded facts, without a model (ADR 0056, E1). */
const input = (over: Partial<StepScoreInput>): StepScoreInput => ({ kind: "delivery", step: "implement", attempt: 1, output: "Fertig.\nÜbergabe:\n- PR", facts: null, review: null, ...over });

describe("step scorers", () => {
  it("rate an implementation by pull request, commit and green verification", () => {
    const facts = { pullRequest: { number: 3, url: null }, commit: { sha: "abc", url: null }, files: [], verify: { state: "failed", ref: null, commit: "abc", way: "ci" } };
    expect(runScorers(STEP_SCORERS, input({ facts, attempt: 2 }))).toEqual([
      { scorer: "handoff", score: 1, reason: null },
      { scorer: "first_try", score: 0.5, reason: "Durchgang 2." },
      { scorer: "delivery_evidence", score: 0.67, reason: "Prüfung failed" },
    ]);
  });

  it("rate the QA by its decision and its evidence", () => {
    const qa = (review: StepScoreInput["review"]) => runScorers(STEP_SCORERS, input({ step: "qa", output: "{}", review })).find((entry) => entry.scorer === "qa_decided");
    expect(qa({ verdict: "pass", evidence: ["CI grün"] })).toEqual({ scorer: "qa_decided", score: 1, reason: null });
    expect(qa({ verdict: "needs_human", evidence: [] })?.score).toBe(0.5);
    expect(qa(null)).toEqual({ scorer: "qa_decided", score: 0, reason: "Kein lesbares Prüfergebnis." });
    // The QA answers in JSON: no handoff is expected of it.
    expect(runScorers(STEP_SCORERS, input({ step: "qa", review: null })).map((entry) => entry.scorer)).not.toContain("handoff");
  });

  it("keep a broken scorer from stopping the others and clamp what it returns", () => {
    const broken = defineScorer<number>({ id: "broken", description: "", score: () => { throw new Error("x"); } });
    const wild = defineScorer<number>({ id: "wild", description: "", score: (value) => ({ score: value, reason: "zu viel" }) });
    expect(runScorers([broken, wild], 7)).toEqual([{ scorer: "wild", score: 1, reason: null }]);
    expect(runScorers([wild], Number.NaN)).toEqual([{ scorer: "wild", score: 0, reason: "zu viel" }]);
  });
});
