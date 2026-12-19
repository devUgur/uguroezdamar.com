import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Caller } from "../apps/api/src/auth.ts";
import type { Env } from "../apps/api/src/env.ts";
import { APP_KINDS, APP_TARGETS, parseManifest, PLATFORM_SCHEMA } from "../apps/api/src/environments/manifest.ts";
import { placeDeployment } from "../apps/api/src/environments/placement.ts";
import { previewLine } from "../apps/api/src/environments/task-previews.ts";
import { handleEnvironments } from "../apps/api/src/environments/routes.ts";
import { trimPayload } from "../apps/api/src/github/inbox.ts";
import { ensureProjectKeys } from "../apps/api/src/trace/keys.ts";
import { syncProject } from "../apps/api/src/trace/sync.ts";
import { apiHarness, sign, WEBHOOK_SECRET } from "./_helpers/api-env.ts";
import { fakeGithub } from "./_helpers/fake-github.ts";

/**
 * Apps, environments and deployments of a project (ADR 0063, E1): wanted from .github/platform.json, happened from
 * GitHub's deployments, shown from the mirror, and each successful deployment linked to the tickets it brought (R8).
 */
const REPO = "devUgur/uguroezdamar.com";
const MANIFEST = ".github/platform.json";
/** The manifest of this repository, as E3 checks it in. */
const platform = readFileSync(resolve(import.meta.dirname, "..", MANIFEST), "utf8");

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const gh = fakeGithub(REPO);
  const h = apiHarness({ AGENT_GH_WEBHOOK_SECRET: WEBHOOK_SECRET, AGENT_GITHUB_TOKEN: "token", INDEXER: { get: () => ({ start: async () => undefined }) } });
  await h.db.prepare("UPDATE projects SET repo = ?, default_branch = 'main', write_mode = 'dev-first' WHERE id = 'uguroezdamar'").bind(REPO).run();
  await ensureProjectKeys(h.env, "owner");
  const env = h.env as unknown as Env;
  const hook = async (event: string, payload: Record<string, unknown>) => {
    const raw = JSON.stringify({ repository: { full_name: REPO }, sender: { login: "devUgur" }, ...payload });
    const response = await h.request("/webhooks/github", { raw, auth: false, method: "POST", headers: { "x-hub-signature-256": sign(raw, WEBHOOK_SECRET), "x-github-event": event, "x-github-delivery": crypto.randomUUID() } });
    expect(response.body).toMatchObject({ state: "processed" });
    return response;
  };
  const push = (branch: string, sha: string, files: { added?: string[]; modified?: string[]; removed?: string[] } = {}) => {
    gh.branches.set(branch, sha);
    return hook("push", { ref: `refs/heads/${branch}`, after: sha, commits: [{ id: sha, added: [], modified: [], removed: [], ...files }] });
  };
  const ticket = async (title: string) => (await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } })).body as { id: string; key: string };
  let at = Date.parse("2026-12-03T12:00:00Z");
  /** A deployment as GitHub announces it, then its statuses. */
  const deploy = async (id: number, environment: string, sha: string, ref: string, states: { state: string; environment_url?: string; target_url?: string }[], creator = "devUgur") => {
    const deployment = { id, sha, ref, environment, creator: { login: creator }, created_at: new Date((at += 60_000)).toISOString() };
    gh.deployments.push(deployment);
    await hook("deployment", { action: "created", deployment });
    for (const status of states) {
      const entry = { ...status, created_at: new Date((at += 30_000)).toISOString() };
      gh.deploymentStatuses.set(id, [entry, ...(gh.deploymentStatuses.get(id) ?? [])]);
      await hook("deployment_status", { action: "created", deployment, deployment_status: entry });
    }
  };
  const environments = async () => (await h.request("/api/projects/uguroezdamar/environments")).body as {
    manifest: { state: string; error: string | null };
    apps: { id: string; source: string; target: string | null; environments: { slot: string; stage: string; url: string | null; state: string; sha: string | null; pull: { number: number } | null; tickets: { key: string | null }[] }[] }[];
  };
  const slot = async (app: string, name: string) => (await environments()).apps.find((entry) => entry.id === app)?.environments.find((entry) => entry.slot === name);
  return { gh, h, env, hook, push, ticket, deploy, environments, slot };
}

describe("the manifest .github/platform.json (ADR 0063, E1)", () => {
  it("accepts this repository's manifest and names every fault of a broken one", () => {
    const parsed = parseManifest(platform);
    expect("apps" in parsed && parsed.apps.map((app) => [app.id, app.kind, app.target])).toEqual([
      ["site", "web", "vercel"],
      ["portal", "web", "vercel"],
      ["office", "web", "cloudflare-workers"],
      ["api", "api", "cloudflare-workers"],
    ]);
    expect("apps" in parsed && parsed.apps.find((app) => app.id === "api")).toMatchObject({ productionUrl: "https://api.uguroezdamar.com", devUrl: "https://api-dev.uguroezdamar.com", health: "/api/health" });

    expect(parseManifest("{ apps: [] }")).toMatchObject({ error: expect.stringContaining("Kein gültiges JSON") });
    const broken = parseManifest(JSON.stringify({
      apps: [
        { id: "web", kind: "website", target: "vercel" },
        { id: "web", kind: "api", target: "cloudflare-workers", production: { url: "http://example.com", domain: "example.com" }, token: "x" },
        { id: "Bad Name", kind: "api", target: "npm", vercel: "x", production: { account: "ghp_abc" } },
      ],
    }));
    expect("error" in broken && broken.error.split("; ")).toEqual([
      "apps[0].kind: web | api | static | worker | mobile | cli | library",
      "apps[1].token: unbekanntes Feld",
      "apps[1].production: url oder domain, nicht beides",
      "apps[1].production.url: eine https-Adresse",
      "apps[2].id: klein, mit Buchstabe am Anfang, höchstens 30 Zeichen (a-z, 0-9, -)",
      "apps[2].vercel: nur mit target vercel",
      "apps[2].production.account: der Name eines Kontos der Plattform, kein Token",
      "apps: id web doppelt",
    ]);
  });

  it("serves the same rules as JSON Schema", async () => {
    const app = PLATFORM_SCHEMA.properties.apps.items;
    expect(app.properties.kind.enum).toEqual([...APP_KINDS]);
    expect(app.properties.target.enum).toEqual([...APP_TARGETS]);
    expect(app.required).toEqual(["id", "kind", "target"]);
    // Every pattern is valid in the regular expressions JSON Schema uses.
    const patterns = JSON.stringify(PLATFORM_SCHEMA).match(/"pattern":"((?:[^"\\]|\\.)*)"/g) ?? [];
    for (const entry of patterns) expect(() => new RegExp(JSON.parse(`{${entry}}`).pattern, "u")).not.toThrow();
    const { h } = await setup();
    const response = await h.request("/schemas/platform.json", { auth: false });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ $id: "https://api.uguroezdamar.com/schemas/platform.json" });
  });
});

describe("placing GitHub's environments", () => {
  const apps = [{ id: "site", vercelProject: "uguroezdamar-com" }, { id: "api", vercelProject: null }, { id: "office", vercelProject: null }];
  const at = (environment: string, facts: { pull?: number; head?: boolean } = {}) => placeDeployment({ environment, pull: facts.pull ?? null, integrationHead: Boolean(facts.head) }, apps);

  it("reads the names this repository's deployments really carry", () => {
    expect(at("api-dev")).toEqual({ app: "api", stage: "dev", slot: "dev" });
    expect(at("office-production")).toEqual({ app: "office", stage: "production", slot: "production" });
    expect(at("Production – uguroezdamar-com")).toEqual({ app: "site", stage: "production", slot: "production" });
    // Vercel builds every branch as a preview: dev's head is the dev stage, a pull request's head its preview.
    expect(at("Preview – uguroezdamar-com", { head: true })).toEqual({ app: "site", stage: "dev", slot: "dev" });
    expect(at("Preview – uguroezdamar-com", { pull: 12 })).toEqual({ app: "site", stage: "preview", slot: "pr-12" });
    expect(at("Preview – uguroezdamar-com")).toEqual({ app: "site", stage: "preview", slot: null });
    expect(at("office-preview", { pull: 3 })).toEqual({ app: "office", stage: "preview", slot: "pr-3" });
    expect(at("office-pr-4")).toEqual({ app: "office", stage: "preview", slot: "pr-4" });
    // Names the manifest does not know have no place: an old project, a retired environment.
    expect(at("Production – uguroezdamar-com-p6sp")).toBeNull();
    expect(at("platform-dev")).toBeNull();
    expect(at("Production")).toBeNull();
  });

  it("observes apps from the names while there is no manifest", () => {
    const observe = (environment: string) => placeDeployment({ environment, pull: null, integrationHead: false }, null);
    expect(observe("platform-dev")).toEqual({ app: "platform", stage: "dev", slot: "dev" });
    expect(observe("Production – uguroezdamar-com")).toEqual({ app: "uguroezdamar-com", stage: "production", slot: "production" });
    expect(observe("production")).toEqual({ app: "app", stage: "production", slot: "production" });
    expect(observe("github-pages")).toBeNull();
    // One app named in the manifest takes the bare stage.
    expect(placeDeployment({ environment: "Production", pull: null, integrationHead: false }, [{ id: "web", vercelProject: null }])).toEqual({ app: "web", stage: "production", slot: "production" });
  });
});

describe("environments from webhooks", () => {
  it("shows each app's stages with URL, state and the tickets a deployment brought (R8)", async () => {
    const { gh, push, ticket, deploy, environments, slot, h } = await setup();
    const c0 = gh.commit("c0", "Start");
    await push("dev", c0);
    expect((await environments()).manifest).toMatchObject({ state: "absent" });

    const c1 = gh.commit("c1", "Umgebungen beschreiben", [c0]);
    gh.contents.set(`${MANIFEST}@${c1}`, platform);
    await push("dev", c1, { added: [MANIFEST] });
    const read = await environments();
    expect(read.manifest).toMatchObject({ state: "present", error: null });
    expect(read.apps.map((app) => [app.id, app.source, app.target])).toEqual([["site", "manifest", "vercel"], ["portal", "manifest", "vercel"], ["office", "manifest", "cloudflare-workers"], ["api", "manifest", "cloudflare-workers"]]);

    await deploy(100, "api-dev", c1, "dev", [{ state: "in_progress" }, { state: "success" }]);
    expect(await slot("api", "dev")).toMatchObject({ stage: "dev", state: "active", sha: c1, url: "https://api-dev.uguroezdamar.com", tickets: [] });

    const work = await ticket("Umgebungen im Office");
    const c2 = gh.commit("c2", `Tafel der Umgebungen\n\nRefs: ${work.key}`, [c1]);
    await push("dev", c2);
    await deploy(101, "api-dev", c2, "dev", [{ state: "in_progress" }]);
    // While it deploys, the slot shows the new commit as pending and keeps its address.
    expect(await slot("api", "dev")).toMatchObject({ state: "pending", sha: c2, url: "https://api-dev.uguroezdamar.com" });
    await deploy(101, "api-dev", c2, "dev", [{ state: "success", environment_url: "https://api-dev.uguroezdamar.com" }]);
    expect(await slot("api", "dev")).toMatchObject({ state: "active", sha: c2, tickets: [{ key: work.key }] });

    // Vercel deploys dev's head as a preview: that is the site's dev stage, with the deployment's own address.
    await deploy(102, "Preview – uguroezdamar-com", c2, c2, [{ state: "success", target_url: "https://uguroezdamar-abc.vercel.app" }], "vercel[bot]");
    expect(await slot("site", "dev")).toMatchObject({ stage: "dev", state: "active", url: "https://uguroezdamar-abc.vercel.app", tickets: [{ key: work.key }] });

    // The ticket says where its work is: on dev for api and site, nowhere in production yet.
    const where = (await h.request(`/api/tasks/${work.id}/environments`)).body as { apps: { app: string; dev: { sha: string } | null; production: unknown }[] };
    expect(where.apps.map((app) => [app.app, app.dev?.sha ?? null, app.production])).toEqual([["site", c2, null], ["portal", null, null], ["office", null, null], ["api", c2, null]]);

    // A failed production deployment shows as failed and links nothing.
    await deploy(103, "api-production", c2, "main", [{ state: "failure" }]);
    expect(await slot("api", "production")).toMatchObject({ state: "failed", url: "https://api.uguroezdamar.com", tickets: [] });
  });

  it("shows a pull request's preview while it is open", async () => {
    const { gh, hook, push, deploy, slot } = await setup();
    const c0 = gh.commit("c0", "Start");
    gh.contents.set(`${MANIFEST}@${c0}`, platform);
    await push("dev", c0, { added: [MANIFEST] });
    const c1 = gh.commit("c1", "Neue Karte", [c0]);
    gh.branches.set("feature/karte", c1);
    const pull = { number: 7, title: "Neue Karte", state: "open", head: { ref: "feature/karte", sha: c1 }, base: { ref: "dev" }, html_url: `https://github.com/${REPO}/pull/7` };
    await hook("pull_request", { action: "opened", pull_request: pull });
    await deploy(200, "Preview – uguroezdamar-com", c1, c1, [{ state: "success", target_url: "https://uguroezdamar-pr7.vercel.app" }], "vercel[bot]");
    expect(await slot("site", "pr-7")).toMatchObject({ stage: "preview", url: "https://uguroezdamar-pr7.vercel.app", pull: { number: 7 }, tickets: [] });
    await hook("pull_request", { action: "closed", pull_request: { ...pull, state: "closed" } });
    expect(await slot("site", "pr-7")).toBeUndefined();
  });

  it("gives a ticket the preview of its open pull request, and says when it shows an older commit", async () => {
    const { gh, h, hook, push, ticket, deploy } = await setup();
    const c0 = gh.commit("c0", "Start");
    gh.contents.set(`${MANIFEST}@${c0}`, platform);
    await push("dev", c0, { added: [MANIFEST] });
    const work = await ticket("Karte mit Vorschau");
    const c1 = gh.commit("c1", "Karte", [c0]);
    gh.branches.set("feature/karte", c1);
    const pull = { number: 8, title: "Karte", body: `Closes ${work.key}\nRefs ${work.key}`, state: "open", head: { ref: "feature/karte", sha: c1 }, base: { ref: "dev" }, html_url: `https://github.com/${REPO}/pull/8` };
    await hook("pull_request", { action: "opened", pull_request: pull });
    await deploy(300, "office-preview", c1, c1, [{ state: "success", environment_url: "https://pr-8-uguroezdamar-office-dev.uguroezdamar.workers.dev" }]);
    type Where = { previews: { app: string; url: string; state: string; current: boolean; pull: { number: number; url: string } }[] };
    const where = async () => (await h.request(`/api/tasks/${work.id}/environments`)).body as Where;
    // Linked twice (Closes and Refs), shown once.
    expect((await where()).previews).toEqual([
      expect.objectContaining({ app: "office", url: "https://pr-8-uguroezdamar-office-dev.uguroezdamar.workers.dev", state: "active", current: true, pull: expect.objectContaining({ number: 8, url: pull.html_url }) }),
    ]);

    // A new push the preview does not have yet: still the address, but marked as an older commit.
    const c2 = gh.commit("c2", "Karte, zweiter Versuch", [c1]);
    await hook("pull_request", { action: "synchronize", pull_request: { ...pull, head: { ref: "feature/karte", sha: c2 } } });
    expect((await where()).previews[0]).toMatchObject({ current: false, url: "https://pr-8-uguroezdamar-office-dev.uguroezdamar.workers.dev" });

    // Closed, the preview is gone from the ticket as it is from Cloudflare.
    await hook("pull_request", { action: "closed", pull_request: { ...pull, state: "closed" } });
    expect((await where()).previews).toEqual([]);
  });

  it("keeps the last good apps when the manifest breaks, and observes when it is gone", async () => {
    const { gh, push, deploy, environments } = await setup();
    const c0 = gh.commit("c0", "Start");
    gh.contents.set(`${MANIFEST}@${c0}`, platform);
    await push("dev", c0, { added: [MANIFEST] });
    await deploy(300, "Production – uguroezdamar-com", c0, c0, [{ state: "success", target_url: "https://uguroezdamar.com" }], "vercel[bot]");

    const c1 = gh.commit("c1", "Kaputt", [c0]);
    gh.contents.set(`${MANIFEST}@${c1}`, '{"apps": [{"id": "site"}]}');
    await push("dev", c1, { modified: [MANIFEST] });
    const broken = await environments();
    expect(broken.manifest.state).toBe("invalid");
    expect(broken.manifest.error).toContain("apps[0].kind");
    expect(broken.apps.map((app) => app.id)).toEqual(["site", "portal", "office", "api"]);

    const c2 = gh.commit("c2", "Weg damit", [c1]);
    gh.contents.set(`${MANIFEST}@${c2}`, null);
    await push("dev", c2, { removed: [MANIFEST] });
    const observed = await environments();
    expect(observed.manifest.state).toBe("absent");
    expect(observed.apps.map((app) => [app.id, app.source, app.environments.map((entry) => entry.slot)])).toEqual([["uguroezdamar-com", "observed", ["production"]]]);
  });

  it("records the environment profile of the manifest, keeps it while the file is broken, and drops it with the file (ADR 0074)", async () => {
    const { gh, h, push } = await setup();
    const profile = async () => (await h.request("/api/projects/uguroezdamar/environments")).body as { manifest: { projectKey: string | null }; environment: { declared: boolean; profile: { mode: string; secrets: { store: string }; deploy: string } } };
    expect((await profile()).environment).toMatchObject({ declared: false, profile: { mode: "platform", secrets: { store: "vault" }, deploy: "workflow" } });

    const own = { ...JSON.parse(platform), project: "UGR", environment: { mode: "own", secrets: { store: "infisical", project: "50635bbf-0000-4000-8000-000000000000", domain: "https://eu.infisical.com" } } };
    const c0 = gh.commit("c0", "Profil");
    gh.contents.set(`${MANIFEST}@${c0}`, JSON.stringify(own));
    await push("dev", c0, { added: [MANIFEST] });
    expect(await profile()).toMatchObject({ manifest: { projectKey: "UGR" }, environment: { declared: true, profile: { mode: "own", secrets: { store: "infisical" }, deploy: "project" } } });

    const c1 = gh.commit("c1", "Kaputt", [c0]);
    gh.contents.set(`${MANIFEST}@${c1}`, JSON.stringify({ ...own, environment: { mode: "own" } }));
    await push("dev", c1, { modified: [MANIFEST] });
    expect(await profile()).toMatchObject({ manifest: { projectKey: "UGR" }, environment: { declared: true, profile: { mode: "own" } } });

    const c2 = gh.commit("c2", "Weg damit", [c1]);
    gh.contents.set(`${MANIFEST}@${c2}`, null);
    await push("dev", c2, { removed: [MANIFEST] });
    expect(await profile()).toMatchObject({ manifest: { projectKey: null }, environment: { declared: false, profile: { mode: "platform" } } });
  });
});

describe("the note that a ticket waits for Ugur", () => {
  const preview = { projectId: "mnp", app: "web", url: "https://pr-26-mnp-web-dev.uguroezdamar.workers.dev", state: "active", sha: "c1", updatedAt: 0, current: true, pull: { number: 26, title: "Test", url: null } };
  it("brings the preview as a link, says when it is older, and leaves out failed ones", () => {
    expect(previewLine([preview])).toBe("Vorschau: [web · PR #26](https://pr-26-mnp-web-dev.uguroezdamar.workers.dev)");
    expect(previewLine([{ ...preview, current: false }])).toContain("(älterer Stand, der neue folgt)");
    expect(previewLine([{ ...preview, state: "failed" }, { ...preview, url: null }])).toBe("");
  });
});

describe("the cron's reconciliation", () => {
  it("takes over deployments and the manifest that no webhook brought, and links their tickets", async () => {
    const { gh, h, env, push, ticket, slot } = await setup();
    const c0 = gh.commit("c0", "Start");
    await push("dev", c0);
    const work = await ticket("Ohne Webhook");
    const c1 = gh.commit("c1", `Fertig, Closes ${work.key}`, [c0]);
    gh.contents.set(`${MANIFEST}@${c1}`, platform);
    // Lost: the push of c1 and both deployments.
    gh.branches.set("dev", c1);
    gh.deployments.push({ id: 400, sha: c0, ref: "dev", environment: "office-dev", creator: { login: "devUgur" }, created_at: "2026-12-03T10:00:00Z" });
    gh.deploymentStatuses.set(400, [{ state: "success", environment_url: "https://office-dev.uguroezdamar.com", created_at: "2026-12-03T10:01:00Z" }]);
    gh.deployments.push({ id: 401, sha: c1, ref: "dev", environment: "office-dev", creator: { login: "devUgur" }, created_at: "2026-12-03T11:00:00Z" });
    gh.deploymentStatuses.set(401, [{ state: "success", environment_url: "https://office-dev.uguroezdamar.com", created_at: "2026-12-03T11:01:00Z" }]);

    const report = await syncProject(env, "owner", "uguroezdamar", 25);
    expect(report?.environments).toMatchObject({ manifest: "present", deployments: 2, error: null });
    expect(await slot("office", "dev")).toMatchObject({ state: "active", sha: c1, url: "https://office-dev.uguroezdamar.com", tickets: [{ key: work.key }] });

    // Nothing new: the next run asks GitHub for the list only.
    gh.calls.length = 0;
    const again = await syncProject(env, "owner", "uguroezdamar", 25);
    expect(again?.environments).toMatchObject({ manifest: null, deployments: 0 });
    expect(gh.calls.filter((call) => call.includes("/deployments") || call.includes("/contents/"))).toEqual([`/repos/${REPO}/deployments?per_page=30`]);
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM work_links WHERE kind = 'deployment'").first<{ n: number }>()).toEqual({ n: 1 });
  });
});

describe("what the inbox keeps of a deployment", () => {
  it("only the fields the handler reads", () => {
    const trimmed = trimPayload("deployment_status", {
      action: "created",
      repository: { full_name: REPO, private: true },
      deployment: { id: 1, sha: "a".repeat(40), ref: "dev", environment: "api-dev", payload: { pr: 3, token: "secret" }, creator: { login: "devUgur", email: "x@example.com" }, statuses_url: "…" },
      deployment_status: { state: "success", environment_url: "https://api-dev.uguroezdamar.com", log_url: "https://github.com/run", description: "ok", creator: { login: "devUgur" } },
    });
    expect(trimmed).toEqual({
      action: "created",
      repository: { full_name: REPO },
      deployment: { id: 1, sha: "a".repeat(40), ref: "dev", environment: "api-dev", payload: { pr: 3 }, creator: { login: "devUgur" } },
      deployment_status: { state: "success", environment_url: "https://api-dev.uguroezdamar.com", log_url: "https://github.com/run" },
    });
  });
});

describe("tenancy", () => {
  it("shows a tenant only its own environments", async () => {
    const { gh, push, deploy, h, env } = await setup();
    const c0 = gh.commit("c0", "Start");
    gh.contents.set(`${MANIFEST}@${c0}`, platform);
    await push("dev", c0, { added: [MANIFEST] });
    await deploy(500, "api-dev", c0, "dev", [{ state: "success" }]);
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, default_branch, write_mode) VALUES ('fremd', 'other', 'Fremd', 'main', 'dev-first')").run();
    const other = { tenantId: "other", actor: "other", scopes: [] } as unknown as Caller;
    const ask = async (path: string) => {
      const response = await handleEnvironments(new Request(`https://api.test${path}`), env, other, path);
      return { status: response?.status, body: await response?.json() };
    };
    expect(await ask("/api/projects/uguroezdamar/environments")).toMatchObject({ status: 404 });
    expect(await ask("/api/environments")).toEqual({ status: 200, body: { projects: [] } });
    const own = (await h.request("/api/environments")).body as { projects: { projectId: string; app: string; apps: number; dev: { url: string } | null }[] };
    expect(own.projects).toEqual([expect.objectContaining({ projectId: "uguroezdamar", app: "site", apps: 4 })]);
  });
});
