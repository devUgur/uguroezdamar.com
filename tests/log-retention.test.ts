import { describe, expect, it } from "vitest";
import { recordedAttempts } from "../apps/api/src/models/router.ts";
import { redact, REDACTED, redactSecrets, withoutSecrets } from "../apps/api/src/redact.ts";
import { purgeOldLogs } from "../apps/api/src/retention.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { type LoopEvent, type ModelTurn, runAgentLoop } from "../apps/api/src/runtime/loop.ts";
import { commitProblem } from "../apps/api/src/tools/github.ts";
import type { Tool, ToolContext } from "../apps/api/src/tools/port.ts";
import { redactOutput } from "../tooling/cli/src/commands/node-job.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** Efficiency plan E19: what the logs keep, how long, and that no credential gets into them or to a model. */
const DAY = 86_400_000;
const NOW = Date.parse("2027-06-01T12:00:00Z");
// Put together here, so no scanner takes the test for a leak.
const KEYS = {
  github: `ghp_${"a1B2".repeat(9)}`,
  pat: `github_pat_${"a1B2".repeat(9)}`,
  openai: `sk-proj-${"a1B2".repeat(9)}`,
  jwt: `eyJ${"a1B2".repeat(5)}.${"c3D4".repeat(5)}.${"e5F6".repeat(5)}`,
  aws: `AKIA${"A1B2".repeat(4)}`,
  google: `AIza${"a1B2c".repeat(7)}`,
  slack: `xoxb-${"1234".repeat(5)}`,
  pem: ["-----BEGIN RSA PRIVATE KEY-----", "MIIabc1", "-----END RSA PRIVATE KEY-----"].join("\n"),
};

describe("credentials in what a tool returns", () => {
  it("removes every known shape, in the cloud and on a machine alike", () => {
    for (const [name, key] of Object.entries(KEYS)) {
      expect(redactSecrets(`vor ${key} nach`), name).toBe(`vor ${REDACTED} nach`);
      expect(redactOutput(`vor ${key} nach`), name).toBe(`vor ${REDACTED} nach`);
    }
    expect(redact(`authorization: Bearer ${"abcd".repeat(6)} https://u:p@host/x`)).toBe(`authorization: ${REDACTED} https://${REDACTED}@host/x`);
  });

  it("leaves code a model writes back as it is", () => {
    for (const text of ['className="sk-loading-spinner-container-wide"', "postgres://user:password@localhost:5432/db", "Basic authentication/authorization", "Bearer ${token}"]) expect(redactSecrets(text)).toBe(text);
    expect(withoutSecrets({ a: [KEYS.github, 3, null], b: { c: KEYS.pem } })).toEqual({ a: [REDACTED, 3, null], b: { c: REDACTED } });
  });

  it("reaches neither the model nor the events", async () => {
    const events: LoopEvent[] = [];
    const history: unknown[] = [];
    const usage = { inputTokens: 1, outputTokens: 1 };
    const turns: ModelTurn[] = [
      { message: { role: "assistant", content: null, toolCalls: [{ id: "c1", name: "probe", arguments: JSON.stringify({ note: KEYS.openai }) }] }, usage, costUsd: 0, model: "fake/model", attempts: ["x: übersprungen"] },
      { message: { role: "assistant", content: "Fertig." }, usage, costUsd: 0, model: "fake/model", attempts: [] },
    ];
    const probe = { spec: { name: "probe", description: "", parameters: { type: "object", properties: {} } }, run: async () => ({ content: `TOKEN=${KEYS.github}` }) } as unknown as Tool;
    await runAgentLoop({
      system: { role: "system", content: "" },
      history: { recent: () => [], append: (message) => void history.push(message) },
      model: async () => turns.shift()!,
      tools: [probe],
      context: {} as ToolContext,
      budget: new SubrequestBudget(),
      policy: async () => ({ decision: "allow", class: "read", level: "max", reason: "", detail: "", policyVersion: "1" }) as never,
      requestApproval: async () => { throw new Error("no"); },
      emit: async (event) => void events.push(event),
      delta: () => undefined,
      stepsDone: 0,
      maxSteps: 4,
    } as Parameters<typeof runAgentLoop>[0]);
    const results = JSON.stringify(history.filter((message) => (message as { role: string }).role === "tool"));
    expect(results).toContain(`TOKEN=${REDACTED}`);
    expect(results).not.toContain(KEYS.github);
    expect(JSON.stringify(events)).not.toContain(KEYS.github);
    expect(JSON.stringify(events)).not.toContain(KEYS.openai);
    // Why other models were left out stands in the ledger of the calls, once.
    expect(events.find((event) => event.type === "model_result")!.data).not.toHaveProperty("attempts");
  });

  it("is never committed, and neither is the placeholder", () => {
    const commit = (file: object) => commitProblem({ message: "m", files: [{ path: "a.ts", ...file }] });
    expect(commit({ content: `const key = "${KEYS.github}"` })).toMatch(/enthält einen Zugang/);
    expect(commit({ content: `const key = "${REDACTED}"` })).toMatch(/Platzhalter des Filters/);
    expect(commit({ edits: [{ old: "x", new: REDACTED }] })).toMatch(/Änderung 1: new enthält/);
    // Code of the filter itself names the word.
    expect(commit({ edits: [{ old: `a ${REDACTED}`, new: `b ${REDACTED}` }] })).toBeNull();
    expect(commit({ content: "const a = 1;" })).toBeNull();
  });
});

describe("the attempts of a call", () => {
  it("are kept short, with the model that answered last", () => {
    const left = Array.from({ length: 350 }, (_, index) => `openrouter/m${index}: kostenpflichtig (Free-Modus)`);
    const kept = recordedAttempts([...left, "groq/x: Kontext zu klein (3 Tsd. Tokens)", "a/b: timeout", "c/d: ok"]);
    expect(kept).toEqual(["350 Modelle kostenpflichtig (z. B. openrouter/m0, openrouter/m1, openrouter/m2)", "groq/x: Kontext zu klein (3 Tsd. Tokens)", "a/b: timeout", "c/d: ok"]);
  });
});

describe("log retention", () => {
  async function setup() {
    const h = apiHarness();
    const add = (sql: string, ...values: unknown[]) => h.db.prepare(sql).bind(...values).run();
    await add("INSERT INTO tasks (id, tenant_id, title, status, kind) VALUES ('open', 'owner', 'offen', 'qa', 'task'), ('done', 'owner', 'fertig', 'done', 'task')");
    for (const task of ["open", "done"]) await add("INSERT INTO runs (id, tenant_id, agent_id, task_id, kind, started_at) VALUES (?, 'owner', 'developer', ?, 'task', 1)", `run-${task}`, task);
    const event = (type: string, days: number) => add("INSERT INTO events (tenant_id, type, data, ts) VALUES ('owner', ?, '{}', ?)", type, NOW - days * DAY);
    const call = (task: string, days: number) => Promise.all([
      add("INSERT INTO tool_calls (tenant_id, run_id, tool, ok, ts) VALUES ('owner', ?, 'probe', 1, ?)", `run-${task}`, NOW - days * DAY),
      add("INSERT INTO model_calls (tenant_id, run_id, task_id, provider, model, status, ts) VALUES ('owner', ?, ?, 'p', 'm', 'ok', ?)", `run-${task}`, task, NOW - days * DAY),
    ]);
    const thread = async (id: string, status: string, stepDays: number, lastDays: number) => {
      const at = Math.floor((NOW - stepDays * DAY) / 1000);
      await add("INSERT INTO tasks (id, tenant_id, title, status, kind) VALUES (?, 'owner', 'x', 'done', 'task')", `${id}-task`);
      await add("INSERT INTO workflow_runs (id, tenant_id, task_id, kind, status, step, started_by, updated_at) VALUES (?, 'owner', ?, 'delivery', ?, 'implement', 'test', ?)", `wf-${id}`, `${id}-task`, status, at);
      await add("INSERT INTO workflow_steps (id, tenant_id, run_id, step, agent_id, thread_id, status, started_at) VALUES (?, 'owner', ?, 'implement', 'developer', ?, 'done', ?)", `s-${id}`, `wf-${id}`, id, at);
      for (const [index, days] of [stepDays, lastDays].entries()) await add("INSERT INTO thread_messages (thread_key, id, tenant_id, role, content, ts) VALUES (?, ?, 'owner', 'user', 'x', ?)", `thread:${id}`, index + 1, NOW - days * DAY);
    };
    const count = async (table: string, where = "1 = 1") => Number((await h.db.one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`))!.n);
    return { ...h, event, call, thread, count };
  }

  it("drops the steps of old runs and keeps what was said and decided", async () => {
    const h = await setup();
    for (const type of ["tool_result", "coder_step", "user_message", "message", "approval_decided"]) await h.event(type, 100);
    await h.event("tool_result", 80);
    expect(await purgeOldLogs(h.env, NOW)).toBe(2);
    expect((await h.db.rows<{ type: string }>("SELECT type FROM events ORDER BY id")).map((row) => row.type)).toEqual(["user_message", "message", "approval_decided", "tool_result"]);
    // Once a day; the next day the young one is due after its time.
    await h.event("thinking", 200);
    expect(await purgeOldLogs(h.env, NOW + 1_000)).toBe(0);
    expect(await purgeOldLogs(h.env, NOW + 11 * DAY)).toBe(2);
  });

  it("keeps the calls of a ticket that is not done", async () => {
    const h = await setup();
    await h.call("open", 200);
    await h.call("done", 200);
    await h.call("done", 170);
    expect(await purgeOldLogs(h.env, NOW)).toBe(2);
    for (const table of ["tool_calls", "model_calls"]) {
      expect(await h.count(table, "run_id = 'run-open'")).toBe(1);
      expect(await h.count(table, "run_id = 'run-done'")).toBe(1);
    }
    expect(await h.count("runs")).toBe(2);
  });

  it("clears the conversation of an ended step, unless somebody wrote in it since or it still runs", async () => {
    const h = await setup();
    await h.thread("old", "done", 200, 199);
    await h.thread("talked", "done", 200, 5);
    await h.thread("waiting", "waiting_owner", 200, 199);
    await h.thread("young", "done", 20, 19);
    await h.db.prepare("INSERT INTO thread_messages (thread_key, id, tenant_id, role, content, ts) VALUES ('thread:chat', 1, 'owner', 'user', 'x', 1)").run();
    expect(await purgeOldLogs(h.env, NOW)).toBe(2);
    const left = (await h.db.rows<{ thread_key: string }>("SELECT DISTINCT thread_key FROM thread_messages ORDER BY thread_key")).map((row) => row.thread_key);
    expect(left).toEqual(["thread:chat", "thread:talked", "thread:waiting", "thread:young"]);
  });

  it("works off a large backlog over several calls of one day", async () => {
    const h = await setup();
    const rows = 6_200;
    for (let start = 0; start < rows; start += 100) {
      const part = Array.from({ length: Math.min(100, rows - start) }, () => `('owner', 'thinking', ${NOW - 100 * DAY})`);
      await h.db.exec(`INSERT INTO events (tenant_id, type, ts) VALUES ${part.join(", ")}`);
    }
    expect(await purgeOldLogs(h.env, NOW)).toBe(5_000);
    expect(await purgeOldLogs(h.env, NOW)).toBe(1_200);
    expect(await h.count("events")).toBe(0);
  });

  it("says on the data page what goes and when", async () => {
    const h = await setup();
    const body = (await h.request("/api/data", { headers: { "x-portal-scopes": "data:read" } })).body as { groups: { tables: { name: string; kept: { days: number } | null }[] }[] };
    const tables = body.groups.flatMap((group) => group.tables);
    expect(tables.find((table) => table.name === "events")!.kept).toEqual({ days: 90, what: "Zwischenschritte" });
    expect(tables.find((table) => table.name === "tasks")!.kept).toBeNull();
  });
});
