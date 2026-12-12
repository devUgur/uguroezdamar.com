import { describe, expect, it } from "vitest";
import { describeApproval } from "../apps/api/src/approvals.ts";
import type { ChatMessage } from "../apps/api/src/models/port.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { announcesUndoneWork, type LoopDeps, type LoopEvent, type ModelTurn, runAgentLoop } from "../apps/api/src/runtime/loop.ts";
import type { Tool, ToolContext } from "../apps/api/src/tools/port.ts";
import { decide } from "../apps/api/src/policy/engine.ts";
import type { AutonomyLevel } from "../apps/api/src/policy/catalog.ts";

/** Smoke test of the agent core: user → tool call → result → answer, with every step as an event. */
function harness(turns: ModelTurn[], overrides: Partial<LoopDeps> = {}) {
  const messages: ChatMessage[] = [{ role: "user", content: "Lies AGENTS.md" }];
  const events: LoopEvent[] = [];
  const deltas: string[] = [];
  const budget = new SubrequestBudget(40);
  const readFile: Tool = {
    spec: { name: "repo_read_file", description: "liest", parameters: { type: "object", properties: {} } },
    async run(args, context) {
      context.budget.take();
      return { path: args.path, content: "# Arbeitsregeln" };
    },
  };
  const commit: Tool = { ...readFile, requiresApproval: true, requiresProject: true, spec: { ...readFile.spec, name: "repo_commit_files" } };
  let call = 0;
  const level: { current: AutonomyLevel } = { current: "manual" };
  const deps: LoopDeps = {
    system: { role: "system", content: "Du bist der Chef-Agent." },
    history: { recent: () => [...messages], append: (message) => messages.push(message) },
    async model(_request, onDelta) {
      budget.take();
      const turn = turns[call++];
      if (!turn) throw new Error("no more turns");
      if (turn.message.content) onDelta(turn.message.content);
      return turn;
    },
    tools: [readFile, commit],
    context: { agentId: "chef", projectId: "p", repo: "o/r", budget } as unknown as ToolContext,
    budget,
    // The real policy engine at the level the test chooses (default manual: every write waits for Ugur).
    policy: async (tool, args) =>
      decide({ tool: tool.spec.name, args, writes: Boolean(tool.requiresApproval), needsProject: Boolean(tool.requiresProject), repo: deps.context.repo, level: level.current }),
    requestApproval: async (tool, args) => ({ approvalId: "a-1", description: describeApproval(tool, args) }),
    emit: async (event) => void events.push(event),
    delta: (_step, text) => void deltas.push(text),
    stepsDone: 0,
    maxSteps: 24,
    ...overrides,
  };
  return { deps, messages, events, deltas, budget, level };
}

const usage = { inputTokens: 10, outputTokens: 5 };
const toolTurn = (name: string, args: object): ModelTurn => ({
  message: { role: "assistant", content: null, toolCalls: [{ id: "c1", name, arguments: JSON.stringify(args) }] },
  usage,
  costUsd: 0,
  model: "fake/model",
  attempts: ["fake/model: ok"],
});
const answer = (text: string): ModelTurn => ({ message: { role: "assistant", content: text }, usage, costUsd: 0, model: "fake/model", attempts: [] });

describe("platform agent loop", () => {
  it("runs user → tool → result → answer and logs each step", async () => {
    const { deps, messages, events, deltas } = harness([toolTurn("repo_read_file", { path: "AGENTS.md" }), answer("Die Regeln sind …")]);
    const outcome = await runAgentLoop(deps);

    expect(outcome).toEqual({ kind: "done", reply: "Die Regeln sind …", steps: 2 });
    expect(events.map((event) => event.type)).toEqual([
      "thinking", "model_result", "tool_call", "tool_result", "thinking", "model_result", "message",
    ]);
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(messages[2]?.content).toContain("# Arbeitsregeln");
    expect(deltas.join("")).toBe("Die Regeln sind …");
  });

  it("only proposes actions with outside effect and marks protected paths", async () => {
    const files = [{ path: ".github/workflows/ci.yml", content: "x" }];
    const { deps, events } = harness([toolTurn("repo_commit_files", { branch: "agent/x", message: "m", files }), answer("Wartet auf Freigabe.")]);
    await runAgentLoop(deps);

    const requested = events.find((event) => event.type === "approval_requested");
    expect(requested?.data).toMatchObject({ approvalId: "a-1", risk: "security" });
    expect(events.some((event) => event.type === "tool_result")).toBe(false);
  });

  it("commits on an agent branch without asking when the project allows it, and says so", async () => {
    const files = [{ path: "src/a.ts", content: "x" }];
    const { deps, events, level } = harness([toolTurn("repo_commit_files", { branch: "agent/x", message: "m", files }), answer("Committet.")]);
    level.current = "balanced";
    await runAgentLoop(deps);

    expect(events.some((event) => event.type === "approval_requested")).toBe(false);
    expect(events.find((event) => event.type === "policy_allowed")?.data).toMatchObject({ tool: "repo_commit_files", policy: { class: "branch", level: "balanced" } });
    expect(events.find((event) => event.type === "tool_result")?.data).toMatchObject({ ok: true });
  });

  it("still asks for a workflow file at the highest autonomy", async () => {
    const files = [{ path: ".github/workflows/ci.yml", content: "x" }];
    const { deps, events, level } = harness([toolTurn("repo_commit_files", { branch: "agent/x", message: "m", files }), answer("Wartet.")]);
    level.current = "max";
    await runAgentLoop(deps);
    expect(events.find((event) => event.type === "approval_requested")?.data).toMatchObject({ policy: { class: "pipeline", level: "max" } });
  });

  it("refuses writing on the company level before asking for an approval", async () => {
    const files = [{ path: "README.md", content: "x" }];
    const { deps, events, messages } = harness([toolTurn("repo_commit_files", { branch: "agent/x", message: "m", files }), answer("Geht nur im Projekt.")]);
    deps.context = { ...deps.context, projectId: "", repo: "" };
    await runAgentLoop(deps);

    expect(events.some((event) => event.type === "approval_requested")).toBe(false);
    expect(events.find((event) => event.type === "tool_result")?.data).toMatchObject({ tool: "repo_commit_files", ok: false });
    expect(messages.find((message) => message.role === "tool")?.content).toContain("Firmenebene");
  });

  it("pauses before the subrequest budget runs out instead of failing", async () => {
    const { deps, budget } = harness([toolTurn("repo_read_file", { path: "a" }), answer("fertig")]);
    budget.take(36); // 4 left: below what a step needs
    expect(await runAgentLoop(deps)).toEqual({ kind: "paused", steps: 0 });
  });

  it("continues a run from the steps of earlier stages and stops at the step limit", async () => {
    const { deps } = harness([toolTurn("repo_read_file", { path: "a" })], { stepsDone: 23, maxSteps: 24 });
    expect(await runAgentLoop(deps)).toMatchObject({ kind: "step_limit", steps: 24 });
  });

  it("lets the last round answer in text instead of stopping empty-handed", async () => {
    const requests: { messages: ChatMessage[]; toolChoice?: string }[] = [];
    const { deps, messages } = harness([toolTurn("repo_read_file", { path: "a" }), toolTurn("repo_read_file", { path: "b" }), answer("Entwurf: …")], { maxSteps: 3 });
    const model = deps.model;
    deps.model = async (request, onDelta) => {
      requests.push({ messages: request.messages, toolChoice: request.toolChoice });
      return model(request, onDelta);
    };
    expect(await runAgentLoop(deps)).toEqual({ kind: "done", reply: "Entwurf: …", steps: 3 });
    expect(requests.map((request) => request.toolChoice)).toEqual([undefined, undefined, "none"]);
    expect(requests[2]?.messages.at(-1)?.content).toContain("Letzte Runde");
    // The reminder steers only that call; the chat keeps no message Ugur did not write.
    expect(messages.some((message) => message.role === "user" && message.content?.includes("Letzte Runde"))).toBe(false);
  });

  it("runs no tool in the last round even when the provider ignores the ban", async () => {
    const { deps, messages, events } = harness([toolTurn("repo_read_file", { path: "a" })], { maxSteps: 1 });
    expect(await runAgentLoop(deps)).toMatchObject({ kind: "step_limit", steps: 1 });
    expect(events.some((event) => event.type === "tool_call")).toBe(false);
    // Every call has its result, so the conversation can go on.
    expect(messages.at(-1)).toMatchObject({ role: "tool", toolCallId: "c1" });
  });

  it("refuses a call repeated with the same arguments and wraps the run up when it keeps repeating", async () => {
    const same = () => toolTurn("repo_read_file", { path: "AGENTS.md" });
    const choices: (string | undefined)[] = [];
    let runs = 0;
    const { deps, messages } = harness([same(), same(), same(), same(), same(), answer("Ergebnis aus dem Gelesenen.")]);
    deps.tools = deps.tools.map((tool) => (tool.spec.name === "repo_read_file" ? { ...tool, run: async () => ((runs += 1), { content: "x" }) } : tool));
    const model = deps.model;
    deps.model = async (request, onDelta) => {
      choices.push(request.toolChoice);
      return model(request, onDelta);
    };
    expect(await runAgentLoop(deps)).toMatchObject({ kind: "done", reply: "Ergebnis aus dem Gelesenen.", steps: 6 });
    expect(runs).toBe(2);
    expect(messages.filter((message) => message.role === "tool" && message.content?.includes("schon mehrmals")).length).toBe(3);
    expect(choices).toEqual([undefined, undefined, undefined, undefined, undefined, "none"]);
  });

  it("tells the model when different calls end on the same error, and wraps the run up when they keep doing so (H7)", async () => {
    const miss = (path: string) => toolTurn("repo_read_file", { path });
    const choices: (string | undefined)[] = [];
    const { deps, messages } = harness([miss("a"), miss("b"), miss("c"), miss("d"), miss("e"), answer("Die Datei gibt es nicht; offen bleibt, wo die Regeln stehen.")]);
    deps.tools = deps.tools.map((tool) => (tool.spec.name === "repo_read_file" ? { ...tool, run: async () => { throw new Error("GitHub: nicht gefunden"); } } : tool));
    const model = deps.model;
    deps.model = async (request, onDelta) => {
      choices.push(request.toolChoice);
      return model(request, onDelta);
    };
    expect(await runAgentLoop(deps)).toMatchObject({ kind: "done", steps: 6 });
    const results = messages.filter((message) => message.role === "tool").map((message) => message.content ?? "");
    expect(results.slice(0, 2).every((text) => !text.includes("Dieser Weg führt nicht weiter"))).toBe(true);
    expect(results.slice(2).every((text) => text.includes("Dieser Weg führt nicht weiter") && text.includes("GitHub: nicht gefunden"))).toBe(true);
    expect(choices).toEqual([undefined, undefined, undefined, undefined, undefined, "none"]);
  });

  it("does not count errors that a result or another error interrupts", async () => {
    let n = 0;
    const { deps, messages } = harness([toolTurn("repo_read_file", { path: "a" }), toolTurn("repo_read_file", { path: "b" }), toolTurn("repo_read_file", { path: "c" }), toolTurn("repo_read_file", { path: "d" }), answer("Fertig.")]);
    deps.tools = deps.tools.map((tool) => (tool.spec.name === "repo_read_file" ? { ...tool, run: async () => { if ((n += 1) === 3) return { content: "x" }; throw new Error("GitHub: nicht gefunden"); } } : tool));
    expect(await runAgentLoop(deps)).toMatchObject({ kind: "done", reply: "Fertig." });
    expect(messages.some((message) => message.role === "tool" && message.content?.includes("Dieser Weg führt nicht weiter"))).toBe(false);
  });

  it("sends a reminder when a turn only announces work, without storing it as a chat message", async () => {
    const requests: ChatMessage[][] = [];
    const { deps, messages, events } = harness([
      answer("Die README hilft nicht. Ich werde den Inhalt von AGENTS.md lesen."),
      toolTurn("repo_read_file", { path: "AGENTS.md" }),
      answer("Die Regeln sind …"),
    ]);
    const model = deps.model;
    deps.model = async (request, onDelta) => {
      requests.push(request.messages);
      return model(request, onDelta);
    };
    const outcome = await runAgentLoop(deps);

    expect(outcome).toMatchObject({ kind: "done", reply: "Die Regeln sind …" });
    expect(requests[1]?.at(-1)?.content).toContain("kein Werkzeug aufgerufen");
    expect(requests[2]?.some((message) => message.content?.includes("kein Werkzeug aufgerufen"))).toBe(false);
    expect(messages.some((message) => message.role === "user" && message.content?.includes("kein Werkzeug aufgerufen"))).toBe(false);
    expect(events.filter((event) => event.type === "message")).toHaveLength(1);
  });

  it("hands over what the owner said into the run before the next step, instead of the reminder", async () => {
    const requests: ChatMessage[][] = [];
    const asked: number[] = [];
    const { deps, messages } = harness([answer("Die README hilft nicht. Ich werde den Inhalt von AGENTS.md lesen."), answer("Ach so, dann lasse ich das.")]);
    const model = deps.model;
    deps.model = async (request, onDelta) => {
      requests.push(request.messages);
      return model(request, onDelta);
    };
    deps.interjection = async () => {
      asked.push(requests.length);
      return requests.length === 1 ? { role: "user", content: "[Hinweis] Ugur hat hineingesprochen." } : null;
    };
    expect(await runAgentLoop(deps)).toMatchObject({ kind: "done", reply: "Ach so, dann lasse ich das." });

    // Asked before every model call; the note is the last thing the model reads, and it is not stored.
    expect(asked).toEqual([0, 1]);
    expect(requests[0]?.some((message) => message.content?.includes("[Hinweis]"))).toBe(false);
    expect(requests[1]?.at(-1)?.content).toBe("[Hinweis] Ugur hat hineingesprochen.");
    expect(requests[1]?.some((message) => message.content?.includes("kein Werkzeug aufgerufen"))).toBe(false);
    expect(messages.some((message) => message.content?.includes("[Hinweis]"))).toBe(false);
  });

  it("asks for no approval when what the call wants is already there", async () => {
    const pull: Tool = {
      requiresApproval: true,
      requiresProject: true,
      spec: { name: "repo_open_pull_request", description: "", parameters: { type: "object", properties: {} } },
      already: async () => ({ number: 10, existing: true }),
      run: async () => {
        throw new Error("must not run");
      },
    };
    const call = [toolTurn("repo_open_pull_request", { branch: "agent/x" }), answer("PR 10 ist offen.")];
    const open = harness(call, { tools: [pull] });
    await runAgentLoop(open.deps);
    expect(open.events.some((event) => event.type === "approval_requested")).toBe(false);
    expect(open.events.find((event) => event.type === "tool_result")?.data).toMatchObject({ ok: true });

    // Not there, or not to be found out: the ordinary way, with its approval.
    const unknown = harness(call, { tools: [{ ...pull, already: async () => Promise.reject(new Error("GitHub weg")) }] });
    await runAgentLoop(unknown.deps);
    expect(unknown.events.some((event) => event.type === "approval_requested")).toBe(true);
  });

  it("asks for no approval of a call that cannot work yet, and says what is missing", async () => {
    const pull: Tool = {
      requiresApproval: true,
      requiresProject: true,
      spec: { name: "repo_open_pull_request", description: "", parameters: { type: "object", properties: {} } },
      blocked: async () => "Den Branch gibt es nicht. Er entsteht erst mit dem ersten Commit.",
      run: async () => {
        throw new Error("must not run");
      },
    };
    const call = [toolTurn("repo_open_pull_request", { branch: "agent/x" }), answer("Erst committen.")];
    const missing = harness(call, { tools: [pull] });
    await runAgentLoop(missing.deps);
    expect(missing.events.some((event) => event.type === "approval_requested")).toBe(false);
    expect(missing.events.find((event) => event.type === "tool_result")?.data).toMatchObject({ ok: false, preview: expect.stringContaining("ersten Commit") });

    // Not to be found out: the ordinary way, with its approval.
    const unknown = harness(call, { tools: [{ ...pull, blocked: async () => Promise.reject(new Error("GitHub weg")) }] });
    await runAgentLoop(unknown.deps);
    expect(unknown.events.some((event) => event.type === "approval_requested")).toBe(true);
  });

  it("reminds at most twice, then accepts the answer", async () => {
    const { deps } = harness([answer("Ich werde lesen."), answer("Ich werde lesen."), answer("Ich werde lesen."), answer("zu viel")]);
    expect(await runAgentLoop(deps)).toMatchObject({ kind: "done", reply: "Ich werde lesen.", steps: 3 });
  });

  it("does not mistake questions or finished answers for announcements", () => {
    expect(announcesUndoneWork("Soll ich die Datei lesen?")).toBe(false);
    expect(announcesUndoneWork("Das Repository enthält apps und packages. Es ist ein Monorepo.")).toBe(false);
    expect(announcesUndoneWork("Die README ist leer. Ich werde nun AGENTS.md lesen.")).toBe(true);
  });
});
