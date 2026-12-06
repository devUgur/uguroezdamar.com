import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

/** Migration 0041 corrects costs that were counted without the cache price and the hour, and builds the daily sums. */
const DIR = resolve(import.meta.dirname, "../apps/api/migrations");
const FILE = "0041_usage_daily.sql";
const PEAK = Date.parse("2026-11-30T08:00:00Z");
const OFF_PEAK = Date.parse("2026-11-30T12:00:00Z");

function before(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync(DIR).filter((name) => name.endsWith(".sql") && name < FILE).sort()) db.exec(readFileSync(join(DIR, file), "utf8"));
  return db;
}

describe("0041_usage_daily", () => {
  it("bills cached input and off-peak hours as DeepSeek does, and carries it to runs, events and daily sums", () => {
    const db = before();
    const call = db.prepare(
      "INSERT INTO model_calls (tenant_id, run_id, agent_id, project_id, provider, model, status, tokens_in, tokens_out, cache_read_tokens, input_usd_per_m, output_usd_per_m, price_source, cost_usd, latency_ms, ts) VALUES ('owner', 'r1', 'developer', NULL, ?, ?, 'ok', ?, ?, ?, ?, ?, ?, ?, 100, ?)",
    );
    call.run("deepseek", "deepseek-v4-pro", 1_000_000, 10_000, 900_000, 1.32, 3.96, "catalog", 1.3596, PEAK);
    call.run("deepseek", "deepseek-v4-pro", 1_000_000, 10_000, 900_000, 1.32, 3.96, "catalog", 1.3596, OFF_PEAK);
    call.run("workers-ai", "llama", 5_000, 100, 0, 0, 0, "free", 0, OFF_PEAK);
    db.exec("INSERT INTO runs (id, tenant_id, agent_id, kind, started_at, cost_usd) VALUES ('r1', 'owner', 'developer', 'task', 1, 2.7192), ('r2', 'owner', 'developer', 'chat', 1, 0.5)");
    db.prepare("INSERT INTO events (tenant_id, agent_id, type, data, tokens_in, tokens_out, cost_usd, ts) VALUES ('owner', 'developer', 'model_result', ?, 1000000, 10000, 1.3596, ?)").run(JSON.stringify({ model: "deepseek/deepseek-v4-pro", cacheReadTokens: 900_000 }), OFF_PEAK);
    // An older event without the cache tokens, for a call the ledger knows.
    db.exec("UPDATE model_calls SET thread_id = 't1' WHERE provider = 'deepseek'");
    db.prepare("INSERT INTO events (tenant_id, agent_id, thread_id, type, data, tokens_in, tokens_out, cost_usd, ts) VALUES ('owner', 'developer', 't1', 'model_result', ?, 1000000, 10000, 1.3596, ?)").run(JSON.stringify({ model: "deepseek/deepseek-v4-pro" }), PEAK);
    db.exec(readFileSync(join(DIR, FILE), "utf8"));

    const peak = 0.1 * 1.32 + 0.9 * 0.044 + 0.01 * 3.96;
    const calls = db.prepare("SELECT cost_usd, uncached_usd, price_tier, input_usd_per_m FROM model_calls ORDER BY ts, id").all() as { cost_usd: number; uncached_usd: number; price_tier: string | null; input_usd_per_m: number }[];
    expect(calls[0]).toMatchObject({ price_tier: "peak", input_usd_per_m: 1.32 });
    expect(calls[0]?.cost_usd).toBeCloseTo(peak, 9);
    expect(calls[1]).toMatchObject({ price_tier: "offpeak", input_usd_per_m: 0.66 });
    expect(calls[1]?.cost_usd).toBeCloseTo(peak / 2, 9);
    expect(calls[1]?.uncached_usd).toBeCloseTo((1.32 + 0.0396) / 2, 9);
    expect(calls[2]).toMatchObject({ price_tier: null, cost_usd: 0 });

    const run = (id: string) => (db.prepare("SELECT cost_usd FROM runs WHERE id = ?").get(id) as { cost_usd: number }).cost_usd;
    expect(run("r1")).toBeCloseTo(peak * 1.5, 9);
    // A run without calls in the ledger keeps what it had.
    expect(run("r2")).toBe(0.5);
    const events = db.prepare("SELECT cost_usd FROM events ORDER BY id").all() as { cost_usd: number }[];
    expect(events[0]?.cost_usd).toBeCloseTo(peak / 2, 9);
    expect([peak, peak / 2].some((cost) => Math.abs((events[1]?.cost_usd ?? 0) - cost) < 1e-9)).toBe(true);

    const daily = db.prepare("SELECT day, agent_id, project_id, model, calls, cost_usd, timed_calls FROM usage_daily ORDER BY provider").all();
    expect(daily).toHaveLength(2);
    expect(daily[0]).toMatchObject({ day: "2026-11-30", agent_id: "developer", project_id: "", model: "deepseek-v4-pro", calls: 2, timed_calls: 2, cost_usd: expect.closeTo(peak * 1.5, 9) });
  });
});
