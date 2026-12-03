import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub } from "./_helpers/fake-github.ts";

/**
 * Real GitHub data instead of hand-built objects (ADR 0062, H2): tests/fixtures/github holds answers of GitHub's API
 * and deliveries stored by api-dev, trimmed as the inbox trims them and without addresses. The handlers must read
 * them as they are; a shape GitHub sends that the code does not expect fails here, not on dev.
 */
const REPO = "devUgur/uguroezdamar.com";
const fixture = <T = Record<string, unknown>>(name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, "fixtures/github", name), "utf8")) as T;

interface ApiCommit {
  sha: string;
  parents: { sha: string }[];
  commit: { message: string };
}

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, AGENT_GITHUB_TOKEN: "token", INDEXER: { get: () => ({ start: async () => undefined }) } });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
  await ensureProjectKeys(h.env, "owner");
  const hook = (event: string, payload: unknown) => {
    const raw = JSON.stringify(payload);
    return h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": crypto.randomUUID() } });
  };
  const ticket = async (title: string) => (await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } })).body as { id: string; key: string };
  const status = async (id: string) => (await h.db.one<{ status: string }>(`SELECT status FROM tasks WHERE id = '${id}'`))?.status;
  return { h, hook, ticket, status };
}

describe("real GitHub deliveries (ADR 0062, H2)", () => {
  it("mirrors a merged pull request with its commits as GitHub sends them", async () => {
    const gh = fakeGithub(REPO);
    const { h, hook } = await setup();
    const recorded = fixture<{ event: string; payload: { pull_request: { number: number; merge_commit_sha: string } }; commits: ApiCommit[] }>("pull-request-60-merged.json");
    for (const commit of recorded.commits) gh.put(commit.sha, commit.commit.message, commit.parents.map((parent) => parent.sha));
    gh.pullCommits.set(60, recorded.commits.map((commit) => commit.sha));

    expect((await hook(recorded.event, recorded.payload)).body).toMatchObject({ state: "processed", event: "pull_request", number: 60 });
    expect(await h.db.one("SELECT state, base_ref, head_ref, merge_commit_sha, author_login FROM pull_requests WHERE number = 60")).toEqual({
      state: "merged", base_ref: "dev", head_ref: "claude/project-thread-qf2c23", merge_commit_sha: recorded.payload.pull_request.merge_commit_sha, author_login: "devUgur",
    });
    expect((await h.db.rows<{ sha: string }>("SELECT sha FROM git_commits ORDER BY committed_at")).map((row) => row.sha)).toEqual(recorded.commits.map((commit) => commit.sha));
    expect(JSON.stringify(await h.db.rows("SELECT * FROM git_commits"))).not.toMatch(/@[a-z0-9-]+\./i);
  });

  it("calls a commit green when Vercel and Actions are, whatever installed apps leave queued", async () => {
    const gh = fakeGithub(REPO);
    const { hook, ticket, status } = await setup();
    const { check_suites: suites } = fixture<{ check_suites: { head_sha: string; status: string; conclusion: string | null; latest_check_runs_count: number; app: { slug: string } }[] }>("check-suites-7b88818.json");
    const sha = suites[0]?.head_sha ?? "";
    // Three apps with checks access left a suite without runs on this commit; they never finish.
    expect(suites.filter((suite) => suite.latest_check_runs_count === 0).map((suite) => suite.app.slug).sort()).toEqual(["claude", "cursor", "northflank-cloud-build-run"]);

    const done = await ticket("Abnahme");
    const parent = gh.commit("parent", "Vorher");
    gh.put(sha, `Abnahme\n\nCloses ${done.key}`, [parent]);
    gh.branches.set("dev", sha);
    gh.suites.set(sha, suites.map((suite) => (suite.app.slug === "vercel" ? { ...suite, status: "in_progress", conclusion: null } : suite)));
    await hook("push", { ref: "refs/heads/dev", after: sha, repository: { full_name: REPO }, sender: { login: "devUgur" }, commits: [{ id: sha, message: `Abnahme\n\nCloses ${done.key}` }] });
    // Vercel still runs: the closing waits.
    expect(await status(done.id)).not.toBe("done");

    gh.suites.set(sha, suites);
    const vercel = suites.find((suite) => suite.app.slug === "vercel");
    expect((await hook("check_suite", { action: "completed", repository: { full_name: REPO }, check_suite: vercel })).body).toMatchObject({ state: "processed", sha });
    expect(await status(done.id)).toBe("done");
  });
});
