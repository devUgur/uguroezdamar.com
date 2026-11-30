import { describe, expect, it } from "vitest";
import { runMaintenance } from "../apps/api/src/maintenance.ts";
import { reapStaleSteps } from "../apps/api/src/workflow/engine.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Phase 1 of the office master plan: a step that stopped reporting must not hold its ticket forever. The host's clock
 * closes it; the first time the step runs again, after that Ugur decides. A paused agent takes no step at all.
 */
function setup() {
  const chats: { agentId: string; text: string }[] = [];
  const stopped: string[] = [];
  const agents = {
    get: (name: string) => ({
      chat: async (input: { agentId: string; text: string }) => {
        chats.push({ agentId: input.agentId, text: input.text });
        return { accepted: true };
      },
      stop: async () => void stopped.push(name),
    }),
  };
  return { ...apiHarness({ AGENTS: agents }), chats, stopped };
}

type Harness = ReturnType<typeof setup>;

async function delivery(h: Harness) {
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: "Footer verlinken", projectId: "uguroezdamar" } })).body as { id: string };
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  const started = await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" });
  return { taskId: created.id, status: started.status };
}

const openStep = (h: Harness) =>
  h.db.prepare("SELECT step, thread_id, attempt FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ step: string; thread_id: string; attempt: number }>();
const runOf = (h: Harness, taskId: string) => h.db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ status: string; note: string | null }>();
/** The step started this long ago and has reported nothing since. */
const silentFor = (h: Harness, threadId: string, seconds: number) =>
  h.db.prepare("UPDATE workflow_steps SET started_at = unixepoch() - ? WHERE thread_id = ?").bind(seconds, threadId).run();

describe("steps that stopped reporting", () => {
  it("leaves a step alone that is young or still reports", async () => {
    const h = setup();
    await delivery(h);
    const step = (await openStep(h))!;
    expect(await reapStaleSteps(h.env)).toBe(0);

    await silentFor(h, step.thread_id, 3 * 3600);
    await h.db.prepare("INSERT INTO events (tenant_id, agent_id, thread_id, type, data) VALUES ('owner', 'developer', ?, 'tool_result', '{}')").bind(step.thread_id).run();
    expect(await reapStaleSteps(h.env)).toBe(0);
    expect(await openStep(h)).toMatchObject({ thread_id: step.thread_id, attempt: 1 });
  });

  it("closes a silent step and runs it once more, then hands the ticket to Ugur", async () => {
    const h = setup();
    const { taskId } = await delivery(h);
    const first = (await openStep(h))!;
    await silentFor(h, first.thread_id, 3 * 3600);
    await h.db.prepare("UPDATE events SET ts = ts - 3 * 3600 * 1000 WHERE thread_id = ?").bind(first.thread_id).run();

    expect((await runMaintenance(h.env)).staleSteps).toBe(1);
    expect(h.stopped.some((name) => name.endsWith(first.thread_id))).toBe(true);
    expect((await h.db.prepare("SELECT status, summary FROM workflow_steps WHERE thread_id = ?").bind(first.thread_id).first())).toMatchObject({ status: "failed", summary: expect.stringContaining("40 Minuten ohne Meldung") });
    const second = (await openStep(h))!;
    expect(second).toMatchObject({ step: "implement", attempt: 2 });
    expect(second.thread_id).not.toBe(first.thread_id);
    expect(h.chats.at(-1)?.text).toContain("ohne Ergebnis beendet");
    expect((await runOf(h, taskId))?.status).toBe("running");
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'workflow_step_timeout'").first<{ n: number }>())?.n).toBe(1);

    // The second attempt goes silent too: no third try without Ugur.
    await silentFor(h, second.thread_id, 3 * 3600);
    await h.db.prepare("UPDATE events SET ts = ts - 3 * 3600 * 1000 WHERE thread_id = ?").bind(second.thread_id).run();
    expect(await reapStaleSteps(h.env)).toBe(1);
    expect(await openStep(h)).toBeNull();
    expect(await runOf(h, taskId)).toMatchObject({ status: "waiting_owner", note: expect.stringContaining("zweite Mal") });
    expect((await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(taskId).first())?.status).toBe("blocked");
    // Nothing left to do on the next tick.
    expect(await reapStaleSteps(h.env)).toBe(0);
  });

  it("does not touch a step that waits for Ugur's approval", async () => {
    const h = setup();
    await delivery(h);
    const step = (await openStep(h))!;
    await silentFor(h, step.thread_id, 3 * 3600);
    await h.db.prepare("UPDATE events SET ts = ts - 3 * 3600 * 1000 WHERE thread_id = ?").bind(step.thread_id).run();
    await h.db.prepare("UPDATE workflow_steps SET status = 'waiting_approval' WHERE thread_id = ?").bind(step.thread_id).run();
    expect(await reapStaleSteps(h.env)).toBe(0);
  });
});

describe("a paused agent", () => {
  it("takes no step: the ticket waits for Ugur with the reason", async () => {
    const h = setup();
    await h.db.prepare("UPDATE agents SET active = 0 WHERE id = 'developer'").run();
    const { taskId, status } = await delivery(h);
    expect(status).toBe(502);
    expect(h.chats).toHaveLength(0);
    expect(await runOf(h, taskId)).toMatchObject({ status: "waiting_owner", note: expect.stringContaining("pausiert") });
  });
});
