import { describe, expect, it } from "vitest";
import { stepFinished, tooBig } from "../apps/api/src/workflow/engine.ts";
import { DELIVERY_FLOWS, FLOW_DEFINITIONS } from "../apps/api/src/workflow/flows.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Orchestration plan O2 (03.12.2026): a small job goes to the developer alone. Its gate is a pull request with a green
 * run, it always ends with Ugur's acceptance, and a pull request with more than three files or a protected one waits
 * for Ugur: "Größer als ein Schnellauftrag. Als Team-Ticket mit Review weiter?" Agent runs are stubbed.
 */
function setup() {
  const chats: { agentId: string; text: string }[] = [];
  const agents = { get: () => ({ chat: async (input: { agentId: string; text: string }) => (chats.push(input), { accepted: true }), stop: async () => undefined }) };
  return { ...apiHarness({ AGENTS: agents }), chats };
}

async function quickTask(h: ReturnType<typeof setup>) {
  const { id } = (await h.request("/api/tasks", { method: "POST", body: { title: "Tippfehler im Footer", description: "„Impresum“", projectId: "uguroezdamar" } })).body as { id: string };
  await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { status: "ready" } });
  expect((await h.request(`/api/tasks/${id}/delivery/quick`, { method: "POST" })).status).toBe(202);
  return id;
}

const openStep = (h: ReturnType<typeof setup>) =>
  h.db.prepare("SELECT step, agent_id, thread_id FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ step: string; agent_id: string; thread_id: string }>();

/** The developer opened a pull request, ran a green check and touched these files, as the platform records it. */
async function delivered(h: ReturnType<typeof setup>, taskId: string, threadId: string, files: string[]) {
  await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES (?, 'owner', 'developer', ?, 'repo_open_pull_request', '{}', 'approved')").bind(`ap-${threadId}`, threadId).run();
  await h.db.prepare("INSERT INTO events (tenant_id, agent_id, thread_id, task_id, type, data) VALUES ('owner', 'developer', ?, ?, 'code_verified', ?)")
    .bind(threadId, taskId, JSON.stringify({ way: "node", state: "passed", ref: "agent/x", commit: "a".repeat(40) })).run();
  const edge = (from: string, type: string, to: string) =>
    h.db.prepare("INSERT INTO graph_edges (tenant_id, project_id, from_id, type, to_id, origin) VALUES ('owner', 'uguroezdamar', ?, ?, ?, 'test')").bind(from, type, to).run();
  await edge(`task:${taskId}`, "committed", "commit:abc");
  for (const file of files) await edge("commit:abc", "touches", `file:${file}`);
  await stepFinished(h.env, { tenantId: "owner", threadId, outcome: "done", output: "PR #7 offen.\nÜbergabe:\n- PR #7" });
}

const runOf = (h: ReturnType<typeof setup>, taskId: string) => h.db.prepare("SELECT kind, status, note FROM workflow_runs WHERE task_id = ?").bind(taskId).first<{ kind: string; status: string; note: string | null }>();

describe("the quick job (orchestration plan O2)", () => {
  it("is a flow on a ticket of its own, with the developer alone and at most three files", () => {
    expect(DELIVERY_FLOWS).toEqual(["delivery", "quick"]);
    expect(FLOW_DEFINITIONS.quick).toMatchObject({ on: "ticket", finish: "owner", maxFiles: 3 });
    expect(FLOW_DEFINITIONS.quick!.steps.map((step) => [step.id, step.agentId, step.produces])).toEqual([["implement", "developer", "code"]]);
    expect(tooBig(["a.ts", "b.ts", "c.ts"], 3)).toBeNull();
    expect(tooBig(["a.ts", "b.ts", "c.ts", "d.ts"], 3)).toMatch(/^Größer als ein Schnellauftrag: 4 geänderte Dateien/);
    expect(tooBig([".github/workflows/ci.yml"], 3)).toMatch(/geschützte Dateien/);
  });

  it("ends with Ugur's acceptance after a green run, without a review", async () => {
    const h = setup();
    const taskId = await quickTask(h);
    const step = await openStep(h);
    expect(step).toMatchObject({ step: "implement", agent_id: "developer" });
    expect(h.chats.at(-1)?.text).toContain("ohne Review");
    await delivered(h, taskId, step!.thread_id, ["apps/site/app/footer.tsx"]);
    expect(await openStep(h)).toBeNull();
    expect(await runOf(h, taskId)).toMatchObject({ kind: "quick", status: "awaiting_acceptance" });
    // The office lists it with the team's deliveries, and the sprint logic counts it as a ticket at work.
    expect(((await h.request("/api/deliveries")).body as { taskId: string }[]).map((entry) => entry.taskId)).toContain(taskId);
  });

  it("waits for Ugur when it grew too big, and goes on as a team ticket with review on his word", async () => {
    const h = setup();
    const taskId = await quickTask(h);
    const step = await openStep(h);
    await delivered(h, taskId, step!.thread_id, ["a.ts", "b.ts", "c.ts", "d.ts"]);
    const waiting = await runOf(h, taskId);
    expect(waiting).toMatchObject({ kind: "quick", status: "waiting_owner" });
    expect(waiting?.note).toContain("Als Team-Ticket mit Review weiter?");

    expect((await h.request(`/api/tasks/${taskId}/delivery/team`, { method: "POST" })).status).toBe(200);
    expect(await runOf(h, taskId)).toMatchObject({ kind: "delivery", status: "running" });
    // Nothing is implemented twice: the pull request goes to the reviewer.
    expect(await openStep(h)).toMatchObject({ step: "qa", agent_id: "reviewer" });
    expect((await h.request(`/api/tasks/${taskId}/delivery/team`, { method: "POST" })).status).toBe(409);
  });
});
