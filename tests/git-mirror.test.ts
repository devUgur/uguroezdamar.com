import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ciStateOf } from "../apps/api/src/github/events/check-suite.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { cherryPickedFrom, coAuthors, parseBranch, parseRefs, revertOf, withoutAddresses } from "../apps/api/src/trace/refs.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";

const KEYS = new Set(["UGR", "VS"]);
const REPO = "devUgur/uguroezdamar.com";

afterEach(() => vi.unstubAllGlobals());

describe("ticket references in Git texts (ADR 0062, plan 5.2)", () => {
  const refs = (text: string, source?: "message" | "pr_title" | "pr_body") =>
    parseRefs(text, KEYS, source).map((ref) => `${ref.key}-${ref.number}:${ref.action}:${ref.source}`).sort();

  it.each([
    ["UGR-42: Login reparieren", ["UGR-42:ref:message"]],
    ["Login reparieren\n\nCloses UGR-42", ["UGR-42:close:message"]],
    ["fix: Rand\n\nFixes UGR-42, UGR-43 und VS-7", ["UGR-42:close:message", "UGR-43:close:message", "VS-7:close:message"]],
    ["Schließt UGR-5", ["UGR-5:close:message"]],
    ["Login\n\nRefs: UGR-42\nCo-authored-by: A <a@b.c>", ["UGR-42:ref:trailer"]],
    ["Login\n\nCloses: UGR-42", ["UGR-42:close:trailer"]],
    ["(ugr-42) klein geschrieben", ["UGR-42:ref:message"]],
    ["Merge pull request #12 from devUgur/agent/UGR-42-login", ["UGR-42:ref:message"]],
    ["UGR-42 nennen, später Closes UGR-42", ["UGR-42:close:message"]],
  ])("%s", (text, expected) => {
    expect(refs(text)).toEqual(expected);
  });

  it.each([
    "UTF-8 und SHA-256 sind keine Tickets",
    "ABC-UGR-1 ist kein Ticket",
    "UGR-0 gibt es nicht",
    "UGR-42x ist ein Wort",
    "`UGR-42` im Code zählt nicht",
    "```\nCloses UGR-42\n```",
    "siehe https://example.com/UGR-42",
    "mail an ugr-42@example.com",
  ])("reads nothing in %s", (text) => {
    expect(refs(text)).toEqual([]);
  });

  it("knows pull request texts, branches, reverts, cherry-picks and co-authors", () => {
    expect(refs("UGR-42: Titel", "pr_title")).toEqual(["UGR-42:ref:pr_title"]);
    expect(refs("Beschreibung\n\nCloses UGR-42", "pr_body")).toEqual(["UGR-42:close:pr_body"]);
    expect(parseBranch("agent/UGR-42-login", KEYS)).toMatchObject({ key: "UGR", number: 42, source: "branch" });
    expect(parseBranch("ugr-7", KEYS)).toMatchObject({ key: "UGR", number: 7 });
    expect(parseBranch("feature/login", KEYS)).toBeNull();
    expect(parseBranch("agent/XYZ-1-x", KEYS)).toBeNull();
    expect(revertOf('Revert "Login"\n\nThis reverts commit ABCDEF1234567.')).toBe("abcdef1234567");
    expect(cherryPickedFrom(`x\n\n(cherry picked from commit ${"a".repeat(40)})`)).toBe("a".repeat(40));
    expect(coAuthors("x\n\nCo-authored-by: Ada Lovelace <ada@example.com>\nCo-Authored-By: Claude <noreply@anthropic.com>")).toEqual(["Ada Lovelace", "Claude"]);
    expect(withoutAddresses("Co-authored-by: Ada <ada@example.com>, schreib an x@y.de")).toBe("Co-authored-by: Ada, schreib an …");
  });

  it("reads the CI state from all suites of a commit", () => {
    expect(ciStateOf([])).toBeNull();
    expect(ciStateOf([{ status: "completed", conclusion: "success" }, { status: "completed", conclusion: "skipped" }])).toBe("success");
    expect(ciStateOf([{ status: "completed", conclusion: "success" }, { status: "in_progress", conclusion: null }])).toBe("pending");
    expect(ciStateOf([{ status: "completed", conclusion: "failure" }, { status: "in_progress", conclusion: null }])).toBe("failure");
  });
});

/** A small repository as GitHub's REST API shows it. */
function fakeGithub() {
  const sha = (name: string) => createHash("sha1").update(name).digest("hex");
  const commits = new Map<string, { sha: string; parents: string[]; message: string; at: number; email: string; login: string }>();
  const branches = new Map<string, string>();
  const pullCommits = new Map<number, string[]>();
  const suites = new Map<string, { status: string; conclusion: string | null }[]>();
  let clock = Date.parse("2026-11-01T10:00:00Z");
  const calls: string[] = [];
  function commit(name: string, message: string, parents: string[] = []) {
    clock += 60_000;
    const id = sha(name);
    commits.set(id, { sha: id, parents, message, at: clock, email: "ugur@example.com", login: "devUgur" });
    return id;
  }
  const asApi = (id: string) => {
    const entry = commits.get(id)!;
    const date = new Date(entry.at).toISOString();
    return { sha: id, parents: entry.parents.map((parent) => ({ sha: parent })), commit: { message: entry.message, author: { name: "Ugur", email: entry.email, date }, committer: { name: "Ugur", email: entry.email, date } }, author: { login: entry.login }, committer: { login: entry.login } };
  };
  const reachable = (head: string) => {
    const seen = new Set<string>();
    const stack = [head];
    while (stack.length) {
      const next = stack.pop()!;
      if (seen.has(next) || !commits.has(next)) continue;
      seen.add(next);
      stack.push(...commits.get(next)!.parents);
    }
    return [...seen].sort((a, b) => commits.get(b)!.at - commits.get(a)!.at);
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const base = `/repos/${REPO}`;
    if (url.pathname === `${base}/commits`) {
      const head = branches.get(url.searchParams.get("sha") ?? "") ?? url.searchParams.get("sha") ?? "";
      const per = Number(url.searchParams.get("per_page") ?? 30);
      const page = Number(url.searchParams.get("page") ?? 1);
      return json(reachable(head).slice((page - 1) * per, page * per).map(asApi));
    }
    if (url.pathname === `${base}/branches`) return json([...branches].map(([name, head]) => ({ name, commit: { sha: head } })));
    const pull = /\/pulls\/(\d+)\/commits$/.exec(url.pathname);
    if (pull) return json((pullCommits.get(Number(pull[1])) ?? []).map(asApi));
    const checks = /\/commits\/([0-9a-f]{40})\/check-suites$/.exec(url.pathname);
    if (checks) return json({ check_suites: suites.get(checks[1] ?? "") ?? [] });
    return json({ message: "Not Found" }, 404);
  }));
  return { sha, commit, branches, pullCommits, suites, calls, asApi };
}

describe("the Git mirror from GitHub's webhooks (ADR 0062, N3)", () => {
  async function setup(extra: Record<string, unknown> = { AGENT_GITHUB_TOKEN: "token" }) {
    const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, INDEXER: { get: () => ({ start: async () => undefined }) }, ...extra });
    await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
    await ensureProjectKeys(h.env, "owner");
    const ticket = async (title: string) => (await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } })).body as { id: string; key: string };
    const hook = async (event: string, payload: unknown, delivery: string = crypto.randomUUID()) => {
      const raw = JSON.stringify(payload);
      return h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": delivery } });
    };
    const log = async (query = "") => (await h.request(`/api/projects/uguroezdamar/git/log${query}`)).body as {
      commits: { sha: string; parents: string[] | null; subject: string; body: string | null; coAuthors: string[]; authorLogin: string | null; ci: { state: string } | null; refs: { kind: string; name: string }[]; tickets: { id: string; key: string; action: string; source: string }[] }[];
      next: string | null;
    };
    return { h, ticket, hook, log };
  }

  it("stores a push with parents, heads and the tickets it names, once however often GitHub delivers it", async () => {
    const gh = fakeGithub();
    const { h, ticket, hook, log } = await setup();
    const login = await ticket("Login");
    const other = await ticket("Rand");
    expect(login.key).toBe("UGR-1");
    const root = gh.commit("root", "Anfang");
    const first = gh.commit("first", "UGR-1: Formular\n\nCo-authored-by: Ada <ada@example.com>", [root]);
    const second = gh.commit("second", "Prüfung\n\nCloses UGR-1\nRefs: UGR-2\n\nFragen an ugur@example.com", [first]);
    gh.branches.set("agent/UGR-1-login", second);
    const payload = { ref: "refs/heads/agent/UGR-1-login", before: "0".repeat(40), after: second, repository: { full_name: REPO }, commits: [] };
    const delivery = crypto.randomUUID();
    expect((await hook("push", payload, delivery)).body).toMatchObject({ ok: true, mirrored: 3 });
    expect((await hook("push", payload, delivery)).body).toMatchObject({ duplicate: true });
    expect((await hook("push", payload)).body).toMatchObject({ mirrored: 0 });

    const { commits } = await log();
    expect(commits.map((commit) => commit.sha)).toEqual([second, first, root]);
    expect(commits[0]).toMatchObject({ parents: [first], refs: [{ kind: "branch", name: "agent/UGR-1-login" }], authorLogin: "devUgur" });
    expect(commits[0]?.tickets.map((t) => `${t.key}:${t.action}:${t.source}`).sort()).toEqual(["UGR-1:close:message", "UGR-2:ref:trailer"]);
    expect(commits[1]).toMatchObject({ subject: "UGR-1: Formular", coAuthors: ["Ada"] });
    expect(commits[2]?.tickets).toEqual([]);
    // Addresses never reach the database (NV7): not the author's, not one in a message.
    const stored = JSON.stringify(await h.db.rows("SELECT * FROM git_commits"));
    expect(stored).not.toContain("@");
    expect(await h.db.rows("SELECT kind, ref, action, source FROM work_links WHERE kind = 'branch'")).toEqual([{ kind: "branch", ref: "agent/UGR-1-login", action: "ref", source: "branch" }]);
    // The ticket's commits, by its key.
    expect((await log("?ticket=UGR-2")).commits.map((commit) => commit.sha)).toEqual([second]);
    expect((await log("?ticket=UGR-99")).commits).toEqual([]);
    expect(other.key).toBe("UGR-2");
    // Page by page.
    const page = await log("?limit=2");
    expect(page.commits).toHaveLength(2);
    expect((await log(`?limit=2&before=${page.next}`)).commits.map((commit) => commit.sha)).toEqual([root]);
    // A deleted branch leaves the mirror, its commits stay.
    await hook("push", { ...payload, after: "0".repeat(40), deleted: true });
    expect((await log()).commits[0]?.refs).toEqual([]);
    expect(await h.db.one("SELECT COUNT(*) AS n FROM git_commits")).toMatchObject({ n: 3 });
  });

  it("keeps a push without GitHub's answer and lets the reconciliation finish it", async () => {
    const gh = fakeGithub();
    const { h, ticket, hook, log } = await setup({});
    await ticket("Login");
    const root = gh.commit("root", "Anfang");
    const head = gh.commit("head", "UGR-1 fertig", [root]);
    gh.branches.set("dev", head);
    await hook("push", { ref: "refs/heads/dev", after: head, repository: { full_name: REPO }, commits: [{ id: head, message: "UGR-1 fertig", timestamp: "2026-11-01T10:02:00Z", author: { name: "Ugur", email: "ugur@example.com", username: "devUgur" } }] });
    let commits = (await log()).commits;
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({ sha: head, parents: null, refs: [] });
    expect(commits[0]?.tickets.map((t) => t.key)).toEqual(["UGR-1"]);
    expect(gh.calls).toEqual([]);

    // Now with access: the owner reads the repository again.
    (h.env as unknown as Record<string, string>).AGENT_GITHUB_TOKEN = "token";
    expect((await h.request("/api/projects/uguroezdamar/git/sync", { method: "POST" })).status).toBe(403);
    const sync = await h.request("/api/projects/uguroezdamar/git/sync", { method: "POST", headers: { "x-portal-scopes": "github:write" } });
    expect(sync.status).toBe(200);
    expect(sync.body).toMatchObject({ changed: 1, history: expect.arrayContaining([expect.objectContaining({ ref: "dev", done: true, commits: 2 })]) });
    commits = (await log()).commits;
    expect(commits.map((commit) => [commit.sha, commit.parents])).toEqual([[head, [root]], [root, []]]);
    expect(commits[0]?.refs).toEqual([{ kind: "branch", name: "dev" }]);
    expect(((await h.request("/api/projects/uguroezdamar/git/refs")).body as { sync: { ref: string; done: boolean }[] }).sync).toEqual(
      expect.arrayContaining([expect.objectContaining({ ref: "dev", done: true }), expect.objectContaining({ ref: "main" })]),
    );
  });

  it("links a pull request by title, text and branch and keeps the commits of a squash merge", async () => {
    const gh = fakeGithub();
    const { h, ticket, hook, log } = await setup();
    await ticket("Login");
    await ticket("Rand");
    const one = gh.commit("one", "Formular");
    const two = gh.commit("two", "Prüfung\n\nRefs: UGR-2", [one]);
    gh.pullCommits.set(7, [one, two]);
    const pull = { number: 7, title: "UGR-1: Login", body: "Closes UGR-1", state: "closed", merged: true, merged_at: "2026-11-02T10:00:00Z", merge_commit_sha: "f".repeat(40), html_url: "https://github.com/x/7", user: { login: "devUgur" }, head: { ref: "agent/UGR-1-login", sha: two }, base: { ref: "dev" } };
    expect((await hook("pull_request", { action: "closed", repository: { full_name: REPO }, pull_request: pull })).status).toBe(202);
    expect(await h.db.one("SELECT state, merge_commit_sha, head_ref FROM pull_requests WHERE number = 7")).toEqual({ state: "merged", merge_commit_sha: "f".repeat(40), head_ref: "agent/UGR-1-login" });
    // One link per ticket and kind of reference: the title names it first, the text closes it; the branch adds nothing new.
    expect((await h.db.rows<{ action: string; source: string }>("SELECT action, source FROM work_links WHERE kind = 'pull_request' ORDER BY source")).map((l) => `${l.action}:${l.source}`)).toEqual(["close:pr_body", "ref:pr_title"]);
    expect((await log()).commits.map((commit) => commit.sha)).toEqual([two, one]);
    expect((await log("?ticket=UGR-2")).commits.map((commit) => commit.sha)).toEqual([two]);
    // An open one is listed with the heads.
    await hook("pull_request", { action: "opened", repository: { full_name: REPO }, pull_request: { ...pull, number: 8, state: "open", merged: false, merged_at: null } });
    expect(((await h.request("/api/projects/uguroezdamar/git/refs")).body as { pullRequests: { number: number }[] }).pullRequests.map((p) => p.number)).toEqual([8]);
  });

  it("marks a commit's CI from all its check suites", async () => {
    const gh = fakeGithub();
    const { hook, log } = await setup();
    const head = gh.commit("head", "Etwas");
    gh.branches.set("dev", head);
    await hook("push", { ref: "refs/heads/dev", after: head, repository: { full_name: REPO }, commits: [] });
    gh.suites.set(head, [{ status: "completed", conclusion: "success" }, { status: "in_progress", conclusion: null }]);
    await hook("check_suite", { action: "completed", repository: { full_name: REPO }, check_suite: { head_sha: head, status: "completed", conclusion: "success" } });
    expect((await log()).commits[0]?.ci).toMatchObject({ state: "pending" });
    gh.suites.set(head, [{ status: "completed", conclusion: "success" }, { status: "completed", conclusion: "failure" }]);
    await hook("check_suite", { action: "completed", repository: { full_name: REPO }, check_suite: { head_sha: head, status: "completed", conclusion: "failure" } });
    expect((await log()).commits[0]?.ci).toMatchObject({ state: "failure" });
  });

  it("carries a cherry-pick's tickets over and touches no other tenant", async () => {
    const gh = fakeGithub();
    const { h, ticket, hook, log } = await setup();
    await ticket("Login");
    const original = gh.commit("original", "UGR-1: Login");
    const picked = gh.commit("picked", `Login\n\n(cherry picked from commit ${original})`, [original]);
    gh.branches.set("dev", picked);
    await hook("push", { ref: "refs/heads/dev", after: picked, repository: { full_name: REPO }, commits: [] });
    expect((await log("?ticket=UGR-1")).commits.map((commit) => commit.sha).sort()).toEqual([original, picked].sort());

    // An installation another tenant connected may not write into the owner's mirror.
    await h.db.exec("INSERT INTO tenants (id, name) VALUES ('acme', 'Acme'); INSERT INTO tenant_installations (installation_id, tenant_id, account, selection) VALUES (42, 'acme', 'devUgur', 'all')");
    const foreign = gh.commit("foreign", "UGR-1 fremd", [picked]);
    gh.branches.set("dev", foreign);
    expect((await hook("push", { ref: "refs/heads/dev", after: foreign, installation: { id: 42 }, repository: { full_name: REPO }, commits: [] })).body).toMatchObject({ ignored: "push_untracked_repository" });
    expect((await log()).commits.map((commit) => commit.sha)).not.toContain(foreign);
    expect((await h.request("/api/projects/nope/git/log")).status).toBe(404);
  });
});
