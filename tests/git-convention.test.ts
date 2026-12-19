import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { githubTools } from "../apps/api/src/tools/github.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { foreignTicketKey, slugOf, ticketBranch, ticketOf, ticketPullBody, ticketPullTitle, withTicketTrailer } from "../apps/api/src/trace/convention.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { parseRefs } from "../apps/api/src/trace/refs.ts";
// @ts-expect-error: a plain .mjs of the hook, without types.
import { namesTicket, SKIPPED_SOURCES, ticketFor } from "../tooling/git-hooks/prepare-commit-msg.mjs";
import { apiHarness } from "./_helpers/api-env.ts";

afterEach(() => vi.unstubAllGlobals());

describe("the convention the platform writes (ADR 0062, N4)", () => {
  it("names a ticket's branch from its key and title", () => {
    expect(slugOf("Größe des Logins prüfen!")).toBe("grosse-des-logins-prufen");
    expect(ticketBranch({ key: "UGR-42", title: "Login reparieren" })).toBe("agent/UGR-42-login-reparieren");
    expect(ticketBranch({ key: "UGR-7", title: "!!!" })).toBe("agent/UGR-7-ticket");
    expect(slugOf("a".repeat(60))).toHaveLength(40);
  });

  it("adds a Refs trailer once, into the message's trailer block", () => {
    expect(withTicketTrailer("Login reparieren", "UGR-42")).toBe("Login reparieren\n\nRefs: UGR-42");
    expect(withTicketTrailer("Login reparieren\n\nDer Knopf war tot.\n", "UGR-42")).toBe("Login reparieren\n\nDer Knopf war tot.\n\nRefs: UGR-42");
    expect(withTicketTrailer("Login\n\nCo-authored-by: Ada <ada@example.com>", "UGR-42")).toBe("Login\n\nRefs: UGR-42\nCo-authored-by: Ada <ada@example.com>");
    for (const named of ["UGR-42: Login", "Login\n\nCloses UGR-42", "Login\n\nRefs: UGR-42"]) expect(withTicketTrailer(named, "UGR-42")).toBe(named);
    // Another ticket named is not this one.
    expect(withTicketTrailer("Login wie UGR-41", "UGR-42")).toBe("Login wie UGR-41\n\nRefs: UGR-42");
    // What the mirror reads back.
    expect(parseRefs(withTicketTrailer("Login", "UGR-42"), new Set(["UGR"]))).toEqual([{ key: "UGR", number: 42, action: "ref", source: "trailer" }]);
  });

  it("puts the key in front of the pull request title and closes the ticket in its text", () => {
    expect(ticketPullTitle("Login reparieren", "UGR-42")).toBe("UGR-42: Login reparieren");
    expect(ticketPullTitle("UGR-42: Login reparieren", "UGR-42")).toBe("UGR-42: Login reparieren");
    expect(ticketPullTitle("[UGR-42] Login reparieren", "UGR-42")).toBe("UGR-42: Login reparieren");
    expect(ticketPullBody("Was und warum.", "UGR-42", "https://office-dev.uguroezdamar.com/")).toBe("Was und warum.\n\nCloses UGR-42\n\nTicket im Office: https://office-dev.uguroezdamar.com/t/UGR-42");
    expect(ticketPullBody("Fixes UGR-42.", "UGR-42", null)).toBe("Fixes UGR-42.");
    expect(ticketPullBody("Nennt UGR-42 nur.", "UGR-42", null)).toBe("Nennt UGR-42 nur.\n\nCloses UGR-42");
    // An initiative's design (O4) only refers to it: an initiative is done when its tickets are.
    expect(ticketPullBody("Entwurf.", "UGR-7", null, false)).toBe("Entwurf.\n\nRefs UGR-7");
  });
});

describe("the agents' commit and pull request tools", () => {
  async function setup() {
    const h = apiHarness({ AGENT_GITHUB_TOKEN: "token", OFFICE_ORIGIN: "https://office-dev.uguroezdamar.com" });
    await h.db.prepare("UPDATE projects SET repo = 'devUgur/uguroezdamar.com', default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").run();
    await ensureProjectKeys(h.env, "owner");
    const task = (await h.request("/api/tasks", { method: "POST", body: { title: "Login reparieren", projectId: "uguroezdamar" } })).body as { id: string; key: string };
    const sent: { method: string; path: string; body: Record<string, unknown> | null }[] = [];
    let created = false;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
      sent.push({ method: init?.method ?? "GET", path: url.pathname, body });
      const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
      if (url.pathname.endsWith("/git/ref/heads/dev")) return json({ object: { sha: "a".repeat(40) } });
      if (url.pathname.includes("/git/ref/heads/agent/")) return created ? json({ object: { sha: "c".repeat(40) } }) : json({ message: "Not Found" }, 404);
      if (url.pathname.endsWith("/git/refs") && init?.method === "POST") created = true;
      if (url.pathname.endsWith(`/git/commits/${"a".repeat(40)}`)) return json({ tree: { sha: "t".repeat(40) } });
      if (url.pathname.endsWith("/git/trees")) return json({ sha: "u".repeat(40) });
      if (url.pathname.endsWith("/git/commits")) return json({ sha: "c".repeat(40), html_url: "https://github.com/x/commit/c" });
      if (url.pathname.endsWith("/pulls") && init?.method === "POST") return json({ number: 9, html_url: "https://github.com/x/pull/9" });
      if (url.pathname.endsWith("/pulls")) return json([]);
      return json({});
    }));
    const context = (taskId?: string): ToolContext => ({ env: h.env, tenantId: "owner", agentId: "developer", projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com", taskId, budget: new SubrequestBudget() });
    const tool = (name: string) => githubTools.find((entry) => entry.spec.name === name)!;
    return { h, task, sent, context, tool };
  }

  it("writes the ticket's key into the commit and the pull request, whatever the model wrote", async () => {
    const { task, sent, context, tool } = await setup();
    expect(task.key).toBe("UGR-1");
    await tool("repo_commit_files").run({ branch: "agent/UGR-1-login-reparieren", message: "Login reparieren", files: [{ path: "a.txt", content: "x" }] }, context(task.id));
    expect(sent.find((call) => call.path.endsWith("/git/commits") && call.method === "POST")?.body).toMatchObject({ message: "Login reparieren\n\nRefs: UGR-1" });
    await tool("repo_open_pull_request").run({ branch: "agent/UGR-1-login-reparieren", title: "Login reparieren", body: "Der Knopf ging nicht." }, context(task.id));
    const pull = sent.find((call) => call.path.endsWith("/pulls") && call.method === "POST")?.body;
    expect(pull).toMatchObject({ title: "UGR-1: Login reparieren", base: "dev" });
    expect(String(pull?.body)).toContain("Closes UGR-1\n\nTicket im Office: https://office-dev.uguroezdamar.com/t/UGR-1");
  });

  it("leaves a commit without a ticket and a release pull request as they are", async () => {
    const { sent, context, tool, task } = await setup();
    await tool("repo_commit_files").run({ branch: "agent/aufraeumen", message: "Aufräumen", files: [{ path: "a.txt", content: "x" }] }, context());
    expect(sent.find((call) => call.path.endsWith("/git/commits") && call.method === "POST")?.body).toMatchObject({ message: "Aufräumen" });
    await tool("repo_open_pull_request").run({ branch: "dev", title: "Release", body: "Alles von dev." }, context(task.id));
    expect(sent.find((call) => call.path.endsWith("/pulls") && call.method === "POST")?.body).toMatchObject({ title: "Release", base: "main" });
  });

  it("keeps a ticket's work off the branch of another ticket (MNP-13 on MNP-10's branch, 03.12.2026)", async () => {
    const { sent, context, tool, task } = await setup();
    const own = { key: "UGR-1", title: "Login", closes: true };
    expect(foreignTicketKey("agent/UGR-10-startseite", own)).toBe("UGR-10");
    expect(foreignTicketKey("agent/ugr-10", own)).toBe("UGR-10");
    for (const branch of ["agent/UGR-1-login", "agent/UGR-1", "agent/UGR-10x", "agent/entwurf-12345678", "agent/MNP-10-andere-projekt", "agent/aufraeumen"]) expect(foreignTicketKey(branch, own)).toBeNull();

    await expect(tool("repo_commit_files").run({ branch: "agent/UGR-10-startseite", message: "Startseite", files: [{ path: "index.html", content: "x" }] }, context(task.id)))
      .rejects.toThrow(/gehört zu UGR-10, nicht zu deinem Ticket UGR-1\. Arbeite auf agent\/UGR-1-login-reparieren/);
    await expect(tool("repo_open_pull_request").run({ branch: "agent/UGR-10-startseite", title: "Startseite", body: "x" }, context(task.id))).rejects.toThrow(/gehört zu UGR-10/);
    expect(sent.filter((call) => call.method === "POST")).toEqual([]);
    // Without a ticket, as in a chat, the branch is the agent's choice.
    await tool("repo_commit_files").run({ branch: "agent/UGR-10-startseite", message: "Startseite", files: [{ path: "index.html", content: "x" }] }, context());
  });

  it("knows no key while the project has none", async () => {
    const { h, task } = await setup();
    expect(await ticketOf(h.env, "owner", task.id)).toEqual({ key: "UGR-1", title: "Login reparieren", closes: true });
    await h.db.prepare("UPDATE projects SET key = NULL WHERE id = 'uguroezdamar'").run();
    expect(await ticketOf(h.env, "owner", task.id)).toBeNull();
    expect(await ticketOf(h.env, "owner", null)).toBeNull();
  });
});

describe("the prepare-commit-msg hook for people", () => {
  it("takes the chosen ticket, else the branch's, and leaves named and merged messages alone", () => {
    expect(ticketFor("ugr-42", "main")).toBe("UGR-42");
    expect(ticketFor("", "agent/UGR-7-login")).toBe("UGR-7");
    expect(ticketFor(null, "feature/ugr-9_rand")).toBe("UGR-9");
    expect(ticketFor("", "main")).toBeNull();
    expect(ticketFor("nonsense", "dev")).toBeNull();
    expect(namesTicket("Login\n\n# UGR-42 in a comment does not count")).toBe(false);
    expect(namesTicket("UGR-42: Login")).toBe(true);
    expect(namesTicket("UTF-8 umstellen")).toBe(true);
    expect([...SKIPPED_SOURCES].sort()).toEqual(["commit", "merge", "squash"]);
  });

  it("adds the trailer in a real commit and never blocks one", () => {
    const repo = mkdtempSync(join(tmpdir(), "ugur-hook-"));
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: repo, encoding: "utf8" }).trim();
    try {
      git("init", "-q", "-b", "agent/UGR-7-login");
      git("config", "core.hooksPath", resolve(import.meta.dirname, "../tooling/git-hooks"));
      git("commit", "-q", "--allow-empty", "-m", "Login reparieren");
      expect(git("log", "-1", "--format=%B")).toBe("Login reparieren\n\nRefs: UGR-7");
      git("commit", "-q", "--allow-empty", "-m", "UGR-8: anderes Ticket");
      expect(git("log", "-1", "--format=%B")).toBe("UGR-8: anderes Ticket");
      git("config", "ugur.ticket", "UGR-9");
      git("commit", "-q", "--allow-empty", "-m", "Mit gewähltem Ticket");
      expect(git("log", "-1", "--format=%B")).toBe("Mit gewähltem Ticket\n\nRefs: UGR-9");
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
