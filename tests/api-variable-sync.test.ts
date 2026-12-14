import { afterEach, describe, expect, it, vi } from "vitest";
import { syncChanged } from "../apps/api/src/variables/sync.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0077: the vault's variables are passed on to the Vercel project of an app, and only what the platform wrote is removed there. */

const OWNER = { "x-portal-scopes": "variables:write" };
const SECRET = "a".repeat(48);
const MARKER = "wert-der-nur-zu-vercel-geht-8e1f";
const TOKEN = "vercel-token-nur-im-kopf-der-anfrage";
const base = "/api/projects/uguroezdamar";

interface RemoteEnv {
  id: string;
  key: string;
  value: string;
  type: string;
  target: string[];
  gitBranch?: string;
}

/** Vercel's environment API for one project, as far as the platform uses it. */
function fakeVercel(options: { reject?: string[]; status?: number } = {}) {
  const envs: RemoteEnv[] = [];
  const calls: { method: string; path: string; auth: string | null; teamId: string | null }[] = [];
  let next = 1;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? "GET";
      calls.push({ method, path: url.pathname, auth: new Headers(init?.headers).get("authorization"), teamId: url.searchParams.get("teamId") });
      if (url.origin !== "https://api.vercel.com") throw new Error(`unexpected host ${url.origin}`);
      if (options.status) return Response.json({ error: { code: "forbidden", message: "Not authorized" } }, { status: options.status });
      if (method === "GET" && url.pathname === "/v9/projects/my-site/env") return Response.json({ envs: envs.map(({ value: _value, ...rest }) => rest) });
      if (method === "POST" && url.pathname === "/v10/projects/my-site/env") {
        const failed: { error: { key: string; code: string } }[] = [];
        for (const entry of JSON.parse(String(init?.body)) as Omit<RemoteEnv, "id">[]) {
          if (options.reject?.includes(entry.key)) {
            failed.push({ error: { key: entry.key, code: "ENV_INVALID" } });
            continue;
          }
          const existing = envs.find((env) => env.key === entry.key && env.target.join() === entry.target.join() && env.gitBranch === entry.gitBranch);
          if (existing) Object.assign(existing, entry);
          else envs.push({ ...entry, id: `env_${next++}` });
        }
        return Response.json({ created: [], failed });
      }
      const removal = url.pathname.match(/^\/v9\/projects\/my-site\/env\/(env_\d+)$/);
      if (method === "DELETE" && removal) {
        envs.splice(envs.findIndex((env) => env.id === removal[1]), 1);
        return Response.json({});
      }
      return Response.json({ error: { code: "not_found" } }, { status: 404 });
    }),
  );
  return { envs, calls, writes: () => calls.filter((call) => call.method !== "GET").length };
}

async function harness() {
  const h = apiHarness({ PROVIDER_KEYS_SECRET: SECRET });
  await h.db.exec("DELETE FROM project_apps WHERE project_id = 'uguroezdamar'");
  await h.db.exec("INSERT INTO project_apps (tenant_id, project_id, app, target, vercel_project, source) VALUES ('owner', 'uguroezdamar', 'site', 'vercel', 'my-site', 'manifest')");
  await h.db.exec("INSERT INTO project_apps (tenant_id, project_id, app, target, source) VALUES ('owner', 'uguroezdamar', 'api', 'cloudflare-workers', 'manifest')");
  return h;
}

type Harness = Awaited<ReturnType<typeof harness>>;
const put = (h: Harness, name: string, body: Record<string, unknown>) => h.request(`${base}/variables/${name}`, { method: "PUT", headers: OWNER, body });
const sync = (h: Harness, body: Record<string, unknown>) => h.request(`${base}/variable-sync`, { method: "POST", headers: OWNER, body });

async function filled(h: Harness): Promise<void> {
  await put(h, "VERCEL_TOKEN", { stage: "all", value: TOKEN });
  await put(h, "VERCEL_TEAM_ID", { stage: "all", value: "team_1", kind: "plain" });
  await put(h, "CLOUDFLARE_API_TOKEN", { stage: "all", value: "cf-token" });
  await put(h, "DATABASE_URL", { stage: "production", value: MARKER });
  await put(h, "DATABASE_URL", { stage: "development", value: "dev-db" });
  await put(h, "SITE_URL", { stage: "all", value: "https://example.test", kind: "plain" });
  await put(h, "NEXT_PUBLIC_KEY", { stage: "all", value: "pk_1" });
}

interface Plan {
  app: string;
  stage: string;
  set: string[];
  remove: string[];
  unchanged: string[];
  foreign: string[];
}
const plansOf = (answer: { body: unknown }) => (answer.body as { plans: Plan[] }).plans;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("passing variables on to Vercel (ADR 0077)", () => {
  it("plans without writing, and names what it would do", async () => {
    const h = await harness();
    const remote = fakeVercel();
    await filled(h);
    const answer = await sync(h, { stage: "production" });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ applied: false });
    expect(plansOf(answer)).toEqual([{ app: "site", vercelProject: "my-site", stage: "production", set: ["DATABASE_URL", "NEXT_PUBLIC_KEY", "SITE_URL"], remove: [], unchanged: [], foreign: [] }]);
    expect(remote.writes()).toBe(0);
    expect(JSON.stringify(answer.body)).not.toContain(MARKER);
    // The token travels in the request's head, to the team the vault names.
    expect(remote.calls[0]).toMatchObject({ auth: `Bearer ${TOKEN}`, teamId: "team_1" });
  });

  it("writes a stage where it belongs at Vercel, never the access itself, and remembers names only", async () => {
    const h = await harness();
    const remote = fakeVercel();
    await filled(h);
    expect((await sync(h, { stage: "production", apply: true })).body).toMatchObject({ applied: true });
    expect((await sync(h, { stage: "development", apply: true })).status).toBe(200);

    const shown = remote.envs.map((env) => `${env.key} ${env.target.join()} ${env.gitBranch ?? "-"} ${env.type}`).sort();
    expect(shown).toEqual([
      "DATABASE_URL preview dev sensitive",
      "DATABASE_URL production - sensitive",
      "NEXT_PUBLIC_KEY preview dev plain",
      "NEXT_PUBLIC_KEY production - plain",
      "SITE_URL preview dev plain",
      "SITE_URL production - plain",
    ]);
    expect(remote.envs.find((env) => env.key === "DATABASE_URL" && env.target[0] === "production")?.value).toBe(MARKER);
    expect(remote.envs.find((env) => env.key === "DATABASE_URL" && env.gitBranch === "dev")?.value).toBe("dev-db");

    // The platform's own record and log hold names, never a value.
    const state = await h.db.rows("SELECT * FROM variable_sync_state");
    expect(state).toHaveLength(6);
    expect(JSON.stringify(state)).not.toContain(MARKER);
    const audit = await h.db.rows<{ action: string; detail: string }>("SELECT action, detail FROM variable_audit WHERE action = 'sync'");
    expect(audit.map((row) => row.detail)).toEqual(["Vercel my-site: 3 gesetzt, 0 entfernt", "Vercel my-site: 3 gesetzt, 0 entfernt"]);

    // Again: nothing to do, nothing written.
    const before = remote.writes();
    expect(plansOf(await sync(h, { stage: "production", apply: true }))[0]).toMatchObject({ set: [], unchanged: ["DATABASE_URL", "NEXT_PUBLIC_KEY", "SITE_URL"] });
    expect(remote.writes()).toBe(before);
  });

  it("writes what changed, removes what it wrote and the vault dropped, and leaves foreign names alone", async () => {
    const h = await harness();
    const remote = fakeVercel();
    await filled(h);
    await sync(h, { stage: "production", apply: true });
    remote.envs.push({ id: "env_900", key: "SET_BY_HAND", value: "x", type: "plain", target: ["production"] });
    remote.envs.push({ id: "env_901", key: "SITE_URL", value: "other", type: "plain", target: ["preview"] });

    await put(h, "DATABASE_URL", { stage: "production", value: "neuer-wert" });
    expect((await h.request(`${base}/variables/SITE_URL?stage=all`, { method: "DELETE", headers: OWNER })).status).toBe(200);
    const plan = plansOf(await sync(h, { stage: "production" }))[0];
    expect(plan).toMatchObject({ set: ["DATABASE_URL"], remove: ["SITE_URL"], unchanged: ["NEXT_PUBLIC_KEY"], foreign: ["SET_BY_HAND"] });

    await sync(h, { stage: "production", apply: true });
    const production = remote.envs.filter((env) => env.target[0] === "production").map((env) => env.key).sort();
    expect(production).toEqual(["DATABASE_URL", "NEXT_PUBLIC_KEY", "SET_BY_HAND"]);
    expect(remote.envs.find((env) => env.key === "DATABASE_URL")?.value).toBe("neuer-wert");
    // The same name in another scope was never the platform's to remove.
    expect(remote.envs.some((env) => env.id === "env_901")).toBe(true);
  });

  it("passes changes on by itself where the owner switched that on", async () => {
    const h = await harness();
    const remote = fakeVercel();
    await filled(h);
    expect(await syncChanged(h.env)).toBe(0);
    expect(remote.calls).toHaveLength(0);

    expect((await h.request(`${base}/variable-sync`, { method: "PUT", headers: OWNER, body: { auto: true, stages: ["production"] } })).body).toMatchObject({ settings: { auto: true, stages: ["production"] } });
    expect(await syncChanged(h.env)).toBe(1);
    expect(remote.envs.map((env) => env.key).sort()).toEqual(["DATABASE_URL", "NEXT_PUBLIC_KEY", "SITE_URL"]);
    // Nothing changed since: the next tick does not even ask Vercel.
    const asked = remote.calls.length;
    expect(await syncChanged(h.env)).toBe(0);
    expect(remote.calls).toHaveLength(asked);

    await put(h, "DATABASE_URL", { stage: "production", value: "neuer-wert" });
    expect(await syncChanged(h.env)).toBe(1);
    expect(remote.envs.find((env) => env.key === "DATABASE_URL")?.value).toBe("neuer-wert");
    expect((await h.request(`${base}/variable-sync`, { method: "PUT", headers: OWNER, body: { stages: ["staging"] } })).status).toBe(400);
  });

  it("says why it cannot, without a token, without an app, or when Vercel refuses", async () => {
    const h = await harness();
    fakeVercel({ status: 403 });
    await put(h, "DATABASE_URL", { stage: "production", value: MARKER });
    const noToken = await sync(h, { stage: "production", apply: true });
    expect(noToken.status).toBe(409);
    expect((noToken.body as { blocked: string }).blocked).toMatch(/VERCEL_TOKEN/);

    await put(h, "VERCEL_TOKEN", { stage: "all", value: TOKEN });
    const refused = await sync(h, { stage: "production", apply: true });
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).not.toContain(TOKEN);
    expect((refused.body as { error: string }).error).toBe("Vercel lehnt ab (HTTP 403, forbidden).");

    await h.db.exec("DELETE FROM project_apps WHERE target = 'vercel'");
    expect(((await sync(h, { stage: "production" })).body as { blocked: string }).blocked).toMatch(/keine App/);
    expect((await sync(h, { stage: "staging" })).status).toBe(400);
    expect((await h.request(`${base}/variable-sync`, { method: "POST", headers: { "x-portal-scopes": "github:write" }, body: {} })).status).toBe(403);
  });

  it("keeps what Vercel took and reports what it refused, by name", async () => {
    const h = await harness();
    const remote = fakeVercel({ reject: ["SITE_URL"] });
    await filled(h);
    const answer = await sync(h, { stage: "production", apply: true });
    expect(answer.status).toBe(502);
    expect((answer.body as { error: string }).error).toBe("Vercel hat 1 Variablen von my-site (production) nicht angenommen: SITE_URL.");
    expect(remote.envs.map((env) => env.key).sort()).toEqual(["DATABASE_URL", "NEXT_PUBLIC_KEY"]);
    // The next run tries the refused one again and leaves the others alone.
    expect(plansOf(await sync(h, { stage: "production" }))[0]).toMatchObject({ set: ["SITE_URL"], unchanged: ["DATABASE_URL", "NEXT_PUBLIC_KEY"] });
  });
});
