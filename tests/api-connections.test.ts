import { describe, expect, it } from "vitest";
import { CLASSES } from "../apps/api/src/policy/catalog.ts";
import { bindingsOf } from "../apps/api/src/plugins/bindings.ts";
import { CAPABILITIES, CAPABILITY_IDS } from "../apps/api/src/plugins/capabilities.ts";
import { PLUGIN_CONTRACT, type Connection, type ProjectFacts } from "../apps/api/src/plugins/contract.ts";
import { PLUGINS } from "../apps/api/src/plugins/registry.ts";
import { runAutopilot } from "../apps/api/src/work/autopilot.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** Structure plan S6, ADR 0071: plugins, connections and bindings over the stores that were there before. */

const OWNER = { "x-portal-scopes": "organization:write" };
const PROJECT = "uguroezdamar";

type Harness = ReturnType<typeof apiHarness>;

interface Listed extends Connection {
  projects: { id: string; name: string; capability: string; how: string }[];
}
interface Page {
  plugins: { id: string; contract: number; capabilities: string[]; rights: string[]; canCheck: boolean }[];
  capabilities: { id: string; use: string; actionClass: string | null; plugins: string[] }[];
  connections: Listed[];
  failed: unknown[];
}
interface Row {
  capability: string;
  required: boolean;
  how: string;
  bound: string | null;
  connections: Connection[];
  candidates: Connection[];
  problem: { code: string; text: string; blocksAll: boolean } | null;
}

const page = async (h: Harness) => (await h.request("/api/connections")).body as Page;
const rows = async (h: Harness, project = PROJECT) => ((await h.request(`/api/projects/${project}/bindings`)).body as { rows: Row[] }).rows;
const row = async (h: Harness, capability: string, project = PROJECT) => (await rows(h, project)).find((entry) => entry.capability === capability)!;
const bind = (h: Harness, capability: string, connectionId: string | null, headers: Record<string, string> = OWNER, project = PROJECT) =>
  h.request(`/api/projects/${project}/bindings/${capability}`, { method: "PUT", headers, body: { connectionId } });
const situation = async (h: Harness, project: string) =>
  ((await h.request(`/api/situation?project=${project}`)).body as { projects: { waiting: { code: string; text: string } | null; blocked: { code: string } | null }[] }).projects[0]!;

describe("the contract", () => {
  it("has a plugin for each of the five stores, each written against the contract", () => {
    expect(PLUGINS.map((plugin) => plugin.id)).toEqual(["model", "coder", "github", "mcp", "host"]);
    for (const plugin of PLUGINS) {
      expect(plugin.contract, plugin.id).toBe(PLUGIN_CONTRACT);
      expect(plugin.capabilities.length, plugin.id).toBeGreaterThan(0);
      expect(plugin.manage, plugin.id).toMatch(/^\/settings\//);
      // What a capability of the plugin can do beyond the platform is among the rights it declares.
      for (const capability of plugin.capabilities) {
        const needed = CAPABILITIES[capability].actionClass;
        if (needed) expect(plugin.rights, `${plugin.id} · ${capability}`).toContain(needed);
      }
    }
  });

  it("names for every capability a class of the policy catalog, where it reaches beyond the platform", () => {
    for (const id of CAPABILITY_IDS) {
      const { actionClass } = CAPABILITIES[id];
      if (actionClass) expect(CLASSES[actionClass], id).toBeDefined();
    }
    expect(CAPABILITIES["publish.schedule"].actionClass).toBe("publish");
    expect(CAPABILITIES["media.render"].actionClass).toBe("spend");
    expect(CAPABILITIES["app.host"].actionClass).toBe("infra");
  });

  it("keeps publishing, secrets, money and resources with the owner at every level", () => {
    for (const id of ["publish", "secrets", "spend", "infra"] as const) {
      expect(CLASSES[id].hard, id).toBe(true);
      expect(Object.values(CLASSES[id].levels), id).toEqual(["approve", "approve", "approve", "approve"]);
    }
  });
});

describe("the connections of an account", () => {
  it("lists what the platform provides, and never a value of an access", async () => {
    const h = apiHarness();
    await h.db.exec(`INSERT INTO provider_credentials (tenant_id, provider_id, ciphertext, iv, key_hint, verified_at) VALUES ('owner', 'openrouter', 'GEHEIMER-CHIFFRAT', 'GEHEIMER-IV', 'x9z7', unixepoch())`);
    const response = await h.request("/api/connections");
    expect(response.status).toBe(200);
    const shown = response.body as Page;
    expect(shown.plugins.map((plugin) => plugin.id)).toEqual(["model", "coder", "github", "mcp", "host"]);
    expect(shown.failed).toEqual([]);
    const ids = shown.connections.map((entry) => entry.id);
    expect(ids).toEqual(expect.arrayContaining(["model:openrouter", "model:workers-ai", "coder:cloud", "github:devugur", "host:platform"]));
    expect(shown.connections.find((entry) => entry.id === "model:openrouter")).toMatchObject({ state: "ok", owner: "account", reason: null });
    expect(shown.connections.find((entry) => entry.id === "github:devugur")).toMatchObject({ state: "ok", owner: "platform" });
    const text = JSON.stringify(shown);
    for (const secret of ["GEHEIMER-CHIFFRAT", "GEHEIMER-IV", "x9z7"]) expect(text).not.toContain(secret);
    // Which capability has a plugin today, and which waits for one.
    expect(shown.capabilities.find((entry) => entry.id === "model.chat")?.plugins).toEqual(["model"]);
    expect(shown.capabilities.find((entry) => entry.id === "publish.schedule")?.plugins).toEqual([]);
  });

  it("shows a refused key as broken, with the provider's reason, and the projects that use each connection", async () => {
    const h = apiHarness();
    await h.db.exec(`INSERT INTO provider_credentials (tenant_id, provider_id, ciphertext, iv, key_hint, last_error) VALUES ('owner', 'openrouter', 'c', 'i', 'abcd', 'HTTP 401: key expired')`);
    const shown = await page(h);
    const key = shown.connections.find((entry) => entry.id === "model:openrouter")!;
    expect(key.state).toBe("error");
    expect(key.reason).toContain("HTTP 401: key expired");
    expect(key.manage).toBe("/settings/models");
    // The project still has a model: the one the platform provides. Nothing is blocked by one broken key.
    expect(key.projects).toEqual([{ id: PROJECT, name: expect.any(String), capability: "model.chat", how: "default" }]);
    expect((await row(h, "model.chat")).problem).toBeNull();
    expect((await situation(h, PROJECT)).blocked).toBeNull();
    expect(shown.connections.find((entry) => entry.id === "github:devugur")?.projects.map((entry) => entry.id)).toContain(PROJECT);
  });

  it("shows machines with their CLIs, and says which is offline or signed out", async () => {
    const h = apiHarness();
    const caps = JSON.stringify({ containers: { available: true }, coders: ["claude", "codex"], accounts: [{ coder: "claude", mode: "subscription", label: "Max" }] });
    await h.db.exec(`INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e1', 'owner', 'PC-Ugur', 'h1', unixepoch() + 600, 'test');
      INSERT INTO node_enrollments (id, tenant_id, name, code_hash, expires_at, created_by) VALUES ('e2', 'owner', 'Laptop', 'h2', unixepoch() + 600, 'test')`);
    await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at) VALUES ('n1', 'owner', 'e1', 'PC-Ugur', 'k', 'online', ?, unixepoch())").bind(caps).run();
    await h.db.prepare("INSERT INTO execution_nodes (id, tenant_id, enrollment_id, name, public_key, status, capabilities_json, last_seen_at) VALUES ('n2', 'owner', 'e2', 'Laptop', 'k2', 'offline', ?, unixepoch() - 9000)").bind(caps).run();
    await h.env.CONFIG.put("node-coder-out:n1:codex", "auth");
    const { connections } = await page(h);
    expect(connections.find((entry) => entry.id === "coder:n1:claude")).toMatchObject({ state: "ok", label: "Claude Code auf „PC-Ugur“", detail: "Abo „Max“" });
    expect(connections.find((entry) => entry.id === "coder:n1:codex")).toMatchObject({ state: "error", reason: expect.stringContaining("Anmeldung") });
    expect(connections.find((entry) => entry.id === "coder:n2:claude")).toMatchObject({ state: "warning", reason: expect.stringContaining("nicht verbunden") });
  });

  it("checks a connection only for the owner", async () => {
    const h = apiHarness();
    expect((await h.request("/api/connections/check", { method: "POST", body: { id: "model:workers-ai" } })).status).toBe(403);
    expect((await h.request("/api/connections/check", { method: "POST", headers: OWNER, body: { id: "model:gibt-es-nicht" } })).status).toBe(404);
    // What the platform provides has nothing of the owner's to check.
    expect((await h.request("/api/connections/check", { method: "POST", headers: OWNER, body: { id: "model:workers-ai" } })).body).toMatchObject({ checked: false });
  });
});

describe("the bindings of a project", () => {
  it("derives the repository's connection from its owner, and waits where no account is connected", async () => {
    const h = apiHarness();
    await h.db.exec("INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('fremd', 'owner', 'Fremdes Repo', 'acme/shop', 'active')");
    expect(await row(h, "git.repository")).toMatchObject({ required: true, how: "derived", problem: null });

    const missing = await row(h, "git.repository", "fremd");
    expect(missing).toMatchObject({ required: true, how: "none", connections: [], problem: { code: "no_binding", blocksAll: true } });
    expect(missing.problem?.text).toContain("acme/shop");
    const stuck = await situation(h, "fremd");
    expect(stuck.blocked).toMatchObject({ code: "no_binding" });
    expect(stuck.waiting).toMatchObject({ code: "no_binding", label: "Keine Verbindung für eine Fähigkeit" });

    // The account connects the app: the reason is gone.
    await h.db.exec("INSERT INTO tenant_installations (installation_id, tenant_id, account, selection, status) VALUES (7, 'owner', 'Acme', 'all', 'active')");
    expect(await row(h, "git.repository", "fremd")).toMatchObject({ how: "derived", problem: null, connections: [expect.objectContaining({ id: "github:acme", state: "ok" })] });
    expect((await situation(h, "fremd")).blocked).toBeNull();

    // The installation is suspended: the connection is there and broken, which is another reason.
    await h.db.exec("UPDATE tenant_installations SET status = 'suspended' WHERE installation_id = 7");
    expect((await row(h, "git.repository", "fremd")).problem).toMatchObject({ code: "connection", blocksAll: true });
    expect((await situation(h, "fremd")).waiting).toMatchObject({ code: "connection", label: "Verbindung nicht erreichbar" });
    expect((await page(h)).connections.find((entry) => entry.id === "github:acme")).toMatchObject({ state: "error", reason: expect.stringContaining("nicht mehr aktiv") });
  });

  it("holds the autopilot in a project that cannot reach its repository, as a reason and not as a failure", async () => {
    const h = apiHarness();
    await h.db.exec(`INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('fremd', 'owner', 'Fremdes Repo', 'acme/shop', 'active');
      INSERT INTO project_autopilot (tenant_id, project_id, enabled) VALUES ('owner', 'fremd', 1)`);
    let ran = 0;
    const moves = { run: async () => ((ran += 1), { done: true as const, detail: "getan" }) };
    const [tick] = await runAutopilot(h.env, { tenantId: "owner", projectId: "fremd", moves });
    expect(tick).toMatchObject({ move: null, outcome: "waiting", reason: "no_binding" });
    expect(ran).toBe(0);
    expect(await h.db.one("SELECT last_reason, paused_at FROM project_autopilot WHERE project_id = 'fremd'")).toEqual({ last_reason: "no_binding", paused_at: null });
    expect(await h.db.rows("SELECT 1 FROM autopilot_log WHERE project_id = 'fremd'")).toEqual([]);
  });

  it("binds a chosen capability to one connection, and nothing else", async () => {
    const h = apiHarness();
    await h.db.exec(`INSERT INTO projects (id, tenant_id, name, repo, status) VALUES ('shop', 'owner', 'Shop', 'devUgur/shop', 'active');
      INSERT INTO project_apps (tenant_id, project_id, app, target, account, source) VALUES ('owner', '${PROJECT}', 'api', 'cloudflare-workers', 'Ugur', 'manifest');
      INSERT INTO project_apps (tenant_id, project_id, app, target, account, source) VALUES ('owner', 'shop', 'web', 'vercel', NULL, 'manifest')`);
    // Without a choice: what the manifest names.
    const observed = await row(h, "app.host");
    expect(observed).toMatchObject({ how: "derived", bound: null, required: false });
    expect(observed.connections.map((entry) => entry.id)).toEqual(["host:cloudflare-workers:ugur"]);
    expect(observed.candidates.map((entry) => entry.id).sort()).toEqual(["host:cloudflare-workers:ugur", "host:vercel:"]);

    expect((await bind(h, "app.host", "host:vercel:", {})).status).toBe(403);
    expect((await bind(h, "app.host", "host:gibt-es-nicht")).status).toBe(404);
    expect((await bind(h, "app.host", "model:workers-ai")).status).toBe(400);
    // What follows from another setting, or uses every connection, is not chosen here.
    expect(((await bind(h, "git.repository", "github:devugur")).body as { error: string }).error).toContain("Besitzer des Repositories");
    expect((await bind(h, "model.chat", "model:workers-ai")).status).toBe(400);
    expect((await bind(h, "gibt.es.nicht", "host:vercel:")).status).toBe(400);

    expect((await bind(h, "app.host", "host:vercel:")).status).toBe(200);
    expect(await row(h, "app.host")).toMatchObject({ how: "bound", bound: "host:vercel:", required: true, problem: null });
    expect((await page(h)).connections.find((entry) => entry.id === "host:vercel:")?.projects).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: PROJECT, how: "bound" }), expect.objectContaining({ id: "shop", how: "derived" })]),
    );
    const events = await h.db.rows<{ data: string }>("SELECT data FROM events WHERE type = 'project_binding_changed'");
    expect(events.map((event) => JSON.parse(event.data))).toEqual([expect.objectContaining({ capability: "app.host", connection: "host:vercel:" })]);

    // The connection goes away: the binding says so, and only the steps that need it wait.
    await h.db.exec("DELETE FROM project_apps WHERE project_id = 'shop'");
    expect((await row(h, "app.host")).problem).toMatchObject({ code: "no_binding", blocksAll: false });
    expect((await situation(h, PROJECT)).blocked).toBeNull();

    expect((await bind(h, "app.host", null)).status).toBe(200);
    expect(await row(h, "app.host")).toMatchObject({ how: "derived", bound: null, problem: null });
    expect(await h.db.rows("SELECT 1 FROM project_bindings")).toEqual([]);
  });
});

describe("what a project uses, computed", () => {
  const connection = (id: string, more: Partial<Connection> = {}): Connection => {
    const [plugin = "", ...rest] = id.split(":");
    return { id, plugin, key: rest.join(":"), label: id, owner: "account", capabilities: ["code.execute"], state: "ok", reason: null, checkedAt: null, detail: null, projectId: null, manage: "/settings/machines", ...more };
  };
  const project = (more: Partial<ProjectFacts> = {}): ProjectFacts => ({ id: "p", name: "P", repos: [], placement: "local-first", coder: null, hosts: [], ...more });
  const cloud = connection("coder:cloud", { owner: "platform" });
  const code = (facts: ProjectFacts, connections: Connection[]) => bindingsOf(facts, PLUGINS, connections, []).find((entry) => entry.capability === "code.execute")!;

  it("follows the project's place of work and its CLI", () => {
    const machines = [connection("coder:n1:claude"), connection("coder:n1:codex"), connection("coder:n2:claude", { projectId: "anderes" }), cloud];
    expect(code(project(), machines).connections.map((entry) => entry.id)).toEqual(["coder:n1:claude", "coder:n1:codex", "coder:cloud"]);
    expect(code(project({ placement: "cloud-only" }), machines).connections.map((entry) => entry.id)).toEqual(["coder:cloud"]);
    expect(code(project({ placement: "local-only", coder: "codex" }), machines).connections.map((entry) => entry.id)).toEqual(["coder:n1:codex"]);
  });

  it("names what is missing for a project that works only on the owner's machines", () => {
    expect(code(project(), [cloud])).toMatchObject({ required: false, problem: null });
    expect(code(project({ placement: "local-only" }), [cloud])).toMatchObject({ required: true, how: "none", problem: { code: "no_binding", blocksAll: false } });
    const offline = connection("coder:n1:claude", { state: "warning", reason: "Der Rechner „PC“ ist nicht verbunden." });
    expect(code(project({ placement: "local-only" }), [offline, cloud]).problem).toMatchObject({ code: "connection", text: expect.stringContaining("nicht verbunden") });
  });
});
