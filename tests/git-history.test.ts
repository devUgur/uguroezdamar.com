import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutGraph, topoOrder, type GraphCommit } from "../apps/office/src/features/history/graph-layout.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub as fakeGithubOf } from "./_helpers/fake-github.ts";

const REPO = "devUgur/uguroezdamar.com";

afterEach(() => vi.unstubAllGlobals());

/** A row as text: lane, then its lines (t = through, i = into the dot, o = out of the dot). */
const draw = (commits: GraphCommit[]) =>
  layoutGraph(topoOrder(commits)).rows.map((row) => `${row.sha}@${row.lane} ${row.segments.map((s) => `${s.kind[0]}${s.lane}`).join(" ")}`.trim());

describe("the commit graph's layout (ADR 0062, N6; plan 7.1)", () => {
  it("draws a straight line for linear history", () => {
    expect(draw([{ sha: "c", parents: ["b"] }, { sha: "b", parents: ["a"] }, { sha: "a", parents: [] }])).toEqual(["c@0 o0", "b@0 i0 o0", "a@0 i0"]);
    expect(layoutGraph([{ sha: "a", parents: [] }]).lanes).toBe(1);
  });

  it("opens a lane for the second parent of a merge and closes it at the fork", () => {
    const commits = [{ sha: "m", parents: ["x", "y"] }, { sha: "x", parents: ["base"] }, { sha: "y", parents: ["base"] }, { sha: "base", parents: [] }];
    expect(draw(commits)).toEqual(["m@0 o0 o1", "x@0 i0 t1 o0", "y@1 t0 i1 o1", "base@0 i0 i1"]);
    const layout = layoutGraph(commits);
    expect(layout.lanes).toBe(2);
    expect(layout.rows[0]?.merge).toBe(true);
    // A branch keeps its color from the merge down to the fork.
    expect(layout.rows[2]?.color).toBe(layout.rows[0]?.segments[1]?.color);
  });

  it("gives two heads without a child their own lanes", () => {
    expect(draw([{ sha: "d", parents: ["a"] }, { sha: "f", parents: ["a"] }, { sha: "a", parents: [] }])).toEqual(["d@0 o0", "f@1 t0 o1", "a@0 i0 i1"]);
  });

  it("handles an octopus merge, a crossing and unknown parents", () => {
    const octopus = [{ sha: "o", parents: ["p1", "p2", "p3"] }, { sha: "p1", parents: [] }, { sha: "p2", parents: [] }, { sha: "p3", parents: [] }];
    expect(draw(octopus)).toEqual(["o@0 o0 o1 o2", "p1@0 i0 t1 t2", "p2@1 i1 t2", "p3@2 i2"]);
    // A lane whose commit is beyond the page runs to the bottom; parents the mirror doesn't know end the line.
    expect(draw([{ sha: "b", parents: ["older"] }, { sha: "x", parents: null }])).toEqual(["b@0 o0", "x@1 t0"]);
    // A merge into a lane that is already open reuses it instead of opening a third.
    const crossing = [
      { sha: "m2", parents: ["a2", "b1"] },
      { sha: "a2", parents: ["m1"] },
      { sha: "m1", parents: ["a1", "b1"] },
      { sha: "b1", parents: ["base"] },
      { sha: "a1", parents: ["base"] },
      { sha: "base", parents: [] },
    ];
    expect(layoutGraph(topoOrder(crossing)).lanes).toBe(2);
  });

  it("puts children before parents even when the clock says otherwise", () => {
    const skewed = [{ sha: "parent", parents: [] }, { sha: "child", parents: ["parent"] }];
    expect(topoOrder(skewed).map((commit) => commit.sha)).toEqual(["child", "parent"]);
    expect(draw(skewed)).toEqual(["child@0 o0", "parent@0 i0"]);
  });
});

describe("a commit in detail, with its files and diffs (ADR 0062, N6)", () => {
  async function setup(extra: Record<string, unknown> = { AGENT_GITHUB_TOKEN: "token" }) {
    const gh = fakeGithubOf(REPO);
    const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, INDEXER: { get: () => ({ start: async () => undefined }) }, ...extra });
    await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
    await ensureProjectKeys(h.env, "owner");
    const push = async (head: string, commits: unknown[] = []) => {
      const raw = JSON.stringify({ ref: "refs/heads/dev", after: head, repository: { full_name: REPO }, commits });
      return h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": "push", "x-github-delivery": crypto.randomUUID() } });
    };
    return { gh, h, push };
  }

  it("shows tickets, pull requests and files, and loads a diff once per commit", async () => {
    const { gh, h, push } = await setup();
    const ticket = (await h.request("/api/tasks", { method: "POST", body: { title: "Login", projectId: "uguroezdamar" } })).body as { key: string };
    const root = gh.commit("root", "Anfang");
    const head = gh.commit("head", `Login\n\nCloses ${ticket.key}`, [root]);
    gh.branches.set("dev", head);
    gh.files.set(head, [
      { filename: "src/login.ts", status: "modified", additions: 2, deletions: 1, patch: "@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d" },
      { filename: "logo.png", status: "added", additions: 0, deletions: 0 },
      { filename: "src/new.ts", previous_filename: "src/old.ts", status: "renamed", additions: 0, deletions: 0 },
    ]);
    await push(head);
    await h.db.prepare("INSERT INTO pull_requests (tenant_id, project_id, number, title, state, head_ref, head_sha, base_ref, url) VALUES ('owner', 'uguroezdamar', 12, 'Login', 'open', 'agent/UGR-1-login', ?, 'dev', 'https://github.com/x/pull/12')").bind(head).run();

    const detail = await h.request(`/api/projects/uguroezdamar/git/commits/${head}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({
      commit: { sha: head, parents: [root], refs: [{ kind: "branch", name: "dev" }], tickets: [{ key: ticket.key, action: "close" }] },
      url: `https://github.com/${REPO}/commit/${head}`,
      pullRequests: [{ number: 12, state: "open", headRef: "agent/UGR-1-login" }],
      files: { additions: 2, deletions: 1, truncated: false, list: [
        { path: "src/login.ts", status: "modified", hasPatch: true, note: null },
        { path: "logo.png", status: "added", hasPatch: false, note: null },
        { path: "src/new.ts", previousPath: "src/old.ts", status: "renamed", hasPatch: false },
      ] },
      filesError: null,
    });
    // The list carries no patches; the diff of one file is its own request.
    expect(JSON.stringify(detail.body)).not.toContain("@@");
    const diff = await h.request(`/api/projects/uguroezdamar/git/commits/${head}/diff?path=${encodeURIComponent("src/login.ts")}`);
    expect(diff.body).toEqual({ path: "src/login.ts", patch: "@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d", note: null });
    expect((await h.request(`/api/projects/uguroezdamar/git/commits/${head}/diff?path=elsewhere.ts`)).status).toBe(404);
    // A commit never changes: GitHub is asked once, the rest comes from the cache.
    expect(gh.calls.filter((call) => call.startsWith(`/repos/${REPO}/commits/${head}`))).toHaveLength(1);
  });

  it("says what it can't show instead of an empty list", async () => {
    const { gh, h, push } = await setup({});
    const head = gh.commit("head", "Nur aus dem Webhook");
    await push(head, [{ id: head, message: "Nur aus dem Webhook", timestamp: "2026-11-01T10:02:00Z", author: { name: "Ugur", username: "devUgur" } }]);
    const detail = await h.request(`/api/projects/uguroezdamar/git/commits/${head}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ commit: { sha: head }, files: null, filesError: expect.any(String) });
    expect((await h.request(`/api/projects/uguroezdamar/git/commits/${head}/diff?path=a.ts`)).status).toBe(502);
    expect((await h.request(`/api/projects/uguroezdamar/git/commits/${"f".repeat(40)}`)).status).toBe(404);
    expect((await h.request("/api/projects/uguroezdamar/git/commits/nicht-hex")).status).toBe(400);
  });

  it("filters the log by author and by commits without a ticket", async () => {
    const { gh, h, push } = await setup();
    const ticket = (await h.request("/api/tasks", { method: "POST", body: { title: "Login", projectId: "uguroezdamar" } })).body as { key: string };
    const root = gh.commit("root", "Anfang");
    const head = gh.commit("head", `${ticket.key}: Login`, [root]);
    gh.branches.set("dev", head);
    await push(head);
    const log = async (query: string) => ((await h.request(`/api/projects/uguroezdamar/git/log${query}`)).body as { commits: { sha: string }[] }).commits.map((commit) => commit.sha);
    expect(await log("?unlinked=1")).toEqual([root]);
    expect(await log("?author=devugur")).toEqual([head, root]);
    expect(await log("?author=jemand")).toEqual([]);
    const refs = (await h.request("/api/projects/uguroezdamar/git/refs")).body;
    expect(refs).toMatchObject({ repo: REPO, defaultBranch: "main", integration: "dev" });
  });
});
