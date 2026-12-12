import { vi } from "vitest";
import type { Env } from "../../apps/api/src/env.ts";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import { stepFinished } from "../../apps/api/src/workflow/engine.ts";
import { fileMachinePlan } from "../../apps/api/src/nodes/plan.ts";
import { apiHarness, aroundTheClock } from "./api-env.ts";

/**
 * A project of its own on the real engine, for scenarios that run from a wish to merged tickets (structure plan, S1 and
 * S2): "Mein neues Projekt" with a goal, GitHub answered by a stub that knows one pull request per branch, and helpers
 * that play the team (plan, deliver) and Ugur (mode). A test using it unstubs the globals afterwards.
 */
export const OWNER = { "x-portal-scopes": "organization:write,github:write" };
export const PROJECT = "mnp";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** The pull request and the verified head of each ticket's branch. */
export const PULLS: Record<string, { number: number; sha: string }> = {
  "agent/login": { number: 11, sha: "1".repeat(40) },
  "agent/reset": { number: 12, sha: "2".repeat(40) },
  "agent/profil": { number: 13, sha: "3".repeat(40) },
};

export const ticket = (key: string, title: string, dependsOn: string[] = []) => ({
  key, title, kind: "story", description: `${title}, mit Tests.`, acceptanceCriteria: [`${title} klappt`], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], serves: `Meilenstein 1: ${title}`, points: 2, dependsOn, areas: [`src/${key}`],
});
type PlanTicket = ReturnType<typeof ticket>;

export async function projectScenario() {
  /** What every agent was told, newest last. */
  const chats: string[] = [];
  const agents = { get: () => ({ chat: async (input: { text: string }) => { chats.push(input.text); return { accepted: true }; }, stop: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, INDEXER: { get: () => ({ start: async () => undefined }) }, AGENT_GITHUB_TOKEN: "test-token" });
  const merges: number[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const open = url.match(/\/pulls\?state=open&head=([^&]+)/);
    if (open) {
      const branch = decodeURIComponent(open[1] ?? "").split(":")[1] ?? "";
      const pull = PULLS[branch];
      return json(pull && !merges.includes(pull.number) ? [{ number: pull.number, head: { sha: pull.sha, ref: branch }, base: { ref: "main" } }] : []);
    }
    if (/\/pulls\/\d+\/files/.test(url)) return json([{ filename: "src/auth/login.ts" }]);
    const merge = url.match(/\/pulls\/(\d+)\/merge$/);
    if (merge && init?.method === "PUT") {
      merges.push(Number(merge[1]));
      return json({ sha: `abcdef${merge[1]}`.padEnd(40, "0"), merged: true });
    }
    return json({ message: "Not Found" }, 404);
  }));
  await aroundTheClock(h);
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, goal_at) VALUES (?, 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only', unixepoch())").bind(PROJECT).run();
  const env = h.env as Env;

  const stepOf = (taskId: string) =>
    h.db.prepare(
      `SELECT s.thread_id, s.step, r.kind FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id
        WHERE r.task_id = ? AND s.status IN ('running', 'waiting_approval') ORDER BY s.started_at DESC, s.rowid DESC`,
    ).bind(taskId).first<{ thread_id: string; step: string; kind: string }>();
  const finish = async (taskId: string, output: string) => stepFinished(env, { tenantId: "owner", threadId: (await stepOf(taskId))!.thread_id, outcome: "done", output });
  const idOf = async (title: string) => (await h.db.prepare("SELECT id FROM tasks WHERE project_id = ? AND title = ?").bind(PROJECT, title).first<{ id: string }>())!.id;
  const statusOf = async (title: string) => (await h.db.prepare("SELECT status FROM tasks WHERE project_id = ? AND title = ?").bind(PROJECT, title).first<{ status: string }>())?.status;
  const run = async (title: string) =>
    h.db.prepare("SELECT r.status, r.note FROM workflow_runs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = ? AND t.title = ? ORDER BY r.created_at DESC LIMIT 1").bind(PROJECT, title).first<{ status: string; note: string | null }>();

  /** The team plans an initiative that is in planning as one sprint; the plan then waits for approval. */
  async function plan(initiativeId: string, tickets: PlanTicket[]) {
    await finish(initiativeId, "Ziel.\nÜbergabe:\n- klar");
    const draft = { epics: [{ key: "auth", title: "Anmeldung", goal: "Kunden können sich anmelden.", tickets }], sprints: [{ name: "Sprint 1", goal: "Kunden melden sich an.", tickets: tickets.map((entry) => entry.key) }] };
    const filed = await fileMachinePlan(env, { tenantId: "owner", agentId: "product-owner", projectId: PROJECT, initiativeId }, `Plan.\nÜbergabe:\n- ein Sprint\n\n\`\`\`plan\n${JSON.stringify(draft)}\n\`\`\``);
    await finish(initiativeId, (filed as { text: string }).text);
  }

  /** Ugur's wish, planned by the team as one sprint; the plan waits for approval. */
  async function planned(tickets: PlanTicket[]) {
    const created = await h.request("/api/initiatives", { method: "POST", body: { projectId: PROJECT, title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihr Passwort zurücksetzen können." } });
    const initiativeId = (created.body as { initiativeId: string }).initiativeId;
    await plan(initiativeId, tickets);
    return initiativeId;
  }

  /** The team delivers a ticket: a pull request from its branch, a green run of its head, and a QA that passes. */
  async function deliver(title: string, branch: string) {
    const taskId = await idOf(title);
    const implement = (await stepOf(taskId))!;
    await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES (?, 'owner', 'developer', ?, 'repo_open_pull_request', ?, 'approved')")
      .bind(`pr-${branch}`, implement.thread_id, JSON.stringify({ args: { branch } })).run();
    await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'code_verified', ?)")
      .bind(implement.thread_id, JSON.stringify({ way: "node", state: "passed", ref: branch, commit: PULLS[branch]!.sha })).run();
    await finish(taskId, `PR #${PULLS[branch]!.number}\nÜbergabe:\n- PR #${PULLS[branch]!.number}`);
    const qa = (await stepOf(taskId))!;
    await h.db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'pass', summary = 'ok' WHERE thread_id = ?").bind(qa.thread_id).run();
    // QA showed every claim of the ticket's contract (H5b); without that the platform does not merge.
    await h.db.prepare("UPDATE task_claims SET state = 'passed', proof = 'Lauf grün' WHERE task_id = ?").bind(taskId).run();
    await stepFinished(env, { tenantId: "owner", threadId: qa.thread_id, outcome: "done", output: "{\"verdict\":\"pass\"}" });
  }

  const mode = (chosen: string, headers: Record<string, string> = OWNER) => h.request(`/api/projects/${PROJECT}/mode`, { method: "PUT", body: { mode: chosen }, headers });
  const view = async (projectId = PROJECT) =>
    ((await h.request("/api/autopilot")).body as { projects: { projectId: string; mode: string; autonomy: string; ownerMerges: boolean; enabled: boolean; lastNote: string | null }[] }).projects.find((entry) => entry.projectId === projectId)!;
  /** The steps the autopilot took in the project, oldest first. */
  const ledger = async () => (await h.db.rows<{ move: string }>(`SELECT move FROM autopilot_log WHERE project_id = '${PROJECT}' AND outcome = 'done' ORDER BY id`)).map((row) => row.move);
  return { ...h, env, merges, chats, plan, planned, deliver, finish, idOf, statusOf, run, stepOf, mode, view, ledger };
}
