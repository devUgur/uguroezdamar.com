import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureProjectKeys, issueTitle, keyProblem, parseTaskKey, suggestKey, taskKey, titleFromIssue } from "../apps/api/src/trace/keys.ts";
import { apiHarness } from "./_helpers/api-env.ts";

const OWNER = { "x-portal-scopes": "providers:write,github:write" };

afterEach(() => vi.unstubAllGlobals());

describe("project keys from names (ADR 0062, N1)", () => {
  it("takes initials of several words and first letter plus consonants of one word", () => {
    const none = new Set<string>();
    expect(suggestKey("uguroezdamar.com", none)).toBe("UGR");
    expect(suggestKey("ViralSync", none)).toBe("VS");
    expect(suggestKey("video-lab", none)).toBe("VL");
    expect(suggestKey("devUgur/agentic-office-platform", none)).toBe("AOP");
    expect(suggestKey("Größenrechner", none)).toBe("GRS");
    expect(suggestKey("3d-world", none)).toBe("DW");
    expect(suggestKey("a", none)).toBe("AP");
  });

  it("moves to a number when the key is taken or blocked", () => {
    expect(suggestKey("uguroezdamar", new Set(["UGR"]))).toBe("UGR2");
    expect(suggestKey("uguroezdamar", new Set(["UGR", "UGR2"]))).toBe("UGR3");
    // SHA-256 must never read as a ticket, so SHA is no key.
    expect(suggestKey("sha", new Set())).toBe("SH");
    expect(suggestKey("Super Hero App", new Set())).toBe("SHA2");
  });

  it("checks the format and the blocked words", () => {
    expect(keyProblem("UGR")).toBeNull();
    expect(keyProblem("A1")).toBeNull();
    for (const bad of ["U", "1AB", "TOOLONG", "UG-R", "ugr"]) expect(keyProblem(bad), bad).not.toBeNull();
    for (const blocked of ["UTF", "SHA", "ISO", "PR"]) expect(keyProblem(blocked), blocked).toMatch(/gesperrt/);
  });

  it("reads and writes ticket keys and issue titles", () => {
    expect(taskKey("UGR", 42)).toBe("UGR-42");
    expect(taskKey(null, 42)).toBeNull();
    expect(taskKey("UGR", null)).toBeNull();
    expect(parseTaskKey("ugr-42")).toEqual({ key: "UGR", number: 42 });
    for (const bad of ["UGR42", "UGR-", "UGR-0", "-42", "U-1", "UGR-42x"]) expect(parseTaskKey(bad), bad).toBeNull();
    expect(issueTitle("UGR-42", "Login reparieren")).toBe("UGR-42: Login reparieren");
    expect(issueTitle(null, "Login reparieren")).toBe("Login reparieren");
    expect(titleFromIssue("UGR-42: Login reparieren")).toBe("Login reparieren");
    expect(titleFromIssue("Kein Schlüssel: davor")).toBe("Kein Schlüssel: davor");
  });
});

describe("ticket numbers and keys in the API", () => {
  async function createTask(h: ReturnType<typeof apiHarness>, title: string, projectId = "uguroezdamar") {
    const created = await h.request("/api/tasks", { method: "POST", body: { title, projectId } });
    expect(created.status).toBe(201);
    return created.body as { id: string; number: number; key: string | null };
  }

  it("numbers tickets per project without gaps and shows the key once the project has one", async () => {
    const h = apiHarness();
    const projects = await h.request("/api/projects");
    expect(projects.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: "uguroezdamar", key: "UGR" })]));
    const first = await createTask(h, "Erstes Ticket");
    const second = await createTask(h, "Zweites Ticket");
    expect([first.number, second.number]).toEqual([1, 2]);
    expect([first.key, second.key]).toEqual(["UGR-1", "UGR-2"]);

    await h.db.exec("INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('viral', 'owner', 'ViralSync', 'devUgur/viralsync', 'active')");
    const other = await createTask(h, "Anderes Projekt", "viral");
    // Its own counter; no key yet until the project list gives it one.
    expect(other).toMatchObject({ number: 1, key: null });
    await ensureProjectKeys(h.env, "owner");
    const listed = (await h.request("/api/tasks?project=viral")).body as { key: string | null }[];
    expect(listed.map((task) => task.key)).toEqual(["VS-1"]);
  });

  it("hands out distinct numbers to tickets created at the same moment", async () => {
    const h = apiHarness();
    const created = await Promise.all(Array.from({ length: 8 }, (_, index) => createTask(h, `Parallel ${index}`)));
    expect(new Set(created.map((task) => task.number)).size).toBe(8);
    expect((await h.db.one<{ next_number: number }>("SELECT next_number FROM projects WHERE id = 'uguroezdamar'"))?.next_number).toBe(9);
  });

  it("lets only the owner change a key and keeps the old one as an alias", async () => {
    const h = apiHarness();
    await h.request("/api/projects");
    const task = await createTask(h, "Ticket vor der Umbenennung");

    expect((await h.request("/api/projects/uguroezdamar/key", { method: "PUT", body: { key: "WEB" } })).status).toBe(403);
    expect((await h.request("/api/projects/uguroezdamar/key", { method: "PUT", body: { key: "utf" }, headers: OWNER })).status).toBe(400);
    const changed = await h.request("/api/projects/uguroezdamar/key", { method: "PUT", body: { key: "web" }, headers: OWNER });
    expect(changed).toMatchObject({ status: 200, body: { key: "WEB", previous: "UGR" } });

    // The new key in every answer, the old one still finds the ticket.
    expect(((await h.request(`/api/tasks/by-key/WEB-${task.number}`)).body as { id: string; key: string }).key).toBe(`WEB-${task.number}`);
    expect(((await h.request(`/api/tasks/by-key/ugr-${task.number}`)).body as { id: string }).id).toBe(task.id);
    expect((await h.request("/api/tasks/by-key/WEB-999")).status).toBe(404);
    expect((await h.request("/api/tasks/by-key/nonsense")).status).toBe(404);

    // Another project can neither take the key nor the old alias.
    await h.db.exec("INSERT INTO projects (id, tenant_id, name, repo, status, key) VALUES ('viral', 'owner', 'ViralSync', 'devUgur/viralsync', 'active', 'VS')");
    expect((await h.request("/api/projects/viral/key", { method: "PUT", body: { key: "WEB" }, headers: OWNER })).status).toBe(409);
    expect((await h.request("/api/projects/viral/key", { method: "PUT", body: { key: "UGR" }, headers: OWNER })).status).toBe(409);

    // Taking back the own old key turns the alias into the key again.
    expect((await h.request("/api/projects/uguroezdamar/key", { method: "PUT", body: { key: "UGR" }, headers: OWNER })).body).toMatchObject({ key: "UGR", previous: "WEB" });
    const aliases = await h.db.rows<{ key: string }>("SELECT key FROM project_key_aliases WHERE tenant_id = 'owner' ORDER BY key");
    expect(aliases.map((alias) => alias.key)).toEqual(["WEB"]);
  });

  it("writes the key in front of the issue title and does not mirror it back into the ticket", async () => {
    const h = apiHarness({ AGENT_GITHUB_TOKEN: "token" });
    await h.request("/api/projects");
    const task = await createTask(h, "Login reparieren");
    const sent: { title?: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body ?? "{}")) as { title?: string });
      return Response.json({ number: 7, html_url: "https://github.com/devUgur/uguroezdamar.com/issues/7", state: "open", updated_at: "2026-12-03T10:00:00Z" });
    }));
    const synced = await h.request(`/api/tasks/${task.id}/github`, { method: "POST", headers: OWNER });
    expect(synced.status).toBe(200);
    expect(sent[0]?.title).toBe(`UGR-${task.number}: Login reparieren`);
  });
});
