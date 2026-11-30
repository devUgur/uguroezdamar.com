import { describe, expect, it } from "vitest";
import { OfficePresenceCore } from "../apps/api/src/office/presence.ts";
import { ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { SET_LIVE_VIEWERS } from "../apps/api/src/live/presence.ts";
import { emit } from "../apps/api/src/events.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * Phase P1 of ADR 0040: the actors of the core run on any ActorStatePort. Here on a Map and node:sqlite instead of
 * a Durable Object; the Cloudflare host only wraps these classes (apps/api/src/cloudflare/).
 */
const input = { tenantId: "owner", threadId: "t-1", agentId: "chef", projectId: "uguroezdamar", text: "Hallo" };

describe("thread runtime without Cloudflare", () => {
  it("queues a chat, schedules its stage, reports the run and stops it", async () => {
    const { env, db } = apiHarness();
    const { state, values, clock } = memoryActorState();
    const runtime = new ThreadRuntime(actorThread(state), env);

    expect(await runtime.chat(input)).toEqual({ accepted: true });
    expect(clock.alarm).not.toBeNull();
    expect(await runtime.status()).toMatchObject({ running: true, step: 0 });
    expect((await runtime.chat({ ...input, text: "Noch was" })).busy).toBe(true);

    await runtime.stop();
    expect(await runtime.status()).toMatchObject({ running: false });
    expect(clock.alarm).toBeNull();
    expect([...values.keys()]).toEqual([]);
    const events = await db.prepare("SELECT type FROM events WHERE thread_id = 't-1' ORDER BY id").all<{ type: string }>();
    expect(events.results.map((event) => event.type)).toEqual(["user_message", "user_message", "stopped"]);
  });

  it("keeps its conversation in the actor's own SQL", async () => {
    const { env } = apiHarness();
    const { state, db } = memoryActorState();
    const runtime = new ThreadRuntime(actorThread(state), env);
    expect(await runtime.history()).toEqual([]);
    expect(db.prepare("SELECT name FROM pragma_table_info('messages')").all().map((row) => row.name)).toContain("raw");
    await runtime.reset();
    expect(await runtime.history()).toEqual([]);
  });
});

describe("office presence without Cloudflare", () => {
  it("writes and publishes only real changes of activity", async () => {
    const { env } = apiHarness();
    const broadcasts: string[] = [];
    (env as { HUB: unknown }).HUB = { get: () => ({ broadcast: async (message: string) => void broadcasts.push(message) }) };
    const { state } = memoryActorState();
    const office = new OfficePresenceCore(state, env);
    await office.configure([{ agentId: "chef", activity: "idle", since: 0, seenAt: 0, lastEventId: 0 }]);
    // Nobody has the office open: the change is stored, nothing is published.
    await office.recordEvent({ id: 0, agentId: "chef", type: "error" });
    expect(broadcasts).toEqual([]);
    // The hub writes its connections to D1; the office publishes only while one of them is an office.
    await env.DB.prepare(SET_LIVE_VIEWERS).bind("main", 1, 1).run();
    const before = broadcasts.length;
    await office.recordEvent({ id: 1, agentId: "chef", type: "user_message" });
    await office.recordEvent({ id: 2, agentId: "chef", type: "user_message" });
    await office.recordEvent({ id: 3, agentId: "chef", type: "approval_decided" });
    expect(broadcasts.length - before).toBe(1);
    await office.recordEvent({ id: 4, agentId: "chef", type: "message" });
    expect(broadcasts.length - before).toBe(2);
  });

  it("answers an unchanged room without writing it again", async () => {
    const { env } = apiHarness();
    const { state, values } = memoryActorState();
    const office = new OfficePresenceCore(state, env);
    const agents = [{ agentId: "chef", activity: "idle" as const, since: 0, seenAt: 0, lastEventId: 0 }];
    const first = await office.configure(agents);
    const stored = JSON.stringify([...values.entries()]);
    const again = await office.configure(agents);
    expect(again.revision).toBe(first.revision);
    expect(JSON.stringify([...values.entries()])).toBe(stored);
  });


  it("knows what agents do, not where they stand, and never wakes itself", async () => {
    const { env } = apiHarness();
    const { state, clock } = memoryActorState();
    const office = new OfficePresenceCore(state, env);
    const snapshot = await office.configure([{ agentId: "chef", activity: "working", since: 5, seenAt: 6, lastEventId: 7 }]);
    expect(snapshot.agents).toEqual({ chef: { activity: "working", since: 5, seenAt: 6, lastEventId: 7 } });
    // A later event of the same activity does not begin it anew.
    expect((await office.configure([{ agentId: "chef", activity: "working", since: 0, seenAt: 9, lastEventId: 8 }])).agents.chef).toEqual({ activity: "working", since: 5, seenAt: 9, lastEventId: 8 });
    // An agent that left the team leaves the office (DO quota, 27.11.2026: no alarm, watched or not).
    expect((await office.configure([])).agents).toEqual({});
    await office.alarm();
    expect(clock.alarm).toBeNull();
  });

  it("follows a coding run on the owner's machine and ignores events about the work", async () => {
    const { env } = apiHarness();
    const { state } = memoryActorState();
    const office = new OfficePresenceCore(state, env);
    const agents = [{ agentId: "developer", activity: "idle" as const, since: 0, seenAt: 0, lastEventId: 0 }];
    await office.configure(agents);
    await office.recordEvent({ id: 1, agentId: "developer", type: "local_implementation", phase: "started" });
    await office.recordEvent({ id: 2, agentId: "developer", type: "agent_handoff", phase: "workflow" });
    expect((await office.configure(agents)).agents.developer).toMatchObject({ activity: "working" });
    await office.recordEvent({ id: 3, agentId: "developer", type: "message" });
    expect((await office.configure(agents)).agents.developer).toMatchObject({ activity: "idle" });
  });
});

describe("event fan-out", () => {
  it("calls the office only for events that can change an agent's activity", async () => {
    const officeCalls: string[] = [];
    const { env, db } = apiHarness({ OFFICE: { get: () => ({ recordEvent: async (event: { type: string }) => void officeCalls.push(event.type) }) } });
    const { emit } = await import("../apps/api/src/events.ts");
    // An office is open; without one the office is not called at all (tests/live-batch.test.ts).
    await db.prepare(SET_LIVE_VIEWERS).bind("main", 1, 1).run();
    for (const type of ["user_message", "thinking", "model_result", "tool_call", "tool_result", "stage_paused", "message"] as const) {
      await emit(env, { tenantId: "owner", agentId: "chef", threadId: "t-1", type });
    }
    expect(officeCalls).toEqual(["user_message", "message"]);
  });
});

describe("live hub only when someone listens", () => {
  it("stores events always and sends them to the hub only while a browser is connected", async () => {
    const { env, db } = apiHarness();
    const broadcasts: string[] = [];
    (env as { HUB: unknown }).HUB = { get: () => ({ broadcast: async (message: string) => void broadcasts.push(message) }) };
    const event = { tenantId: "owner", threadId: "t-1", agentId: "chef", type: "thinking" as const, payload: {} };
    await emit(env, event);
    expect(broadcasts).toEqual([]);
    await db.prepare(SET_LIVE_VIEWERS).bind("main", 2, 0).run();
    await emit(env, event);
    expect(broadcasts).toHaveLength(1);
    await db.prepare(SET_LIVE_VIEWERS).bind("main", 0, 0).run();
    await emit(env, event);
    expect(broadcasts).toHaveLength(1);
    const stored = await db.prepare("SELECT COUNT(*) AS n FROM events").first<{ n: number }>();
    expect(stored?.n).toBe(3);
  });

  it("shows a conversation's history and status in one call", async () => {
    const { env } = apiHarness();
    const { state } = memoryActorState();
    const runtime = new ThreadRuntime(actorThread(state), env);
    expect(await runtime.view()).toEqual({ messages: [], status: await runtime.status() });
  });
});
