import { describe, expect, it } from "vitest";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { delegate } from "../apps/api/src/work/delegation.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { BUILDERS, FLOW_DEFINITIONS, stepAgent } from "../apps/api/src/workflow/flows.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Orchestration plan O3 (03.12.2026): the ticket's role is its assignment. The code step of the team delivery and of
 * the quick job goes to it: DevOps tickets to DevOps, the rest to the developer; the reviewer reviews all. DevOps
 * builds like the developer (branch, pull request, protected files only with Ugur's approval) on the developer's
 * model. Agent runs are stubbed.
 */
function setup() {
  const chats: { agentId: string; text: string }[] = [];
  const agents = { get: () => ({ chat: async (input: { agentId: string; text: string }) => (chats.push(input), { accepted: true }), stop: async () => undefined, notice: async () => undefined }) };
  return { ...apiHarness({ AGENTS: agents }), chats };
}

async function ticket(h: ReturnType<typeof setup>, role: string | null) {
  const { id } = (await h.request("/api/tasks", { method: "POST", body: { title: "CI-Lauf für Pull Requests", description: "Workflow für PRs anlegen", projectId: "uguroezdamar", ...(role ? { role } : {}) } })).body as { id: string };
  await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { status: "ready" } });
  return id;
}

const openStep = (h: ReturnType<typeof setup>) =>
  h.db.prepare("SELECT step, agent_id, thread_id FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC").first<{ step: string; agent_id: string; thread_id: string }>();

describe("the role of a ticket (orchestration plan O3)", () => {
  it("gives a code step to the ticket's role when it builds, every other step to the step's role", () => {
    const [implement, qa] = FLOW_DEFINITIONS.delivery!.steps;
    expect(BUILDERS).toEqual(["developer", "devops"]);
    expect(stepAgent(implement!, "devops")).toBe("devops");
    expect(stepAgent(implement!, null)).toBe("developer");
    expect(stepAgent(implement!, "reviewer")).toBe("developer");
    expect(stepAgent(qa!, "devops")).toBe("reviewer");
  });

  it("lets DevOps build like the developer, on the developer's model", () => {
    const devops = AGENTS.devops!;
    expect(["repo_commit_files", "repo_open_pull_request", "code_verify"].every((tool) => devops.tools.includes(tool))).toBe(true);
    expect(devops.modelAlias).toBe(AGENTS.developer!.modelAlias);
  });

  it("sends a DevOps ticket through DevOps and then the reviewer", async () => {
    const h = setup();
    const id = await ticket(h, "devops");
    expect((await h.request(`/api/tasks/${id}/delivery`, { method: "POST" })).status).toBe(202);
    const step = await openStep(h);
    expect(step).toMatchObject({ step: "implement", agent_id: "devops" });
    expect(h.chats.at(-1)?.agentId).toBe("devops");
    expect(await h.db.prepare("SELECT agent_id FROM tasks WHERE id = ?").bind(id).first()).toEqual({ agent_id: "devops" });

    await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('ap-1', 'owner', 'devops', ?, 'repo_open_pull_request', '{}', 'approved')").bind(step!.thread_id).run();
    await h.db.prepare("INSERT INTO events (tenant_id, agent_id, thread_id, task_id, type, data) VALUES ('owner', 'devops', ?, ?, 'code_verified', ?)")
      .bind(step!.thread_id, id, JSON.stringify({ way: "cloud", state: "passed", ref: "agent/ci", commit: "a".repeat(40) })).run();
    await stepFinished(h.env, { tenantId: "owner", threadId: step!.thread_id, outcome: "done", output: "PR #3 offen.\nÜbergabe:\n- PR #3" });
    expect(await openStep(h)).toMatchObject({ step: "qa", agent_id: "reviewer" });
  });

  it("gives the developer every other ticket, and the quick job to the ticket's role too", async () => {
    const h = setup();
    const plain = await ticket(h, null);
    await h.request(`/api/tasks/${plain}/delivery/quick`, { method: "POST" });
    expect(await openStep(h)).toMatchObject({ agent_id: "developer" });

    // A second office: the first job still takes the only free place.
    const other = setup();
    const ops = await ticket(other, "devops");
    expect((await other.request(`/api/tasks/${ops}/delivery/quick`, { method: "POST" })).status).toBe(202);
    expect(await openStep(other)).toMatchObject({ step: "implement", agent_id: "devops" });
  });

  it("makes an assignment to a building role the ticket's role, and leaves it for any other", async () => {
    const h = setup();
    const id = await ticket(h, null);
    const roleOf = async () => ((await h.db.prepare("SELECT role FROM tasks WHERE id = ?").bind(id).first<{ role: string | null }>())?.role ?? null);
    await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { agentId: "devops" } });
    expect(await roleOf()).toBe("devops");
    await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { agentId: "tech-lead" } });
    expect(await roleOf()).toBe("devops");
    await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { agentId: "developer" } });
    expect(await roleOf()).toBe("developer");
  });

  it("lets DevOps build when work is handed to it with a ticket or as a quick job, and talk otherwise", async () => {
    const h = setup();
    const from = { tenantId: "owner", agentId: "chef", threadId: "t-ops", projectId: "uguroezdamar" };
    const built = await delegate(h.env, from, { role: "devops", task: "Lege einen CI-Lauf für Pull Requests an.", quick: true });
    expect(built).toMatchObject({ to: "devops", kind: "quick" });
    if ("error" in built) throw new Error(built.error);
    expect(await h.db.prepare("SELECT role FROM tasks WHERE id = ?").bind(built.taskId).first()).toEqual({ role: "devops" });
    expect(await openStep(h)).toMatchObject({ agent_id: "devops" });

    const asked = await delegate(h.env, { ...from, threadId: "t-ops-2" }, { role: "devops", task: "Warum ist der letzte CI-Lauf rot?" });
    expect(asked).toMatchObject({ to: "devops", kind: "conversation" });
  });
});
