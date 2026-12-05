import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { SQL_MAX_BINDINGS, SQL_MAX_QUERIES_PER_CALL } from "../apps/api/src/platform/limits.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { syncProject } from "../apps/api/src/trace/sync.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub } from "./_helpers/fake-github.ts";

const REPO = "devUgur/uguroezdamar.com";

afterEach(() => vi.unstubAllGlobals());

async function setup(tickets = 0) {
  const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, AGENT_GITHUB_TOKEN: "token", INDEXER: { get: () => ({ start: async () => undefined }) } });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
  await ensureProjectKeys(h.env, "owner");
  for (let n = 0; n < tickets; n += 1) await h.request("/api/tasks", { method: "POST", body: { title: `Ticket ${n + 1}`, projectId: "uguroezdamar" } });
  const hook = (event: string, payload: Record<string, unknown>) => {
    const raw = JSON.stringify({ repository: { full_name: REPO }, sender: { login: "devUgur" }, ...payload });
    return h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": crypto.randomUUID() } });
  };
  const count = async (sql: string) => Number((await h.db.one<{ n: number }>(sql))?.n);
  return { h, env: h.env as unknown as Env, hook, count };
}

/** A straight line of commits, each naming one of `tickets` tickets in turn. */
function history(gh: ReturnType<typeof fakeGithub>, length: number, tickets: number, prefix = "c") {
  let head = gh.commit(`${prefix}0`, "Anfang");
  for (let n = 1; n < length; n += 1) head = gh.commit(`${prefix}${n}`, `Schritt ${n}\n\nRefs: UGR-${(n % tickets) + 1}`, [head]);
  return head;
}

describe("D1's limits on every host (ADR 0062, H2)", () => {
  it("rejects a statement with more bound values than D1 takes, on SQLite and on Postgres", async () => {
    const { h } = await setup();
    const values = Array.from({ length: SQL_MAX_BINDINGS + 1 }, (_, n) => n);
    const select = (list: number[]) => h.db.prepare(`SELECT 1 AS one WHERE 1 IN (${list.map(() => "?").join(", ")})`).bind(...list).all();
    await expect(select(values)).rejects.toThrow(/too many SQL variables/);
    await expect(select(values.slice(1))).resolves.toMatchObject({ results: [{ one: 1 }] });
  });

  it("mirrors a push of 250 commits that name tickets in a fixed number of queries", async () => {
    const gh = fakeGithub(REPO);
    const { hook, count } = await setup(30);
    const head = history(gh, 250, 30);
    gh.branches.set("agent/UGR-1-login", head);
    const pushed = await hook("push", { ref: "refs/heads/agent/UGR-1-login", after: head, commits: [] });
    expect(pushed.body).toMatchObject({ state: "processed", mirrored: 250 });
    expect(await count("SELECT COUNT(*) AS n FROM work_links WHERE kind = 'commit'")).toBe(249);
    // Before H2 every reference cost a query of its own (280 here); now the tickets of a batch are one per part (32).
    expect(pushed.queries).toBeLessThan(40);
  });

  it("reads 2,000 commits of history in one call within D1's limits", async () => {
    const gh = fakeGithub(REPO);
    const { h, env, count } = await setup(30);
    const head = history(gh, 2_000, 30);
    gh.branches.set("dev", head);
    gh.branches.set("main", head);
    h.db.queries.reset();
    const report = await syncProject(env, "owner", "uguroezdamar", 30);
    expect(report?.history).toEqual(expect.arrayContaining([expect.objectContaining({ ref: "dev", done: true, commits: 2_000 })]));
    expect(await count("SELECT COUNT(*) AS n FROM git_commits")).toBe(2_000);
    expect(await count("SELECT COUNT(*) AS n FROM work_links WHERE kind = 'commit'")).toBe(1_999);
    const queries = h.db.queries.count();
    expect(queries).toBeLessThan(SQL_MAX_QUERIES_PER_CALL / 2);
    // Before H2 2,926 queries, three times what D1 allows; now under ten per page of 100 commits (155).
    expect(queries).toBeLessThan(200);
  });

  it("keeps every commit of a merged pull request, up to GitHub's 250", async () => {
    const gh = fakeGithub(REPO);
    const { hook, count } = await setup(3);
    let head = gh.commit("p0", "Anfang");
    const shas = [head];
    for (let n = 1; n < 260; n += 1) shas.push((head = gh.commit(`p${n}`, `Teil ${n}`, [head])));
    gh.pullCommits.set(9, shas);
    const pull = { number: 9, title: "UGR-1: Groß", body: null, state: "closed", merged: true, merged_at: "2026-11-02T10:00:00Z", merge_commit_sha: "f".repeat(40), user: { login: "devUgur" }, head: { ref: "agent/UGR-1-gross", sha: head }, base: { ref: "dev" } };
    expect((await hook("pull_request", { action: "closed", pull_request: pull })).body).toMatchObject({ state: "processed" });
    expect(await count("SELECT COUNT(*) AS n FROM git_commits")).toBe(250);
    expect(gh.calls.filter((call) => call.includes("/pulls/9/commits"))).toHaveLength(3);
  });
});
