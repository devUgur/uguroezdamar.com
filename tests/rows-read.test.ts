import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { emit, recentEvents } from "../apps/api/src/events.ts";
import { runMaintenance } from "../apps/api/src/maintenance.ts";
import { teamTools } from "../apps/api/src/tools/team.ts";
import { spentToday } from "../apps/api/src/usage/daily.ts";
import { budgetBlock } from "../apps/api/src/work/limits.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { sqliteD1 } from "./_helpers/sqlite-d1.ts";

/**
 * D1 counts every row a query looks at, not the rows it returns (docs/operations/cloudflare-usage.md). What runs on every
 * refresh of the office or every step of an agent must find its rows by an index; a walk over all events or model calls
 * gets more expensive with every day. This test asks SQLite for the plan of the real statements. It runs on SQLite only.
 */
type Statement = { sql: string; params: unknown[] };

function recorder(extra: Record<string, unknown> = {}) {
  const db = sqliteD1();
  const seen: Statement[] = [];
  const prepare = (sql: string) => {
    const wrap = (params: unknown[]): unknown => {
      const statement = params.length ? db.prepare(sql).bind(...params) : db.prepare(sql);
      const noted = <T>(run: () => T) => (seen.push({ sql, params }), run());
      return {
        bind: (...next: unknown[]) => wrap(next),
        first: () => noted(() => statement.first()),
        all: () => noted(() => statement.all()),
        run: () => noted(() => statement.run()),
      };
    };
    return wrap([]);
  };
  const harness = apiHarness({
    DB: { prepare, batch: async (statements: { run(): Promise<unknown> }[]) => Promise.all(statements.map((statement) => statement.run())) },
    OFFICE: { get: () => ({ recordEvent: async () => undefined, configure: async (layout: unknown) => layout }) },
    ...extra,
  });
  return { ...harness, db, seen };
}

/** The names `events` and `model_calls` go by in a statement. */
function namesOf(sql: string): string[] {
  const names = [...sql.matchAll(/\b(?:FROM|JOIN)\s+(events|model_calls)\b(?:\s+(?:AS\s+)?([a-z]\w*)\b)?/g)];
  return names.map(([, table, alias]) => alias ?? table ?? "");
}

/** The lines of a statement's plan that walk all events or model calls, or all of a tenant. */
async function walks(db: ReturnType<typeof sqliteD1>, { sql, params }: Statement): Promise<string[]> {
  const names = namesOf(sql);
  if (!names.length) return [];
  const { results } = await db.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...params).all<{ detail: string }>();
  return results
    .map((row) => row.detail)
    .filter((detail) => {
      const [, how, name] = detail.match(/^(SCAN|SEARCH) (\w+)/) ?? [];
      if (!name || !names.includes(name)) return false;
      return how === "SCAN" || detail.includes("(tenant_id=?)");
    })
    .map((detail) => `${detail} <- ${sql.replace(/\s+/g, " ").slice(0, 100)}`);
}

const THREAD = "00000000-0000-4000-8000-000000000001";
const today = new Date().toISOString().slice(0, 10);

/** A ticket in work, so that every query of the office has something to look for. */
async function seed(db: ReturnType<typeof sqliteD1>) {
  for (const sql of [
    "INSERT INTO tasks (id, project_id, title, status) VALUES ('task', 'uguroezdamar', 'T', 'in_progress')",
    `INSERT INTO threads (id, agent_id, project_id, task_id) VALUES ('${THREAD}', 'developer', 'uguroezdamar', 'task')`,
    "INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, step, status, started_by) VALUES ('wf', 'owner', 'task', 'uguroezdamar', 'implement', 'running', 'test')",
    `INSERT INTO workflow_steps (id, tenant_id, run_id, step, agent_id, thread_id, status) VALUES ('step', 'owner', 'wf', 'implement', 'developer', '${THREAD}', 'running')`,
  ]) await db.prepare(sql).run();
}

describe("rows read on D1", () => {
  it.each([
    "/api/agents", "/api/office/state", "/api/tasks", "/api/approvals", `/api/usage/summary?from=${today}`, "/api/usage/summary", "/api/usage/today", "/api/policies", "/api/deliveries", "/api/initiatives",
    "/api/seats", "/api/threads", `/api/threads/${THREAD}`, `/api/events?thread=${THREAD}`, "/api/events?agent=chef", "/api/events?seat=cloud", "/api/events?seat=node:x", "/api/events?agents=1&agent=chef&project=uguroezdamar", "/api/events?agents=1&project=uguroezdamar", "/api/limits",
  ])("%s never walks all events or model calls", async (path) => {
    const agents = { get: () => ({ view: async () => ({ messages: [], status: { running: false, step: 0 } }) }) };
    const { db, request, seen } = recorder({ AGENTS: agents });
    await seed(db);
    expect((await request(path)).status).toBe(200);
    expect(seen.length).toBeGreaterThan(0);
    expect((await Promise.all(seen.map((statement) => walks(db, statement)))).flat()).toEqual([]);
  });

  it("neither does what runs for an agent's step or by the clock", async () => {
    const { db, env, seen } = recorder();
    await seed(db);
    await emit(env, { tenantId: "owner", agentId: "developer", threadId: THREAD, type: "message", data: {} });
    await budgetBlock(env, "owner", "uguroezdamar", "task");
    await spentToday(env, "owner");
    await teamTools[0]!.run({}, { env, tenantId: "owner", agentId: "chef", projectId: "uguroezdamar" } as never);
    await runMaintenance(env as Env);
    expect((await Promise.all(seen.map((statement) => walks(db, statement)))).flat()).toEqual([]);
  });

  it("finds the checks of a workflow by its conversations", async () => {
    const { db } = recorder();
    const inRun = "FROM events WHERE tenant_id = ? AND type = 'code_verified' AND thread_id IN (SELECT thread_id FROM workflow_steps WHERE tenant_id = ? AND run_id = ?)";
    // engine.ts (lastVerification) and complete.ts.
    expect(await walks(db, { sql: `SELECT data ${inRun} ORDER BY +id DESC LIMIT 1`, params: ["owner", "owner", "wf"] })).toEqual([]);
    expect(await walks(db, { sql: `SELECT data ${inRun}`, params: ["owner", "owner", "wf"] })).toEqual([]);
  });

  it("recognises a walk", async () => {
    const { db } = recorder();
    expect(await walks(db, { sql: "SELECT data FROM events e WHERE e.tenant_id = ? AND e.type = 'message' ORDER BY e.id", params: ["owner"] })).toHaveLength(1);
    expect(await walks(db, { sql: "SELECT SUM(cost_usd) FROM model_calls", params: [] })).toHaveLength(1);
  });

  it("still finds a machine's events between those of others, page by page", async () => {
    const { db, env } = recorder();
    await db.prepare("INSERT INTO threads (id, agent_id, seat_id) VALUES ('mine', 'developer', 'node:a'), ('other', 'developer', NULL)").run();
    for (const thread of ["other", "mine", "other", "mine", "mine", "other"]) await emit(env, { tenantId: "owner", agentId: "developer", threadId: thread, type: "message" });
    const ids = async (options: { seatId: string; beforeId?: number; limit?: number }) => (await recentEvents(env, { tenantId: "owner", ...options })).map((event) => event.id);
    expect(await ids({ seatId: "node:a" })).toEqual([2, 4, 5]);
    expect(await ids({ seatId: "node:a", beforeId: 5, limit: 1 })).toEqual([4]);
    expect(await ids({ seatId: "node:nobody" })).toEqual([]);
  });
});
