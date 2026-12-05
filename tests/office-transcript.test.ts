import { describe, expect, it } from "vitest";
import { buildTranscript, compactTokens } from "../apps/office/src/features/agents/ui/transcript/transcript.ts";
import { summarize, workOfAnswers } from "../apps/office/src/features/agents/ui/transcript/turns.ts";
import type { AgentEvent } from "../apps/office/src/features/agents/types.ts";

/** ADR 0049: the Office reads a thread's events as one transcript, for cloud runs and the coder on a node alike. */
let id = 0;
const event = (type: string, data: Record<string, unknown> = {}, usage: Partial<AgentEvent> = {}): AgentEvent => ({ id: ++id, ts: id, type, threadId: "t", data, ...usage });

describe("the transcript of a thread", () => {
  it("shows a cloud run as steps with tokens, text, tools and the answer", () => {
    const { entries, totals } = buildTranscript([
      event("user_message", { text: "Lies die README" }),
      event("thinking", { step: 1 }),
      event("model_result", { step: 1, model: "anthropic/claude-x", text: "Ich lese sie.", cacheReadTokens: 800 }, { tokensIn: 1000, tokensOut: 50, costUsd: 0.01 }),
      event("tool_call", { step: 1, tool: "repo_read_file", callId: "c1", args: "{\"path\":\"README.md\"}" }),
      event("tool_result", { step: 1, tool: "repo_read_file", callId: "c1", ok: true, preview: "# Projekt", durationMs: 300 }),
      event("thinking", { step: 2 }),
      event("model_result", { step: 2, model: "anthropic/claude-x" }, { tokensIn: 1200, tokensOut: 20, costUsd: 0.005 }),
      event("message", { text: "Die README beschreibt das Projekt." }),
    ]);
    expect(entries.map((entry) => entry.kind)).toEqual(["user", "step", "text", "tool", "step", "text"]);
    expect(entries[1]).toMatchObject({ kind: "step", step: 1, local: false, tokensIn: 1000, tokensOut: 50, cacheReadTokens: 800, done: true });
    expect(entries[3]).toMatchObject({ kind: "tool", tool: "repo_read_file", state: "ok", result: "# Projekt", durationMs: 300 });
    expect(entries[5]).toMatchObject({ kind: "text", final: true });
    expect(totals).toMatchObject({ tokensIn: 2200, tokensOut: 70, steps: 2, tools: 1 });
    expect(totals.costUsd).toBeCloseTo(0.015);
  });

  it("shows the coder on a node the same way, marked local, with a note for its result", () => {
    const { entries, totals } = buildTranscript([
      event("local_implementation", { phase: "started", branch: "agent/readme" }),
      event("coder_step", { kind: "text", step: 1, text: "Ich ändere die README." }),
      event("coder_step", { kind: "tool_call", step: 1, callId: "u1", tool: "Edit", args: "{}" }),
      event("coder_step", { kind: "tool_result", step: 1, callId: "u1", ok: false, preview: "Datei fehlt" }),
      event("coder_step", { kind: "usage", step: 1, model: "claude-x", cacheReadTokens: 0 }, { tokensIn: 500, tokensOut: 30 }),
      event("coder_step", { kind: "result", step: 1, ok: true, turns: 1, durationMs: 4_000, notionalUsd: 0.12 }),
    ]);
    expect(entries.map((entry) => entry.kind)).toEqual(["note", "step", "text", "tool", "note"]);
    expect(entries[1]).toMatchObject({ kind: "step", local: true, model: "claude-x", tokensIn: 500, done: true });
    expect(entries[3]).toMatchObject({ kind: "tool", tool: "Edit", state: "failed", result: "Datei fehlt" });
    expect(entries[4]).toMatchObject({ kind: "note", text: expect.stringContaining("0.12 $") });
    expect(totals).toMatchObject({ tokensIn: 500, tokensOut: 30, costUsd: 0 });
  });

  it("marks a tool that waits for approval", () => {
    const { entries } = buildTranscript([
      event("tool_call", { step: 1, tool: "repo_commit_files", callId: "c", args: "{}" }),
      event("approval_requested", { tool: "repo_commit_files", summary: "Commit auf dev" }),
    ]);
    expect(entries[0]).toMatchObject({ kind: "tool", state: "approval" });
    expect(entries[1]).toMatchObject({ kind: "note", text: "Wartet auf deine Freigabe: Commit auf dev" });
  });

  it("writes large token counts compactly", () => {
    expect(compactTokens(950)).toBe("950");
    expect(compactTokens(1_250)).toBe("1,3k");
    expect(compactTokens(48_000)).toBe("48k");
    expect(compactTokens(2_400_000)).toBe("2,4 Mio.");
  });
});

describe("the work behind each answer", () => {
  it("folds the steps of a run under the answer they led to, keyed by when it was written", () => {
    const { entries } = buildTranscript([
      event("user_message", { text: "Lies die README" }),
      event("thinking", { step: 1 }),
      event("model_result", { step: 1, model: "m" }, { tokensIn: 100, tokensOut: 10 }),
      event("tool_call", { step: 1, tool: "repo_read_file", callId: "c1", args: "{}" }),
      event("tool_result", { step: 1, tool: "repo_read_file", callId: "c1", ok: false, preview: "fehlt" }),
      event("message", { text: "Die README fehlt." }),
      event("user_message", { text: "Dann leg sie an" }),
      event("thinking", { step: 1 }),
      event("model_result", { step: 1, model: "m" }, { tokensIn: 50, tokensOut: 5 }),
    ]);
    const answer = entries.find((entry) => entry.kind === "text" && entry.final);
    const { byAnswer, trailing } = workOfAnswers(entries);
    const work = byAnswer.get(answer?.kind === "text" ? (answer.at ?? -1) : -1) ?? [];
    expect(work.map((entry) => entry.kind)).toEqual(["step", "tool"]);
    expect(summarize(work)).toMatchObject({ steps: 1, tools: 1, failed: 1, tokens: 110 });
    expect(trailing.map((entry) => entry.kind)).toEqual(["step"]);
  });

  it("keeps a run that ended without an answer in front of the next one, marked", () => {
    const { entries } = buildTranscript([
      event("user_message", { text: "A" }),
      event("thinking", { step: 1 }),
      event("user_message", { text: "B" }),
      event("message", { text: "Antwort auf B" }),
    ]);
    const [work] = [...workOfAnswers(entries).byAnswer.values()];
    expect(work?.map((entry) => entry.kind)).toEqual(["step", "note"]);
  });
});
