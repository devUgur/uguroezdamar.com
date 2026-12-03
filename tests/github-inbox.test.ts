import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { MAX_ATTEMPTS, retryInbox, trimPayload } from "../apps/api/src/github/inbox.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub } from "./_helpers/fake-github.ts";

const REPO = "devUgur/uguroezdamar.com";
const OWNER = { "x-portal-scopes": "github:write" };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function setup() {
  const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, AGENT_GITHUB_TOKEN: "token", INDEXER: { get: () => ({ start: async () => undefined }) } });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
  await ensureProjectKeys(h.env, "owner");
  const env = h.env as unknown as Env;
  const hook = (event: string, payload: Record<string, unknown>, delivery: string = crypto.randomUUID()) => {
    const raw = JSON.stringify({ repository: { full_name: REPO }, sender: { login: "devUgur" }, ...payload });
    return h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": delivery } });
  };
  const row = (delivery: string) => h.db.prepare("SELECT state, attempts, last_error, next_attempt_at, payload FROM github_inbox WHERE delivery_id = ?").bind(delivery)
    .first<{ state: string; attempts: number; last_error: string | null; next_attempt_at: number | null; payload: string }>();
  const status = async (id: string) => (await h.db.prepare("SELECT status FROM tasks WHERE id = ?").bind(id).first<{ status: string }>())?.status;
  const ticket = async (title: string) => (await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } })).body as { id: string; key: string };
  return { h, env, hook, row, status, ticket };
}

/** GitHub unreachable in a way no handler expects: the network itself fails. */
const networkDown = () => vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("fetch failed"); }));

/** Moves the clock on, for the waiting times of the inbox. */
function later(seconds: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + seconds * 1000);
}

describe("the inbox of GitHub's webhooks (ADR 0062, H1)", () => {
  it("answers at once, keeps a failed delivery and processes it again in the cron", async () => {
    const { env, hook, row, status, ticket } = await setup();
    const login = await ticket("Login");
    networkDown();
    const delivery = crypto.randomUUID();
    const sha = "a".repeat(40);
    const pushed = await hook("push", { ref: "refs/heads/agent/UGR-1-login", after: sha, commits: [{ id: sha, message: "Login\n\nRefs: UGR-1" }] }, delivery);
    // GitHub hears success; the failure is ours to repeat, not GitHub's.
    expect(pushed.status).toBe(202);
    expect(pushed.body).toMatchObject({ queued: true, delivery, state: "failed" });
    expect(await row(delivery)).toMatchObject({ state: "failed", attempts: 1, last_error: expect.stringContaining("fetch failed") });
    // Not before its time.
    expect(await retryInbox(env)).toMatchObject({ retried: 0 });

    const gh = fakeGithub(REPO);
    gh.commit("x", "Login\n\nRefs: UGR-1");
    const head = gh.sha("x");
    gh.branches.set("agent/UGR-1-login", head);
    later(61);
    expect(await retryInbox(env)).toMatchObject({ retried: 1 });
    expect(await row(delivery)).toMatchObject({ state: "processed", attempts: 2, last_error: null });
    // The push the first attempt lost moved the ticket after all (R1).
    expect(await status(login.id)).toBe("in_progress");
  });

  it("gives up after five attempts and lets the owner retry a dead delivery", async () => {
    const { h, env, hook, row } = await setup();
    networkDown();
    const delivery = crypto.randomUUID();
    const sha = "b".repeat(40);
    await hook("push", { ref: "refs/heads/dev", after: sha, commits: [{ id: sha, message: "x" }] }, delivery);
    const waits: number[] = [];
    for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const before = await row(delivery);
      waits.push((before?.next_attempt_at ?? 0) - Math.floor(Date.now() / 1000));
      later(before?.next_attempt_at ? before.next_attempt_at - Math.floor(Date.now() / 1000) + 1 : 1);
      await retryInbox(env);
    }
    expect(waits).toEqual([60, 300, 900, 3600]);
    expect(await row(delivery)).toMatchObject({ state: "dead", attempts: MAX_ATTEMPTS, next_attempt_at: null });
    later(86_400);
    expect(await retryInbox(env)).toMatchObject({ retried: 0 });

    // Visible to the platform's owner only.
    expect((await h.request("/api/github/inbox")).status).toBe(403);
    const listed = await h.request("/api/github/inbox?state=dead", { headers: OWNER });
    expect(listed.body).toMatchObject({ counts: { dead: 1 }, deliveries: [expect.objectContaining({ delivery_id: delivery, event: "push", attempts: MAX_ATTEMPTS })] });
    expect((await h.request("/api/github/inbox?state=kaputt", { headers: OWNER })).status).toBe(400);
    // One delivery with what was stored of it, for the owner only.
    expect((await h.request(`/api/github/inbox/${delivery}`, { headers: OWNER })).body).toMatchObject({ delivery_id: delivery, state: "dead", payload: { ref: "refs/heads/dev", after: sha } });
    expect((await h.request(`/api/github/inbox/${delivery}`)).status).toBe(403);
    expect((await h.request("/api/github/inbox/nope", { headers: OWNER })).status).toBe(404);

    const gh = fakeGithub(REPO);
    gh.commit("b", "x");
    gh.branches.set("dev", gh.sha("b"));
    const retried = await h.request(`/api/github/inbox/${delivery}/retry`, { method: "POST", headers: OWNER });
    expect(retried.body).toMatchObject({ delivery, state: "processed" });
    expect((await h.request(`/api/github/inbox/${delivery}/retry`, { method: "POST", headers: OWNER })).status).toBe(409);
    expect((await h.request("/api/github/inbox/nope/retry", { method: "POST", headers: OWNER })).status).toBe(404);
  });

  it("processes a redelivery of a failed delivery at once, and a done one never twice", async () => {
    const { hook, row } = await setup();
    networkDown();
    const delivery = crypto.randomUUID();
    const sha = "c".repeat(40);
    const payload = { ref: "refs/heads/dev", after: sha, commits: [{ id: sha, message: "x" }] };
    await hook("push", payload, delivery);
    expect(await row(delivery)).toMatchObject({ state: "failed" });
    const gh = fakeGithub(REPO);
    gh.commit("c", "x");
    gh.branches.set("dev", gh.sha("c"));
    // GitHub's "Redeliver" sends the same id.
    expect((await hook("push", payload, delivery)).body).toMatchObject({ queued: true, state: "processed" });
    expect((await hook("push", payload, delivery)).body).toMatchObject({ duplicate: true, state: "processed" });
    expect(await row(delivery)).toMatchObject({ attempts: 2 });
  });

  it("picks up a delivery whose run stopped and removes old done ones", async () => {
    const { h, env, row } = await setup();
    fakeGithub(REPO);
    const at = Math.floor(Date.now() / 1000);
    await h.db.prepare("INSERT INTO github_inbox (delivery_id, event, payload, state, attempts, started_at, received_at) VALUES ('stopped', 'star', '{}', 'processing', 1, ?, ?)").bind(at - 300, at - 300).run();
    await h.db.prepare("INSERT INTO github_inbox (delivery_id, event, payload, state, received_at) VALUES ('old', 'star', '{}', 'ignored', ?), ('fresh', 'star', '{}', 'ignored', ?)").bind(at - 15 * 86_400, at).run();
    expect(await retryInbox(env)).toEqual({ retried: 1, purged: 1 });
    expect(await row("stopped")).toMatchObject({ state: "ignored", attempts: 2 });
    expect(await row("old")).toBeNull();
    expect(await row("fresh")).toMatchObject({ state: "ignored" });
  });

  it("stores only what the handlers read, without addresses or diffs", async () => {
    const { hook, row } = await setup();
    fakeGithub(REPO);
    const delivery = crypto.randomUUID();
    await hook("push", {
      ref: "refs/heads/feature", after: "d".repeat(40), installation: { id: 7, account: { login: "devUgur" } }, head_commit: { id: "d".repeat(40) },
      pusher: { name: "devUgur", email: "ugur@example.com" },
      commits: [{ id: "d".repeat(40), message: "Fix\n\nCo-authored-by: Ada <ada@example.com>", author: { name: "Ugur", email: "ugur@example.com", username: "devUgur" }, added: ["a.ts", "PRODUCT.md"], modified: ["b.ts"], removed: [] }],
    }, delivery);
    const stored = (await row(delivery))?.payload ?? "";
    expect(stored).not.toContain("@example.com");
    expect(JSON.parse(stored)).toEqual({
      ref: "refs/heads/feature", after: "d".repeat(40), installation: { id: 7 }, repository: { full_name: REPO }, sender: { login: "devUgur" }, pusher: { name: "devUgur" },
      commits: [{ id: "d".repeat(40), message: "Fix\n\nCo-authored-by: Ada", author: { name: "Ugur", username: "devUgur" }, added: ["PRODUCT.md"], modified: [], removed: [] }],
    });
    expect(trimPayload("check_suite", { action: "completed", check_suite: { head_sha: "e", status: "completed", conclusion: "success", latest_check_runs_count: 2, app: { slug: "vercel" }, pull_requests: [] } }))
      .toEqual({ action: "completed", check_suite: { head_sha: "e", status: "completed", conclusion: "success", latest_check_runs_count: 2 } });
  });

  it("answers a ping without keeping it", async () => {
    const { h, hook } = await setup();
    expect((await hook("ping", { zen: "x" })).status).toBe(200);
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM github_inbox").first()).toEqual({ n: 0 });
  });
});
