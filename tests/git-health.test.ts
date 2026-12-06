import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { gitHealth } from "../apps/api/src/trace/health.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { smokeTrace } from "../tooling/cli/src/commands/smoke.ts";
import { describeHealth, type GitHealth } from "../tooling/cli/src/commands/trace-status.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub } from "./_helpers/fake-github.ts";

vi.mock("../tooling/cli/src/lib/infisical.ts", () => ({ secretValues: () => null, accessHint: () => "no Infisical in tests" }));

/**
 * How the tracing of a project stands (ADR 0062, H4; plan 14.3): the API decides what is wrong, the CLI shows it and
 * the deploy's smoke fails on it.
 */
const REPO = "devUgur/uguroezdamar.com";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setup() {
  const gh = fakeGithub(REPO);
  const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, AGENT_GITHUB_TOKEN: "token", INDEXER: { get: () => ({ start: async () => undefined }) } });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
  await ensureProjectKeys(h.env, "owner");
  const hook = (event: string, payload: Record<string, unknown>) => {
    const raw = JSON.stringify({ repository: { full_name: REPO }, sender: { login: "devUgur" }, ...payload });
    return h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": crypto.randomUUID() } });
  };
  const push = (sha: string) => {
    gh.branches.set("dev", sha);
    return hook("push", { ref: "refs/heads/dev", after: sha, commits: [{ id: sha }] });
  };
  const health = async () => (await h.request("/api/projects/uguroezdamar/git/health")).body as GitHealth;
  const inbox = (repo: string, state: string, error: string | null = null) =>
    h.db.prepare("INSERT INTO github_inbox (delivery_id, event, repo, payload, state, attempts, last_error) VALUES (?, 'push', ?, '{}', ?, 5, ?)").bind(crypto.randomUUID(), repo, state, error).run();
  return { gh, h, push, health, inbox };
}

describe("the health of Git tracing (ADR 0062, H4)", () => {
  it("is well when the mirror has GitHub's head and no delivery is dead", async () => {
    const { gh, push, health } = await setup();
    const head = gh.commit("head", "Start");
    await push(head);
    const report = await health();
    expect(report).toMatchObject({
      ok: true, problems: [],
      project: { id: "uguroezdamar", key: "UGR", repo: REPO, integration: "dev" },
      webhook: { lastEvent: "push" },
      head: { branch: "dev", github: head, mirror: head, error: null },
      inbox: { failed: 0, dead: 0 },
      closings: { waiting: 0, failed: 0, oldestAge: null, items: [] },
    });
    expect(report.webhook.lastAt).toBeGreaterThan(0);
  });

  it("names what is wrong: a mirror behind GitHub, a dead delivery; and what only needs a look", async () => {
    const { gh, h, push, health, inbox } = await setup();
    const first = gh.commit("first", "Login\n\nCloses UGR-1");
    await h.request("/api/tasks", { method: "POST", body: { title: "Login", projectId: "uguroezdamar" } });
    await push(first);
    // A later push whose webhook never arrived.
    const lost = gh.commit("lost", "Später", [first]);
    gh.branches.set("dev", lost);
    await inbox(REPO.toLowerCase(), "dead", "GitHub antwortet 502");
    await inbox(REPO.toLowerCase(), "failed", "fetch failed");
    // Another repository's trouble is not this project's.
    await inbox("someone/else", "dead");
    await h.db.prepare("UPDATE trace_rules SET created_at = created_at - 3600").run();

    const report = await health();
    expect(report.ok).toBe(false);
    expect(report.problems).toEqual(["1 Zustellung(en) von GitHub aufgegeben (dead)", `Spiegel nicht auf dem Stand: dev bei GitHub ${lost.slice(0, 7)}, im Spiegel ${first.slice(0, 7)}`]);
    expect(report.warnings).toEqual(["1 Zustellung(en) gescheitert, der Cron versucht es erneut", "Ein Abschluss wartet seit 60 Minuten auf CI"]);
    expect(report.inbox).toEqual({
      failed: 1, dead: 1, lastError: expect.any(String),
      deliveries: [expect.objectContaining({ event: "push", state: expect.any(String) }), expect.objectContaining({ event: "push" })],
    });
    // Another tenant with the same repository counts the same deliveries, but sees neither their errors nor their ids.
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, default_branch, write_mode) VALUES ('fremd', 'other', 'Fremd', ?, 'main', 'dev-first')").bind(REPO).run();
    expect((await gitHealth(h.env as unknown as Env, "other", "fremd"))?.inbox).toEqual({ failed: 1, dead: 1, lastError: null, deliveries: [] });
    expect(report.closings).toMatchObject({ waiting: 1, items: [{ key: "UGR-1", title: "Login", rule: "R5", state: "pending", ciSha: first }] });

    // The CLI shows the same, and the deploy's smoke fails on it.
    const lines = describeHealth(report, report.webhook.lastAt ?? 0);
    expect(lines[0]).toBe(`✗ UGR  uguroezdamar  ${REPO}`);
    expect(lines).toEqual(expect.arrayContaining([
      `    dev         GitHub ${lost.slice(0, 7)} · Spiegel ${first.slice(0, 7)}`,
      "    ✗ 1 Zustellung(en) von GitHub aufgegeben (dead)",
      "                → pnpm ugur trace retry <id> | dismiss <id>",
      "    ! Ein Abschluss wartet seit 60 Minuten auf CI",
    ]));
    const api = "https://api-dev.example";
    const harnessFetch = globalThis.fetch;
    vi.stubEnv("API_SERVICE_TOKEN", "service");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.origin !== api) return harnessFetch(input, init);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer service");
      return Response.json((await h.request(url.pathname)).body);
    }));
    const checks = await smokeTrace(api, "uguroezdamar", "dev", 1, 0);
    expect(checks.map((check) => `${check.ok ? "✓" : "✗"} ${check.name}`)).toEqual([
      "✓ api: git health of uguroezdamar answers",
      "✗ api: mirror has the head of dev",
      "✗ api: no GitHub delivery is dead",
      "✗ api: tracing of uguroezdamar is healthy",
    ]);
  });

  it("answers only for projects with a repository", async () => {
    const { h } = await setup();
    await h.db.prepare("UPDATE projects SET repo = NULL WHERE id = 'uguroezdamar'").run();
    expect((await h.request("/api/projects/uguroezdamar/git/health")).status).toBe(409);
    expect((await h.request("/api/projects/nope/git/health")).status).toBe(404);
  });
});
