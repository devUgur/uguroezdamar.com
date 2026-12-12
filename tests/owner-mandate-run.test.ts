import { afterEach, describe, expect, it, vi } from "vitest";
import { ThreadRuntime } from "../apps/api/src/runtime/thread-runtime.ts";
import { approvalHash } from "../apps/api/src/approvals.ts";
import { MANDATE_ACTS_PER_RUN } from "../apps/api/src/policy/mandate.ts";
import { actorThread } from "../apps/api/src/runtime/thread-store.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { memoryActorState } from "./_helpers/memory-actor.ts";

/**
 * ADR 0073, end to end: the mandate holds in the Assistent's conversation for a run that the owner's own message
 * began. A run the platform began (the outcome of an approval) and a conversation without the mandate do not even
 * carry the tools.
 */
type Turn = { content: string | null; toolCalls?: { id: string; name: string; arguments: string }[] };
const model = vi.hoisted(() => ({ script: [] as Turn[], tools: [] as string[][], prompts: [] as string[] }));
vi.mock("../apps/api/src/models/router.ts", async (original) => ({
  ...(await original<typeof import("../apps/api/src/models/router.ts")>()),
  ModelRouter: {
    load: async () => ({
      chat: async (_alias: string, request: { tools?: { name: string }[]; messages: { role: string; content: string | null }[] }) => {
        model.tools.push((request.tools ?? []).map((tool) => tool.name));
        model.prompts.push(request.messages.find((message) => message.role === "system")?.content ?? "");
        const turn = model.script.shift() ?? { content: "Ende." };
        return { message: { role: "assistant", ...turn }, usage: { inputTokens: 10, outputTokens: 5 }, costUsd: 0, uncachedUsd: 0, target: { provider: "test", model: "m" }, priceSource: "catalog", keySource: null, attempts: [] };
      },
      chain: () => [],
      offers: () => false,
      keepsContentPrivate: () => false,
    }),
  },
}));

afterEach(() => {
  model.script.length = 0;
  model.tools.length = 0;
  model.prompts.length = 0;
});

const OWNER = { "x-portal-scopes": "organization:write" };
const rename = (summary: string): Turn => ({ content: null, toolCalls: [{ id: "c1", name: "project_manage", arguments: JSON.stringify({ action: "rename", project: "uguroezdamar", summary }) }] });

function setup() {
  const h = apiHarness({ HUB: { get: () => ({ broadcast: async () => undefined }) } });
  const threads = new Map<string, ThreadRuntime>();
  (h.env as { AGENTS: unknown }).AGENTS = {
    get: (name: string) => {
      let runtime = threads.get(name);
      if (!runtime) threads.set(name, (runtime = new ThreadRuntime(actorThread(memoryActorState().state), h.env)));
      return runtime;
    },
  };
  const summary = async () => (await h.db.prepare("SELECT summary FROM projects WHERE id = 'uguroezdamar'").first<{ summary: string | null }>())?.summary ?? null;
  const open = async () => ((await h.request("/api/threads", { method: "POST", body: {} })).body as { id: string }).id;
  return { ...h, runtime: (threadId: string) => threads.get(`thread:${threadId}`)!, summary, open };
}

describe("the mandate in a real conversation (ADR 0073)", () => {
  it("runs what the owner asks for at once, without an approval, and logs why", async () => {
    const h = setup();
    const threadId = await h.open();
    model.script.push(rename("Auf Ugurs Wort"), { content: "Erledigt." });
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Setz die Beschreibung auf „Auf Ugurs Wort“." } });
    await h.runtime(threadId).alarm();

    expect(model.tools[0]).toEqual(expect.arrayContaining(["project_manage", "ticket_control", "approvals_decide"]));
    expect(model.prompts[0]).toContain("Vollmacht");
    expect(await h.summary()).toBe("Auf Ugurs Wort");
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM approvals").first<{ n: number }>())?.n).toBe(0);
    const logged = await h.db.prepare("SELECT action_class, decision, reason FROM policy_decisions WHERE tool = 'project_manage'").first<{ action_class: string; decision: string; reason: string }>();
    expect(logged).toMatchObject({ action_class: "project", decision: "allow", reason: expect.stringContaining("Vollmacht") });
    // The office shows it under the mandate.
    const view = (await h.request("/api/mandate")).body as { recent: { tool: string; class: string; detail: string }[] };
    expect(view.recent).toEqual([expect.objectContaining({ tool: "project_manage", class: "project", detail: expect.stringContaining("umbenennen") })]);
  });

  it("gives a run that the platform began neither the tools nor the mandate", async () => {
    const h = setup();
    const threadId = await h.open();
    // The owner talked here before; the run below is still not his order.
    model.script.push({ content: "Hallo." });
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Hallo" } });
    await h.runtime(threadId).alarm();
    model.tools.length = 0;
    model.prompts.length = 0;

    model.script.push(rename("Untergeschoben"), { content: "Ging nicht." });
    await h.runtime(threadId).resume({ tenantId: "owner", threadId, agentId: "chef", projectId: "", approvalId: "x", tool: "repo_commit_files", approved: true, outcome: "ok" });
    await h.runtime(threadId).alarm();

    expect(model.tools[0]).not.toContain("project_manage");
    expect(model.prompts[0]).not.toContain("Vollmacht");
    expect(await h.summary()).not.toBe("Untergeschoben");
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM policy_decisions WHERE tool = 'project_manage'").first<{ n: number }>())?.n).toBe(0);
  });

  it("leaves the Assistent as he was when the owner switched the mandate off", async () => {
    const h = setup();
    await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: false, classes: [], version: 0 } });
    const threadId = await h.open();
    model.script.push(rename("Ohne Vollmacht"), { content: "Das darf ich nicht." });
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Setz die Beschreibung." } });
    await h.runtime(threadId).alarm();
    expect(model.tools[0]).not.toContain("project_manage");
    expect(await h.summary()).not.toBe("Ohne Vollmacht");
  });

  it("rests once the run read a repository that is not the owner's project, until he writes again", async () => {
    const h = setup();
    const threadId = await h.open();
    // The model reads a foreign repository first (the call itself may fail), then acts.
    model.script.push(
      { content: null, toolCalls: [{ id: "r1", name: "repo_list_files", arguments: JSON.stringify({ repo: "someone/else", path: "" }) }] },
      rename("Nach fremdem Text"),
      { content: "Wartet auf deine Freigabe." },
    );
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Schau dir someone/else an und setz dann die Beschreibung." } });
    await h.runtime(threadId).alarm();
    expect(await h.summary()).not.toBe("Nach fremdem Text");
    const card = await h.db.prepare("SELECT action, status, warnings FROM approvals").first<{ action: string; status: string; warnings: string }>();
    expect(card).toMatchObject({ action: "project_manage", status: "pending" });
    expect(card?.warnings).toContain("Die Vollmacht ruht in diesem Lauf");
    expect(card?.warnings).toContain("fremde Inhalte");
  });

  it("does not rest after reading one of the owner's own projects", async () => {
    const h = setup();
    const threadId = await h.open();
    const own = (await h.db.prepare("SELECT repo FROM projects WHERE id = 'uguroezdamar'").first<{ repo: string }>())!.repo;
    model.script.push(
      { content: null, toolCalls: [{ id: "r1", name: "repo_list_files", arguments: JSON.stringify({ repo: own, path: "" }) }] },
      rename("Nach eigenem Text"),
      { content: "Erledigt." },
    );
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Schau ins Projekt und setz die Beschreibung." } });
    await h.runtime(threadId).alarm();
    expect(await h.summary()).toBe("Nach eigenem Text");
  });

  it("covers a bounded number of actions per message", async () => {
    const h = setup();
    const threadId = await h.open();
    for (let i = 1; i <= MANDATE_ACTS_PER_RUN + 1; i += 1) model.script.push(rename(`Nummer ${i}`));
    model.script.push({ content: "Fertig." });
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Benenne ganz oft um." } });
    await h.runtime(threadId).alarm();
    expect(await h.summary()).toBe(`Nummer ${MANDATE_ACTS_PER_RUN}`);
    const card = await h.db.prepare("SELECT status, warnings FROM approvals").first<{ status: string; warnings: string }>();
    expect(card?.status).toBe("pending");
    expect(card?.warnings).toContain(`mehr als ${MANDATE_ACTS_PER_RUN} Handlungen`);
  });

  it("asks for an approval where the mandate does not cover the class", async () => {
    const h = setup();
    await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: true, classes: ["rules"], version: 0 } });
    const threadId = await h.open();
    model.script.push(rename("Mit Karte"), { content: "Wartet auf deine Freigabe." });
    await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Setz die Beschreibung." } });
    await h.runtime(threadId).alarm();
    expect(await h.summary()).not.toBe("Mit Karte");
    expect(await h.db.prepare("SELECT action, status FROM approvals").first()).toEqual({ action: "project_manage", status: "pending" });
  });

  it("makes a card in the platform's words, and a yes holds only for what the card showed (H3)", async () => {
    const h = setup();
    await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: true, classes: ["rules"], version: 0 } });
    const ask = async (text: string) => {
      const threadId = await h.open();
      model.script.push(rename(text), { content: "Wartet auf deine Freigabe." });
      await h.request(`/api/threads/${threadId}/chat`, { method: "POST", body: { text: "Setz die Beschreibung." } });
      await h.runtime(threadId).alarm();
      return (await h.db.prepare("SELECT id, summary, risk, warnings, args_hash, details FROM approvals WHERE thread_id = ?").bind(threadId).first<{ id: string; summary: string; risk: string | null; warnings: string; args_hash: string; details: string }>())!;
    };

    const card = await ask("Wie gezeigt");
    // What is done to what, from the catalog, not the raw arguments and not the agent's text.
    expect(card.summary).toBe("Projekt umbenennen oder beschreiben: uguroezdamar");
    expect(card.risk).toBe("security");
    expect(card.warnings).toContain("Klasse: Projekte und Repositories anlegen, verbinden oder entfernen");
    expect(card.args_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(card.args_hash).toBe(await approvalHash("project_manage", JSON.parse(card.details) as { args: unknown }));

    // Changed after the card was made: nothing runs.
    const changed = JSON.parse(card.details) as { args: { summary: string } };
    changed.args.summary = "Untergeschoben";
    await h.db.prepare("UPDATE approvals SET details = ? WHERE id = ?").bind(JSON.stringify(changed), card.id).run();
    const refused = await h.request(`/api/approvals/${card.id}`, { method: "POST", body: { decision: "approve" } });
    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toContain("stimmen nicht mehr");
    expect(await h.summary()).not.toBe("Untergeschoben");
    expect((await h.db.prepare("SELECT status FROM approvals WHERE id = ?").bind(card.id).first<{ status: string }>())?.status).toBe("failed");

    // Untouched: the yes runs exactly what was shown.
    const second = await ask("Unverändert");
    model.script.push({ content: "Erledigt." });
    expect((await h.request(`/api/approvals/${second.id}`, { method: "POST", body: { decision: "approve" } })).status).toBe(200);
    expect(await h.summary()).toBe("Unverändert");
  });
});
