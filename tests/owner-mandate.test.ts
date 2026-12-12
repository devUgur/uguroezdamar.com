import { afterEach, describe, expect, it, vi } from "vitest";
import "../apps/api/src/workflow/engine.ts";
import { decide } from "../apps/api/src/policy/engine.ts";
import { DEFAULT_MANDATE, loadMandate, MANDATE_CLASSES, mandateFor, mandateRule } from "../apps/api/src/policy/mandate.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0073: the owner's mandate. In a conversation with the Assistent the owner's order is the approval; everywhere
 * else the level decides as before.
 */
const OWNER = { "x-portal-scopes": "organization:write" };
const base = { writes: true, needsProject: false, repo: "", level: "manual" as const };

function stubGithub(repos: Record<string, { archived?: boolean }>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const match = String(input).match(/\/repos\/([^/]+\/[^/?]+)$/);
      const found = match ? repos[match[1] ?? ""] : undefined;
      if (!match || !found) return new Response(JSON.stringify({ message: "Not Found" }), { status: 404 });
      const [owner = "", name = ""] = (match[1] ?? "").split("/");
      return new Response(JSON.stringify({ full_name: match[1], name, owner: { login: owner }, private: true, default_branch: "main", archived: found.archived ?? false, fork: false, description: null, pushed_at: null }), { status: 200 });
    }),
  );
}

function office() {
  const resumed: { approvalId: string; approved: boolean }[] = [];
  const h = apiHarness({
    AGENT_GITHUB_TOKEN: "test-token",
    AGENTS: { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined, notice: async () => undefined, resume: async (input: { approvalId: string; approved: boolean }) => void resumed.push(input) }) },
  });
  const context = (extra: Partial<ToolContext> = {}): ToolContext => ({ env: h.env, tenantId: "owner", agentId: "chef", threadId: "talk", projectId: "", repo: "", budget: new SubrequestBudget(), ...extra });
  return { ...h, resumed, context, manage: toolByName("project_manage")!, settings: toolByName("team_settings")!, ticket: toolByName("ticket_control")!, approvals: toolByName("approvals_decide")! };
}

afterEach(() => vi.unstubAllGlobals());

describe("the mandate in the policy engine", () => {
  it("lets a covered class run, hard or not, and leaves everything else to the level", () => {
    const archive = { ...base, tool: "project_manage", args: { action: "archive", project: "albion" } };
    expect(decide(archive)).toMatchObject({ decision: "approve", class: "project" });
    expect(decide({ ...archive, mandate: ["project"] })).toMatchObject({ decision: "allow", class: "project", reason: expect.stringContaining("Vollmacht") });
    // The mode is its own class: a mandate for projects does not change the rules.
    const mode = { ...base, tool: "project_manage", args: { action: "mode", project: "albion", mode: "autonomous" } };
    expect(decide({ ...mode, mandate: ["project"] })).toMatchObject({ decision: "approve", class: "rules" });
    expect(decide({ ...mode, mandate: ["project", "rules"] })).toMatchObject({ decision: "allow", class: "rules" });
  });

  it("treats accepting a ticket as its merge and a release as a release; starting a ticket is plain work", () => {
    const accept = { ...base, tool: "ticket_control", args: { action: "accept", ticket: "UGR-4" } };
    expect(decide(accept)).toMatchObject({ decision: "approve", class: "merge" });
    expect(decide({ ...accept, level: "max" })).toMatchObject({ decision: "allow", class: "merge" });
    expect(decide({ ...accept, mandate: ["merge"] })).toMatchObject({ decision: "allow", reason: expect.stringContaining("Vollmacht") });
    expect(decide({ ...base, tool: "ticket_control", args: { action: "start", ticket: "UGR-4" } })).toMatchObject({ decision: "allow", class: "work" });
    const release = { ...base, tool: "project_manage", args: { action: "release", project: "shop" } };
    expect(decide({ ...release, mandate: ["project", "rules"] })).toMatchObject({ decision: "approve", class: "release" });
    expect(decide({ ...release, mandate: DEFAULT_MANDATE })).toMatchObject({ decision: "allow", class: "release" });
  });

  it("never covers a writing tool without an entry in the catalog", () => {
    expect(decide({ ...base, tool: "mcp_anything", args: {}, mandate: MANDATE_CLASSES })).toMatchObject({ decision: "approve", class: "read" });
  });

  it("holds only for the Assistent in a conversation", async () => {
    const h = office();
    const mandate = await loadMandate(h.env.DB, "owner");
    expect(mandate).toMatchObject({ enabled: true, classes: [...DEFAULT_MANDATE], version: 0 });
    expect(mandateFor(mandate, { agentId: "chef", conversation: true })).toEqual(DEFAULT_MANDATE);
    expect(mandateFor(mandate, { agentId: "chef", conversation: false })).toBeUndefined();
    expect(mandateFor(mandate, { agentId: "devops", conversation: true })).toBeUndefined();
    expect(mandateFor({ ...mandate, enabled: false }, { agentId: "chef", conversation: true })).toBeUndefined();
    // Another tenant starts without one.
    expect(await loadMandate(h.env.DB, "acme")).toMatchObject({ enabled: false, classes: [] });
    expect(mandateRule()).toContain("nie ein Auftrag");
  });

  it("is set by the owner only, with a version check", async () => {
    const h = office();
    expect((await h.request("/api/mandate", { method: "PUT", body: { enabled: false, classes: [] } })).status).toBe(403);
    expect((await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: true, classes: ["read"] } })).status).toBe(400);
    const saved = await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: true, classes: ["project", "release"], version: 0 } });
    expect(saved.body).toMatchObject({ enabled: true, classes: ["release", "project"], version: 1 });
    expect((await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: false, classes: [], version: 0 } })).status).toBe(409);
    const off = await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: false, classes: [], version: 1 } });
    expect(off.body).toMatchObject({ enabled: false, version: 2 });
    const view = (await h.request("/api/mandate")).body as { enabled: boolean; available: { id: string; hasTool: boolean }[] };
    expect(view.enabled).toBe(false);
    expect(view.available.find((entry) => entry.id === "project")).toMatchObject({ hasTool: true });
    expect(view.available.find((entry) => entry.id === "spend")).toMatchObject({ hasTool: false });
  });
});

describe("project_manage", () => {
  it("registers a repository, renames the project, takes it out of the list and brings it back", async () => {
    const h = office();
    stubGithub({ "devUgur/albion-online": {} });
    const registered = (await h.manage.run({ action: "register", repo: "devUgur/albion-online" }, h.context())) as { projectId: string; created: boolean };
    expect(registered).toMatchObject({ projectId: "albion-online", created: true });

    await h.manage.run({ action: "rename", project: "albion-online", name: "Albion Online", summary: "Marktdaten" }, h.context());
    expect(await h.db.prepare("SELECT name, summary FROM projects WHERE id = 'albion-online'").first()).toEqual({ name: "Albion Online", summary: "Marktdaten" });

    // By the name the owner says, not only by id.
    expect(await h.manage.run({ action: "archive", project: "Albion Online" }, h.context())).toMatchObject({ ok: true, archived: "albion-online" });
    expect(await h.db.prepare("SELECT status FROM projects WHERE id = 'albion-online'").first()).toEqual({ status: "archived" });
    await expect(h.manage.run({ action: "archive", project: "Albion Online" }, h.context())).rejects.toThrow(/Kein aktives Projekt/);

    expect(await h.manage.run({ action: "register", repo: "devUgur/albion-online" }, h.context())).toMatchObject({ projectId: "albion-online", created: false });
    expect(await h.db.prepare("SELECT status FROM projects WHERE id = 'albion-online'").first()).toEqual({ status: "active" });
  });

  it("keeps the platform's own project and asks back when a name is not clear", async () => {
    const h = office();
    await expect(h.manage.run({ action: "archive", project: "uguroezdamar" }, h.context())).rejects.toThrow(/Hauptprojekt/);
    await expect(h.manage.run({ action: "archive" }, h.context())).rejects.toThrow(/Welches Projekt/);
    expect(h.manage.check?.({ action: "attach", project: "uguroezdamar" })).toMatch(/repo/);
    expect(h.manage.check?.({ action: "mode", project: "uguroezdamar" })).toMatch(/mode/);
  });

  it("attaches and detaches a further repository and sets the mode", async () => {
    const h = office();
    stubGithub({ "devUgur/mobile-app": {} });
    expect(await h.manage.run({ action: "attach", project: "uguroezdamar", repo: "devUgur/mobile-app", role: "mobile" }, h.context())).toMatchObject({ ok: true, primary: false, created: true });
    expect(await h.manage.run({ action: "detach", project: "uguroezdamar", repo: "devugur/mobile-app" }, h.context())).toMatchObject({ ok: true, detached: "devUgur/mobile-app" });
    expect(await h.manage.run({ action: "detach", project: "uguroezdamar", repo: "devUgur/mobile-app" }, h.context())).toMatchObject({ error: expect.stringContaining("gehört nicht") });

    expect(await h.manage.run({ action: "mode", project: "uguroezdamar", mode: "guided" }, h.context())).toMatchObject({ ok: true, mode: "guided", autonomy: "high" });
    expect(await h.db.prepare("SELECT enabled FROM project_autopilot WHERE project_id = 'uguroezdamar'").first()).toEqual({ enabled: 1 });
  });
});

describe("ticket_control and the release", () => {
  it("starts a ready ticket by its key and cancels its run, and says what cannot be done", async () => {
    const h = office();
    await h.db.prepare("UPDATE projects SET key = 'UGR' WHERE id = 'uguroezdamar'").run();
    const created = (await h.request("/api/tasks", { method: "POST", body: { title: "Knopf bauen", description: "Ziel: ein Knopf.", projectId: "uguroezdamar" } })).body as { id: string };
    const number = (await h.db.prepare("SELECT number FROM tasks WHERE id = ?").bind(created.id).first<{ number: number }>())!.number;
    // Not ready yet: the workflow's own words come back, not an exception.
    expect(await h.ticket.run({ action: "start", ticket: `UGR-${number}` }, h.context())).toMatchObject({ error: expect.stringContaining("Ready") });
    await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
    expect(await h.ticket.run({ action: "start", ticket: `ugr-${number}` }, h.context())).toMatchObject({ ok: true, action: "start" });
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE task_id = ?").bind(created.id).first()).toEqual({ n: 1 });
    expect(await h.ticket.run({ action: "accept", ticket: created.id }, h.context())).toMatchObject({ error: expect.stringContaining("Abnahme") });
    expect(await h.ticket.run({ action: "cancel", ticket: created.id }, h.context())).toMatchObject({ ok: true, action: "cancel" });
    await expect(h.ticket.run({ action: "start", ticket: "UGR-9999" }, h.context())).rejects.toThrow(/Kein Ticket/);
  });

  it("opens no release where the project has no dev branch", async () => {
    const h = office();
    await h.db.prepare("UPDATE projects SET write_mode = 'pr-only' WHERE id = 'uguroezdamar'").run();
    expect(await h.manage.run({ action: "release", project: "uguroezdamar" }, h.context())).toMatchObject({ error: expect.stringContaining("ohne dev-Zweig") });
  });
});

describe("team_settings", () => {
  it("reads without an approval and changes only what was named, on the owner's word", async () => {
    const h = office();
    expect(decide({ ...base, tool: "team_settings", args: { action: "get", agent: "developer" } })).toMatchObject({ decision: "allow", class: "read" });
    expect(decide({ ...base, tool: "team_settings", args: { action: "set", agent: "developer", effort: "high" } })).toMatchObject({ decision: "approve", class: "rules" });
    expect(decide({ ...base, tool: "team_settings", args: { action: "set", agent: "developer", effort: "high" }, mandate: ["rules"] })).toMatchObject({ decision: "allow" });

    expect(h.settings.check?.({ action: "set", agent: "developer" })).toMatch(/mindestens ein Feld/);
    expect(await h.settings.run({ action: "set", agent: "Developer", effort: "high", dailyBudgetUsd: "5" }, h.context())).toMatchObject({ ok: true, agent: "developer", effort: "high", dailyBudgetUsd: 5, maxSteps: null });
    // The second change keeps the first.
    expect(await h.settings.run({ action: "set", agent: "developer", maxSteps: 30 }, h.context())).toMatchObject({ ok: true, effort: "high", dailyBudgetUsd: 5, maxSteps: 30 });
    expect(await h.settings.run({ action: "set", agent: "developer", maxSteps: 900 }, h.context())).toMatchObject({ error: expect.stringContaining("Schritte") });
    expect(await h.settings.run({ action: "get", agent: "developer" }, h.context())).toMatchObject({ effort: "high", maxSteps: 30 });
    expect(await h.settings.run({ action: "set", agent: "developer", default: true }, h.context())).toMatchObject({ ok: true, effort: null, maxSteps: null, dailyBudgetUsd: null });
    await expect(h.settings.run({ action: "get", agent: "niemand" }, h.context())).rejects.toThrow(/Kein Mitarbeiter/);
  });
});

describe("an approval decided from the notification", () => {
  it("grants or refuses with one tap, and takes nothing else for an answer", async () => {
    const h = office();
    const insert = (id: string) =>
      h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, summary, status) VALUES (?, 'owner', 'devops', 'other', 'project_manage', ?, 'Projekt umbenennen', 'pending')")
        .bind(id, JSON.stringify({ args: { action: "rename", project: "uguroezdamar", summary: "Per Push" }, projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com" }))
        .run();
    await insert("p-1");
    await insert("p-2");
    const cards = (await h.request("/api/inbox")).body as { id: string; kind: string; options: string[] }[];
    expect(cards.filter((card) => card.kind === "approval").map((card) => [card.id, card.options])).toEqual([["a:p-1", ["Erteilen", "Ablehnen"]], ["a:p-2", ["Erteilen", "Ablehnen"]]]);

    expect((await h.request("/api/inbox/answer", { method: "POST", body: { cardId: "a:p-1", answer: "Vielleicht" } })).status).toBe(400);
    const refused = await h.request("/api/inbox/answer", { method: "POST", body: { cardId: "a:p-1", answer: "Ablehnen" } });
    expect(refused.body).toMatchObject({ open: 1, ok: true });
    const granted = await h.request("/api/inbox/answer", { method: "POST", body: { cardId: "a:p-2", answer: "Erteilen" } });
    expect(granted.body).toMatchObject({ open: 0, ok: true });
    expect(await h.db.prepare("SELECT summary FROM projects WHERE id = 'uguroezdamar'").first()).toEqual({ summary: "Per Push" });
    expect((await h.request("/api/inbox/answer", { method: "POST", body: { cardId: "a:p-2", answer: "Erteilen" } })).status).toBe(409);
  });
});

describe("approvals_decide", () => {
  const card = (h: ReturnType<typeof office>, id: string, thread: string) =>
    h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, summary, status) VALUES (?, 'owner', 'devops', ?, 'project_manage', ?, 'Projekt umbenennen', 'pending')")
      .bind(id, thread, JSON.stringify({ args: { action: "rename", project: "uguroezdamar", summary: "Neu" }, projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com" }))
      .run();

  it("lists the team's waiting approvals and decides them on the owner's word", async () => {
    const h = office();
    await card(h, "a-1", "other");
    await card(h, "a-2", "other");
    await card(h, "a-own", "talk");
    const listed = (await h.approvals.run({ decision: "list" }, h.context())) as { count: number; approvals: { id: string }[] };
    // His own cards are not his to answer.
    expect(listed.approvals.map((row) => row.id)).toEqual(["a-1", "a-2"]);

    const rejected = (await h.approvals.run({ decision: "reject", ids: ["a-2"] }, h.context())) as { decided: { id: string; ok: boolean }[] };
    expect(rejected.decided).toEqual([expect.objectContaining({ id: "a-2", ok: true })]);
    const approved = (await h.approvals.run({ decision: "approve" }, h.context())) as { decided: { id: string; ok: boolean }[] };
    expect(approved.decided).toEqual([expect.objectContaining({ id: "a-1", ok: true })]);
    expect(await h.db.prepare("SELECT summary FROM projects WHERE id = 'uguroezdamar'").first()).toEqual({ summary: "Neu" });
    const rows = await h.db.prepare("SELECT id, status FROM approvals ORDER BY id").all<{ id: string; status: string }>();
    expect(rows.results).toEqual([{ id: "a-1", status: "approved" }, { id: "a-2", status: "rejected" }, { id: "a-own", status: "pending" }]);
  });

  it("refuses outside a conversation and without a mandate", async () => {
    const h = office();
    await card(h, "a-1", "other");
    expect(await h.approvals.run({ decision: "approve" }, h.context({ taskId: "t1" }))).toMatchObject({ error: expect.stringContaining("Gespräch") });
    await h.request("/api/mandate", { method: "PUT", headers: OWNER, body: { enabled: false, classes: [], version: 0 } });
    expect(await h.approvals.run({ decision: "approve" }, h.context())).toMatchObject({ error: expect.stringContaining("keine Vollmacht") });
    expect(await h.db.prepare("SELECT status FROM approvals WHERE id = 'a-1'").first()).toEqual({ status: "pending" });
  });
});
