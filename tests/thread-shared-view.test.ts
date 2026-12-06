import { describe, expect, it } from "vitest";
import { sharedThreadView } from "../apps/api/src/runtime/shared-view.ts";
import { THREAD_VALUES } from "../apps/api/src/runtime/thread-runtime.ts";
import { actorThread, importIntoSql, SHARED_MARK, sqlThread } from "../apps/api/src/runtime/thread-store.ts";
import { threadObjectName } from "../apps/api/src/tenancy.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * ADR 0045, R6a: on Cloudflare a thread's state moves from its Durable Object into D1. The API then answers history and
 * status from D1, without a Durable Object request. Runs on SQLite and, with `pnpm test:pg`, on Postgres.
 */
describe("threads in D1 on Cloudflare", () => {
  it("moves a Durable Object's thread into SQL once, keeping message ids and values", async () => {
    const { db } = apiHarness();
    const own = actorThread(memoryActorState().state).store;
    // A thread that was reset once: its ids do not start at 1, and the run and summary point at them.
    for (const content of ["alt", "weg"]) await own.messages.append({ role: "user", content });
    await own.messages.clear();
    await own.messages.append({ role: "user", content: "Hallo" });
    await own.messages.append({ role: "assistant", content: "Hi" });
    await own.put("run", { tenantId: "owner", threadId: "a", agentId: "chef", projectId: "", steps: 1, stages: 0, startedAt: 1, touchedAt: Date.now(), historyFrom: 3 });
    await own.put("summary", { text: "früher", upTo: 2 });

    expect(await importIntoSql(db, "thread:a", own, THREAD_VALUES)).toBe("moved");
    const shared = sqlThread(db, "thread:a").store;
    expect((await shared.messages.recent(10)).map((message) => [message.id, message.content])).toEqual([
      [3, "Hallo"],
      [4, "Hi"],
    ]);
    expect(await shared.get("summary")).toEqual({ text: "früher", upTo: 2 });
    expect(await shared.messages.nextId()).toBe(5);
    expect(await shared.get(SHARED_MARK)).toEqual(expect.any(Number));

    // A second start changes nothing, even if the old storage still has its copy.
    await own.messages.append({ role: "user", content: "nur im Objekt" });
    expect(await importIntoSql(db, "thread:a", own, THREAD_VALUES)).toBe("current");
    expect(await shared.messages.recent(10)).toHaveLength(2);
  });

  it("answers history and status from SQL once the thread is there, and not before", async () => {
    const { env, db } = apiHarness();
    const key = threadObjectName("owner", "t-9");
    expect(await sharedThreadView(env, "owner", key)).toBeNull();
    await importIntoSql(db, key, actorThread(memoryActorState().state).store, THREAD_VALUES);
    const store = sqlThread(db, key).store;
    await store.messages.append({ role: "tool", toolCallId: "c0", content: "Rest eines alten Fensters" });
    await store.messages.append({ role: "user", content: "Los" });
    await store.put("run", { tenantId: "owner", threadId: "t-9", agentId: "chef", projectId: "", steps: 2, stages: 1, startedAt: 7, touchedAt: Date.now() });

    const view = await sharedThreadView(env, "owner", key);
    expect(view?.messages.map((message) => message.content)).toEqual(["Los"]);
    expect(view?.status).toMatchObject({ running: true, step: 2, startedAt: 7, private: false });
    // A run nobody touched for longer than the stale limit counts as stopped.
    await store.put("run", { tenantId: "owner", threadId: "t-9", agentId: "chef", projectId: "", steps: 2, stages: 1, startedAt: 7, touchedAt: 0 });
    expect((await sharedThreadView(env, "owner", key))?.status).toMatchObject({ running: false });
  });

  it("serves the conversation route from SQL without calling the thread's Durable Object", async () => {
    let calls = 0;
    const refuse = async () => {
      calls += 1;
      throw new Error("Durable Object should not be called");
    };
    const { request, db } = apiHarness({ AGENTS: { get: () => ({ view: refuse, status: refuse, history: refuse }) } });
    const created = await request("/api/threads", { method: "POST", body: { agentId: "chef", projectId: null, title: "D1", model: null } });
    const threadId = (created.body as { id: string }).id;
    const key = threadObjectName("owner", threadId);
    await importIntoSql(db, key, actorThread(memoryActorState().state).store, THREAD_VALUES);
    await sqlThread(db, key).store.messages.append({ role: "assistant", content: "aus D1" });

    const view = await request(`/api/threads/${threadId}`);
    expect(view.status).toBe(200);
    expect((view.body as { messages: { content: string }[] }).messages.map((message) => message.content)).toEqual(["aus D1"]);
    expect(calls).toBe(0);
  });
});
