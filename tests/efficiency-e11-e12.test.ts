import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { emit } from "../apps/api/src/events.ts";
import { tierAbove } from "../apps/api/src/intelligence/task-intelligence.ts";
import type { ChatMessage } from "../apps/api/src/models/port.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { LIVE_TOOL_RESULTS, SETTLE_BLOCK, SETTLED_CHARS, settleOldResults } from "../apps/api/src/runtime/context.ts";
import { RUN_COST_USD, RUN_INPUT_TOKENS, runLimitReason } from "../apps/api/src/runtime/limits.ts";
import { type ModelTurn, runAgentLoop } from "../apps/api/src/runtime/loop.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { startRun } from "../apps/api/src/usage/ledger.ts";
import { linkOrder, ordersOfThread, orderTrail, withOrders } from "../apps/api/src/work/order.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Efficiency plan E11 and E12. E11: every step sends the whole run again, so old tool results were paid for at each
 * later step, and nothing ended a run that had read a million tokens. E12: one id from the owner's sentence to the
 * merge.
 */
describe("old tool results of a run settle (E11)", () => {
  const long = "x".repeat(5_000);
  const run = (results: number): ChatMessage[] => Array.from({ length: results }, (_, index) => [
    { role: "assistant" as const, content: null, toolCalls: [{ id: `c${index}`, name: "repo_read_file", arguments: `{"path":"f${index}.ts"}` }] },
    { role: "tool" as const, toolCallId: `c${index}`, content: index === 1 ? "kurz" : `${index}:${long}` },
  ]).flat();
  const sizes = (messages: ChatMessage[]) => messages.filter((message) => message.role === "tool").map((message) => (message.content ?? "").length);

  it("keeps a short run whole and settles in blocks, so the prefix changes rarely", () => {
    const short = run(LIVE_TOOL_RESULTS + SETTLE_BLOCK - 1);
    expect(settleOldResults(short)).toBe(short);

    const settled = settleOldResults(run(LIVE_TOOL_RESULTS + SETTLE_BLOCK));
    const lengths = sizes(settled);
    expect(lengths.filter((length) => length > SETTLED_CHARS + 400)).toHaveLength(LIVE_TOOL_RESULTS);
    // A short result stays as it is, and calls and their order are untouched.
    expect(lengths[1]).toBe(4);
    expect(settled.map((message) => message.role)).toEqual(run(LIVE_TOOL_RESULTS + SETTLE_BLOCK).map((message) => message.role));
    const first = settled.find((message) => message.role === "tool")!.content!;
    expect(first).toContain("Älteres Ergebnis von repo_read_file");
    expect(first).toContain("5002 Zeichen im Original");
    expect(first).toContain("lies ihn erneut");

    // Up to the next block nothing more settles: the settled prefix is the same text again.
    const next = settleOldResults(run(LIVE_TOOL_RESULTS + SETTLE_BLOCK + SETTLE_BLOCK - 1));
    expect(sizes(next).slice(0, SETTLE_BLOCK)).toEqual(lengths.slice(0, SETTLE_BLOCK));
    expect(sizes(next).filter((length) => length <= SETTLED_CHARS + 400 && length > 4)).toHaveLength(SETTLE_BLOCK - 1);
  });
});

describe("the limit of one run (E11)", () => {
  it("names the limit that was reached, tokens before cost", () => {
    expect(runLimitReason({ tokensIn: RUN_INPUT_TOKENS - 1, costUsd: RUN_COST_USD - 0.01 })).toBeNull();
    expect(runLimitReason({ tokensIn: RUN_INPUT_TOKENS, costUsd: 0 })).toContain("Tokens gelesen");
    expect(runLimitReason({ tokensIn: 10, costUsd: RUN_COST_USD })).toContain("gekostet");
  });

  it("gives the run one last round without tools and tells the model why", async () => {
    const messages: ChatMessage[] = [{ role: "user", content: "Lies alles" }];
    const budget = new SubrequestBudget(40);
    const requests: { tools: number; last: string; choice?: string }[] = [];
    const usage = { inputTokens: 1, outputTokens: 1 };
    const read = (path: string): ModelTurn => ({ message: { role: "assistant", content: null, toolCalls: [{ id: path, name: "probe", arguments: JSON.stringify({ path }) }] }, usage, costUsd: 0, model: "fake/model", attempts: [] });
    const turns: ModelTurn[] = [read("a"), read("b"), { message: { role: "assistant", content: "Stand: a und b gelesen, c offen." }, usage, costUsd: 0, model: "fake/model", attempts: [] }];
    let asked = 0;
    const outcome = await runAgentLoop({
      system: { role: "system", content: "Entwickler" },
      history: { recent: () => [...messages], append: (message) => void messages.push(message) },
      model: async (request) => {
        const last = request.messages.at(-1)!;
        requests.push({ tools: request.tools.length, last: typeof last.content === "string" ? last.content : "", choice: request.toolChoice });
        return turns[requests.length - 1]!;
      },
      tools: [{ spec: { name: "probe", description: "liest", parameters: { type: "object", properties: {} } }, run: async () => ({ ok: true }) }],
      context: { agentId: "developer", budget } as unknown as ToolContext,
      budget,
      policy: async () => ({ decision: "allow", class: "read", level: "manual", reason: "", policyVersion: 1, detail: "" }) as never,
      requestApproval: async () => { throw new Error("no approval"); },
      emit: async () => undefined,
      delta: () => undefined,
      // Within its limits for two steps, over them before the third.
      overLimit: async () => (++asked >= 3 ? "Dieser Lauf hat 1.500 Tsd. Tokens gelesen." : null),
      stepsDone: 0,
      maxSteps: 12,
    });
    expect(outcome).toMatchObject({ kind: "done", reply: "Stand: a und b gelesen, c offen.", steps: 3 });
    expect(requests[2]).toMatchObject({ choice: "none" });
    expect(requests[2]!.last).toContain("1.500 Tsd. Tokens gelesen");
    expect(requests[2]!.last).toContain("Letzte Runde dieses Laufs");
    expect(requests[0]!.last).not.toContain("Letzte Runde");
  });

  it("raises a reworked ticket one class, and no further than the top", () => {
    expect(tierAbove("T1")).toBe("T2");
    expect(tierAbove("T4")).toBe("T4");
    expect(tierAbove(null)).toBe("T3");
    expect(tierAbove("unbekannt")).toBe("T3");
  });
});

describe("one id from the order to the merge (E12)", () => {
  it("ties runs, tickets below a ticket, workflows and pull requests to the owner's message", async () => {
    const { request, env, db } = apiHarness();
    const said = await emit(env, { tenantId: "owner", agentId: "chef", threadId: "t-1", projectId: "uguroezdamar", type: "user_message", data: { text: "Bau das Impressum in den Footer" } });
    expect(said.id).toBeGreaterThan(0);

    const epic = (await request("/api/tasks", { method: "POST", body: { title: "Footer", kind: "epic", projectId: "uguroezdamar" } })).body as { id: string; orderId: number | null };
    expect(epic.orderId).toBeNull();
    await linkOrder(db, "owner", epic.id, said.id);
    // A later order does not take a ticket over.
    await linkOrder(db, "owner", epic.id, said.id + 99);
    const ticket = (await request("/api/tasks", { method: "POST", body: { title: "Impressum verlinken", description: "Link im Footer", parentId: epic.id, projectId: "uguroezdamar" } })).body as { id: string; orderId: number | null };
    expect(ticket.orderId).toBe(said.id);
    const other = (await request("/api/tasks", { method: "POST", body: { title: "Etwas anderes", projectId: "uguroezdamar" } })).body as { id: string };

    await startRun(env, { id: "run-chat", tenantId: "owner", agentId: "chef", threadId: "t-1", kind: "chat", startedAt: 1, orderId: said.id });
    await startRun(env, { id: "run-task", tenantId: "owner", agentId: "developer", taskId: ticket.id, kind: "task", startedAt: 2, orderId: said.id });
    await startRun(env, { id: "run-else", tenantId: "owner", agentId: "developer", taskId: other.id, kind: "task", startedAt: 3 });
    await db.prepare("UPDATE runs SET tokens_in = 1000, tokens_out = 50, cost_usd = 0.25 WHERE id IN ('run-chat', 'run-task')").run();
    await db.prepare("INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wf-1', 'owner', ?, 'uguroezdamar', 'delivery', 'running', 'implement', 'test')").bind(ticket.id).run();
    await db.prepare("INSERT INTO work_links (id, tenant_id, task_id, project_id, kind, ref, action, source) VALUES ('l-1', 'owner', ?, 'uguroezdamar', 'pull_request', '42', 'ref', 'agent')").bind(ticket.id).run();
    await db.prepare("INSERT INTO pull_requests (tenant_id, project_id, number, title, state, url) VALUES ('owner', 'uguroezdamar', 42, 'Impressum', 'open', 'https://example.test/pull/42')").run();

    const trail = (await orderTrail(env, "owner", said.id))!;
    expect(trail.order).toMatchObject({ id: said.id, text: "Bau das Impressum in den Footer", threadId: "t-1" });
    expect(trail.runs.map((run) => run.id)).toEqual(["run-chat", "run-task"]);
    expect(trail.tasks.map((task) => task.title)).toEqual(["Footer", "Impressum verlinken"]);
    expect(trail.workflows).toEqual([{ id: "wf-1", taskId: ticket.id, kind: "delivery", status: "running", step: "implement", note: null }]);
    expect(trail.pullRequests).toEqual([{ taskId: ticket.id, projectId: "uguroezdamar", number: 42, state: "open", title: "Impressum", url: "https://example.test/pull/42" }]);
    expect(trail.totals).toEqual({ runs: 2, tokensIn: 2000, tokensOut: 100, costUsd: 0.5 });

    // Only the owner's own message is an order, and only in its tenant.
    const note = await emit(env, { tenantId: "owner", agentId: "chef", threadId: "t-1", type: "message", data: { text: "Läuft." }, runId: "run-chat" });
    expect(await orderTrail(env, "owner", note.id)).toBeNull();
    expect(await orderTrail(env, "fremd", said.id)).toBeNull();
    expect((await db.prepare("SELECT run_id FROM events WHERE id = ?").bind(note.id).first<{ run_id: string }>())?.run_id).toBe("run-chat");

    const read = await request(`/api/usage/orders/${said.id}`);
    expect(read.status).toBe(200);
    expect((read.body as { totals: { runs: number } }).totals.runs).toBe(2);
    expect((await request("/api/usage/orders/999999")).status).toBe(404);

    // The conversation marks the message that became work, with its numbers; a plain question stays without a line.
    const asked = await emit(env, { tenantId: "owner", agentId: "chef", threadId: "t-1", type: "user_message", data: { text: "Wie spät ist es?" } });
    await startRun(env, { id: "run-ask", tenantId: "owner", agentId: "chef", threadId: "t-1", kind: "chat", startedAt: 4, orderId: asked.id });
    const briefs = await ordersOfThread(env, "owner", "t-1");
    expect(briefs.map((brief) => [brief.text, brief.runs, brief.tasks, brief.pullRequests, brief.costUsd])).toEqual([["Bau das Impressum in den Footer", 2, 2, 1, 0.5], ["Wie spät ist es?", 1, 0, 0, 0]]);
    expect(await ordersOfThread(env, "fremd", "t-1")).toEqual([]);
    const marked = withOrders([{ role: "user", content: "Bau das Impressum in den Footer " }, { role: "assistant", content: "Läuft." }, { role: "user", content: "Wie spät ist es?" }], briefs);
    expect(marked.map((message) => message.order ?? null)).toEqual([{ id: said.id, runs: 2, tasks: 2, pullRequests: 1, costUsd: 0.5 }, null, null]);
  });
});
