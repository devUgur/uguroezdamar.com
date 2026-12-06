import { describe, expect, it } from "vitest";
import { commitProblem } from "../apps/api/src/tools/github.ts";
import { describeApproval } from "../apps/api/src/approvals.ts";
import type { ChatMessage } from "../apps/api/src/models/port.ts";
import { decide } from "../apps/api/src/policy/engine.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { type LoopDeps, type ModelTurn, runAgentLoop } from "../apps/api/src/runtime/loop.ts";
import type { Tool, ToolContext } from "../apps/api/src/tools/port.ts";

const usage = { inputTokens: 1, outputTokens: 1 };

/** Durchstich D0: an incomplete call goes back to the model; Ugur is never asked to approve it. */
describe("checking a tool call before its approval", () => {
  it("knows what a commit needs", () => {
    expect(commitProblem({ message: "x", files: [] })).toMatch(/Keine Dateien/);
    expect(commitProblem({ files: [{ path: "a", content: "1" }] })).toMatch(/Commit-Nachricht/);
    expect(commitProblem({ message: "x", files: [{ path: "a" }] })).toMatch(/content fehlt/);
    expect(commitProblem({ message: "x", files: [{ path: "a", delete: true }, { path: "b", content: "" }] })).toBeNull();
  });

  it("returns the problem to the model instead of requesting an approval", async () => {
    const approvals: string[] = [];
    const messages: ChatMessage[] = [{ role: "user", content: "Committe" }];
    const budget = new SubrequestBudget(40);
    const tool: Tool = {
      requiresApproval: true,
      requiresProject: true,
      spec: { name: "repo_commit_files", description: "", parameters: { type: "object", properties: {} } },
      check: commitProblem,
      run: async () => ({ ok: true }),
    };
    const turns: ModelTurn[] = [
      { message: { role: "assistant", content: null, toolCalls: [{ id: "c1", name: "repo_commit_files", arguments: JSON.stringify({ message: "m", files: [] }) }] }, usage, costUsd: 0, model: "fake/model", attempts: [] },
      { message: { role: "assistant", content: "Fertig." }, usage, costUsd: 0, model: "fake/model", attempts: [] },
    ];
    let call = 0;
    const deps: LoopDeps = {
      system: { role: "system", content: "" },
      history: { recent: () => [...messages], append: (message) => void messages.push(message) },
      model: async () => {
        budget.take();
        return turns[call++]!;
      },
      tools: [tool],
      context: { agentId: "developer", projectId: "p", repo: "o/r", budget } as unknown as ToolContext,
      budget,
      policy: async (candidate, args) => decide({ tool: candidate.spec.name, args, writes: true, needsProject: true, repo: "o/r", level: "manual" }),
      requestApproval: async (name, args) => (approvals.push(name), { approvalId: "a-1", description: describeApproval(name, args) }),
      emit: async () => undefined,
      delta: () => undefined,
      stepsDone: 0,
      maxSteps: 6,
    };
    await runAgentLoop(deps);
    expect(approvals).toEqual([]);
    expect(messages.find((message) => message.role === "tool")?.content).toMatch(/Keine Dateien/);
  });
});
