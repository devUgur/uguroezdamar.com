import { describe, expect, it } from "vitest";
import { emit } from "../apps/api/src/events.ts";
import { answersOf, type Origin, withOrigins } from "../apps/api/src/origin.ts";
import { recordModelCall, recordToolCall, startRun } from "../apps/api/src/usage/ledger.ts";
import { costText, durationText, originLine, originRows, runtimeText } from "../apps/office/src/lib/origin.ts";
import { buildTranscript } from "../apps/office/src/features/agents/ui/transcript/transcript.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Asked for on 02.12.2026: every answer says where it came from. The owner could not tell afterwards which model had
 * answered on which computer. The origin is stored with the answer when it is written, read from the usage ledger.
 */
const NODE = "5e1a4902-689d-4c8c-b06c-a688552850a0";
const base = { tenantId: "owner", agentId: "developer", threadId: "t1", projectId: "uguroezdamar" };

async function byOf(h: ReturnType<typeof apiHarness>, id: number): Promise<Origin | undefined> {
  const row = await h.db.prepare("SELECT data FROM events WHERE id = ?").bind(id).first<{ data: string }>();
  return (JSON.parse(row!.data) as { by?: Origin }).by;
}

describe("the origin of an answer", () => {
  it("names the cloud, the provider and the model that wrote it, and what the run had used", async () => {
    const h = apiHarness({});
    await startRun(h.env, { id: "run-cloud", ...base, kind: "chat", startedAt: Date.now() - 4_000 });
    await recordModelCall(h.env, { ...base, runId: "run-cloud", step: 1, provider: "google", model: "gemini-flash", status: "ok", tokensIn: 1_000, tokensOut: 50, costUsd: 0.001 });
    await recordToolCall(h.env, { ...base, runId: "run-cloud", tool: "repo_read", ok: true });
    await recordModelCall(h.env, { ...base, runId: "run-cloud", step: 2, provider: "anthropic", model: "claude-sonnet-5-5", status: "ok", tokensIn: 2_000, tokensOut: 300, costUsd: 0.01 });
    // A failed call wrote nothing: it is not the model of the answer.
    await recordModelCall(h.env, { ...base, runId: "run-cloud", step: 3, provider: "router", model: "broken", status: "error", error: "x" });

    const stored = await emit(h.env, { ...base, type: "message", data: { text: "Fertig." }, runId: "run-cloud" });
    const by = await byOf(h, stored.id);
    expect(by).toMatchObject({ runId: "run-cloud", seatId: "cloud", seat: "Cloud", provider: "anthropic", model: "claude-sonnet-5-5", earlier: ["gemini-flash"], toolCalls: 1, tokensIn: 3_000, tokensOut: 350 });
    expect(by!.coder).toBeUndefined();
    expect(by!.costUsd).toBeCloseTo(0.011);
    expect(by!.durationMs).toBeGreaterThanOrEqual(4_000);
    // The run is not a column of the event and not part of what goes out live.
    expect(stored).not.toHaveProperty("runId");
    expect(originLine(by!)).toBe("Cloud · Anthropic · claude-sonnet-5-5");
  });

  it("names the computer, the coding CLI and the plan when a machine answered", async () => {
    const h = apiHarness({});
    await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Rechner', 'h', unixepoch() + 600, 'test')").run();
    await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status) VALUES (?, 'owner', 'e1', 'DESKTOP-UVFI0K0', 'k', 'online')").bind(NODE).run();
    await startRun(h.env, { id: "run-node", ...base, kind: "chat", startedAt: Date.now() - 90_000, seatId: `node:${NODE}`, coder: "claude", account: { label: "Claude Max", mode: "subscription" } });
    await recordModelCall(h.env, { ...base, runId: "run-node", provider: "claude-code", model: "claude-sonnet-5-5", status: "ok", tokensIn: 40_000, tokensOut: 900, priceSource: "subscription", keySource: "subscription" });

    const stored = await emit(h.env, { ...base, type: "message", data: { text: "Auf dem Rechner beantwortet." }, runId: "run-node" });
    const by = (await byOf(h, stored.id))!;
    expect(by).toMatchObject({ seatId: `node:${NODE}`, seat: "DESKTOP-UVFI0K0", coder: "claude", provider: "claude-code", model: "claude-sonnet-5-5", account: "Claude Max", plan: true, costUsd: 0 });
    expect(originLine(by)).toBe("DESKTOP-UVFI0K0 · Claude Code · claude-sonnet-5-5");
    const rows = Object.fromEntries(originRows(by));
    expect(rows).toMatchObject({ Arbeitsplatz: "DESKTOP-UVFI0K0 (dein Rechner)", Programm: "Claude Code", Modell: "claude-sonnet-5-5", Konto: "Claude Max · Abo", Lauf: "run-node" });
    // A plan has no price per token: said so, not shown as "0 $".
    expect(costText(by)).toBe("über das Abo, ohne Preis je Token");
    expect(rows.Dauer).toBe(durationText(by.durationMs));

    // The name is the one of that moment: renaming or removing the machine later changes nothing in the answer.
    await h.db.prepare("UPDATE execution_nodes SET name = 'Anders' WHERE id = ?").bind(NODE).run();
    expect((await byOf(h, stored.id))!.seat).toBe("DESKTOP-UVFI0K0");
  });

  it("leaves a notice of the platform without one, and never loses the answer over it", async () => {
    const h = apiHarness({});
    const notice = await emit(h.env, { ...base, type: "message", data: { text: "Das Tagesbudget ist aufgebraucht." } });
    expect(await byOf(h, notice.id)).toBeUndefined();
    // A run the ledger does not know: the answer is stored all the same.
    const unknown = await emit(h.env, { ...base, type: "message", data: { text: "Antwort" }, runId: "gibt-es-nicht" });
    expect(unknown.id).toBeGreaterThan(0);
    expect(await byOf(h, unknown.id)).toBeUndefined();
    // Only answers carry it.
    const step = await emit(h.env, { ...base, type: "thinking", data: { step: 1 }, runId: "gibt-es-nicht" });
    expect(await byOf(h, step.id)).toBeUndefined();
  });

  it("reaches the conversation: each stored answer gets its own time and origin", async () => {
    const h = apiHarness({});
    await startRun(h.env, { id: "r1", ...base, kind: "chat", startedAt: Date.now() });
    await recordModelCall(h.env, { ...base, runId: "r1", provider: "anthropic", model: "claude-haiku-5-5", status: "ok" });
    await emit(h.env, { ...base, type: "message", data: { text: "Ja." }, runId: "r1" });
    await emit(h.env, { ...base, type: "message", data: { text: "Ja." } });
    const answers = await answersOf(h.env, "owner", "t1");
    expect(answers.map((answer) => answer.by?.model)).toEqual(["claude-haiku-5-5", undefined]);

    const messages = withOrigins(
      [
        { role: "user", content: "Frage" },
        { role: "assistant", content: "Vor der Zeit des Protokolls." },
        { role: "assistant", content: null },
        { role: "assistant", content: " Ja. " },
        { role: "user", content: "Ja." },
        { role: "assistant", content: "Ja." },
      ],
      answers,
    );
    // Two equal answers: the newer one takes the newer entry, each entry once; a user's message is never matched.
    expect(messages.map((message) => message.by?.model ?? null)).toEqual([null, null, null, "claude-haiku-5-5", null, null]);
    expect(messages.map((message) => typeof message.at)).toEqual(["undefined", "undefined", "undefined", "number", "undefined", "number"]);
  });

  it("stands under the final answer of the protocol as well", () => {
    const by = { runId: "r", seatId: "cloud", seat: "Cloud", provider: "anthropic", model: "claude-sonnet-5-5", modelCalls: 1, toolCalls: 0, tokensIn: 10, tokensOut: 5, costUsd: 0.0012, durationMs: 61_000 } satisfies Origin;
    const { entries } = buildTranscript([
      { id: 1, ts: 1_000, type: "user_message", data: { text: "Hallo" } },
      { id: 2, ts: 2_000, type: "message", data: { text: "Hallo zurück", by } },
    ]);
    expect(entries.at(-1)).toMatchObject({ kind: "text", final: true, at: 2_000, by: { model: "claude-sonnet-5-5" } });
    expect(costText(by)).toBe("0,0012 $");
    expect(durationText(by.durationMs)).toBe("1 min 1 s");
  });
  it("names the runtime: Cloudflare and the API's environment for the cloud, the system for a machine (flow-plan K1)", async () => {
    const h = apiHarness({});
    Object.assign(h.env, { HOST: { kind: "cloudflare-worker", provider: "Cloudflare" }, API_ENV: "dev", STORAGE: { d1: "x", d1Region: "WEUR", kv: "x", r2: "x" } });
    await startRun(h.env, { id: "run-cf", ...base, kind: "chat", startedAt: Date.now() });
    await recordModelCall(h.env, { ...base, runId: "run-cf", step: 1, provider: "deepseek", model: "deepseek-flash", status: "ok", tokensIn: 100, tokensOut: 10, costUsd: 0.0001 });
    const cloud = (await byOf(h, (await emit(h.env, { ...base, type: "message", data: { text: "Moin." }, runId: "run-cf" })).id))!;
    expect(cloud.runtime).toEqual({ kind: "cloudflare-worker", provider: "Cloudflare", environment: "dev", dataRegion: "WEUR" });
    expect(originLine(cloud)).toBe("Cloud (Cloudflare) · DeepSeek · deepseek-flash");
    expect(Object.fromEntries(originRows(cloud))).toMatchObject({ Laufzeit: "Cloudflare Worker, dev", Datenregion: "WEUR" });

    await h.db.prepare("INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'Rechner', 'h', unixepoch() + 600, 'test')").run();
    await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json) VALUES (?, 'owner', 'e1', 'PC-Ugur', 'k', 'online', ?)")
      .bind(NODE, JSON.stringify({ host: { name: "PC-Ugur", platform: "win32", architecture: "x64" } })).run();
    await startRun(h.env, { id: "run-pc", ...base, kind: "chat", startedAt: Date.now(), seatId: `node:${NODE}`, coder: "claude" });
    const machine = (await byOf(h, (await emit(h.env, { ...base, type: "message", data: { text: "Hier." }, runId: "run-pc" })).id))!;
    expect(machine.runtime).toEqual({ kind: "machine", provider: "Docker", environment: "dev", machine: "PC-Ugur", system: "win32 x64" });
    expect(runtimeText(machine.runtime!)).toBe("Docker auf PC-Ugur, Windows x64");
    expect(runtimeText({ kind: "node-host", provider: "Node.js", environment: "local", machine: "box" })).toBe("Node-Host auf box, lokal");
  });
});
