import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { completeAppRegistration } from "../apps/api/src/github/app-routes.ts";
import { loadGithubApp, reloadGithubApp } from "../apps/api/src/github/app-store.ts";
import { githubToken } from "../apps/api/src/github/credentials.ts";
import { APP_PERMISSIONS, appManifest, missingPermissions } from "../apps/api/src/github/manifest.ts";
import { completeUserAuthorization, userSignIn, userToken } from "../apps/api/src/github/user-auth.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0046: one GitHub App, registered from the manifest in one click, its credentials sealed in the database. */
const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const PORTAL = "https://portal.example.com/projects";
const owner = { "x-portal-scopes": "github:write" };

afterEach(() => vi.unstubAllGlobals());

function harness() {
  return apiHarness({ PROVIDER_KEYS_SECRET: "platform-key-for-tests-0123456789abcdef", API_ENV: "dev" });
}

async function registerApp(h: ReturnType<typeof harness>) {
  const started = (await h.request("/api/github/app/manifest", { method: "POST", headers: owner, body: { returnTo: PORTAL } })).body as { action: string; manifest: string };
  const state = new URL(started.action).searchParams.get("state") ?? "";
  const conversion = { id: 4242, slug: "uguroezdamar-agents-dev", owner: { login: "devUgur" }, client_id: "Iv1.abc", client_secret: "client-secret", webhook_secret: "hook-secret", pem };
  const fetcher = (async (url: string) => (String(url).includes("/app-manifests/abc123/conversions") ? Response.json(conversion) : new Response("no", { status: 500 }))) as unknown as typeof fetch;
  const back = await completeAppRegistration(h.env, new URL(`https://api.test/api/github/app/created?code=abc123&state=${encodeURIComponent(state)}`), fetcher);
  return { started, state, back, fetcher };
}

describe("the manifest", () => {
  it("asks for exactly the rights the agents use and signs the user in during installation", () => {
    const manifest = appManifest({ apiOrigin: "https://api-dev.uguroezdamar.com/", portalOrigin: "https://portal.example.com", stage: "dev" });
    expect(manifest).toMatchObject({
      name: "uguroezdamar Agents dev",
      hook_attributes: { url: "https://api-dev.uguroezdamar.com/webhooks/github" },
      redirect_url: "https://api-dev.uguroezdamar.com/api/github/app/created",
      callback_urls: ["https://api-dev.uguroezdamar.com/api/github/setup"],
      request_oauth_on_install: true,
      public: false,
    });
    expect(APP_PERMISSIONS).toMatchObject({ contents: "write", pull_requests: "write", issues: "write", workflows: "write" });
    expect(APP_PERMISSIONS).toMatchObject({ deployments: "read" });
    expect(manifest.default_events).toEqual(["issues", "pull_request", "check_suite", "push", "deployment", "deployment_status"]);
    // An installation from before E1 lacks the right to read deployments (ADR 0063): the office shows it as missing.
    expect(missingPermissions({ contents: "write", pull_requests: "write", issues: "read", checks: "read", actions: "read", statuses: "read", metadata: "read" })).toEqual(["issues:write", "workflows:write", "deployments:read"]);
  });
});

describe("registering the app in one click", () => {
  it("stores the credentials sealed, loads them into the platform and refuses a second use of the link", async () => {
    const h = harness();
    const { started, state, back, fetcher } = await registerApp(h);
    expect(started.action).toMatch(/^https:\/\/github\.com\/settings\/apps\/new\?state=/);
    expect(JSON.parse(started.manifest).default_permissions).toEqual(APP_PERMISSIONS);
    expect(back.status).toBe(302);
    expect(new URL(back.headers.get("location") ?? "").searchParams.get("notice")).toContain("GitHub App angelegt");

    const raw = JSON.stringify(await h.db.prepare("SELECT * FROM github_app").first());
    expect(raw).toContain("uguroezdamar-agents-dev");
    expect(raw).not.toContain("BEGIN RSA PRIVATE KEY");
    expect(raw).not.toContain("hook-secret");

    reloadGithubApp(h.env);
    await loadGithubApp(h.env);
    expect(h.env).toMatchObject({ AGENT_GH_APP_ID: "4242", AGENT_GH_CLIENT_ID: "Iv1.abc", AGENT_GH_WEBHOOK_SECRET: "hook-secret", GITHUB_APP_SOURCE: "database" });
    expect(h.env.AGENT_GH_APP_PRIVATE_KEY).toContain("BEGIN RSA PRIVATE KEY");

    const again = await completeAppRegistration(h.env, new URL(`https://api.test/api/github/app/created?code=abc123&state=${encodeURIComponent(state)}`), fetcher);
    expect(new URL(again.headers.get("location") ?? "").searchParams.get("error")).toContain("schon benutzt");
    expect((await h.request("/api/github/app/manifest", { method: "POST", headers: owner, body: { returnTo: PORTAL } })).status).toBe(409);
    expect((await h.request("/api/github/app/manifest", { method: "POST", body: { returnTo: PORTAL } })).status).toBe(403);
  });

  it("no longer falls back to a personal token once the app came from the manifest", async () => {
    const h = harness();
    await registerApp(h);
    const env = h.env as Env & { AGENT_GITHUB_TOKEN?: string };
    env.AGENT_GITHUB_TOKEN = "old-personal-token";
    reloadGithubApp(env);
    await loadGithubApp(env);
    vi.stubGlobal("fetch", async () => Response.json([]));
    await env.CONFIG.delete("github:installations");
    await expect(githubToken(env, "owner", "devUgur")).rejects.toThrow(/nicht installiert/);
  });

  it("uses the stored app on paths that never loaded it, like a node's answer or the cron", async () => {
    // Proof run of 30.11.2026: the commit of a local implementation went out with the personal token and got a 403.
    const h = harness();
    await registerApp(h);
    const env = h.env as Env & { AGENT_GITHUB_TOKEN?: string; AGENT_GH_APP_ID?: string; GITHUB_APP_SOURCE?: string };
    env.AGENT_GITHUB_TOKEN = "old-personal-token";
    // A fresh entry: nothing of the app is in the environment yet.
    delete env.AGENT_GH_APP_ID;
    delete env.GITHUB_APP_SOURCE;
    reloadGithubApp(env);
    vi.stubGlobal("fetch", async () => Response.json([]));
    await env.CONFIG.delete("github:installations");
    await expect(githubToken(env, "owner", "devUgur")).rejects.toThrow(/nicht installiert/);
    expect(env.GITHUB_APP_SOURCE).toBe("database");
  });
});

describe("the user sign-in that comes with installing", () => {
  it("keeps the user's access sealed and renews it before it expires", async () => {
    const h = harness();
    const { state } = await registerApp(h);
    reloadGithubApp(h.env);
    await loadGithubApp(h.env);
    let issued = 0;
    const fetcher = (async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/login/oauth/access_token")) {
        issued += 1;
        const body = JSON.parse(String(init?.body)) as { code?: string; grant_type?: string };
        return Response.json({ access_token: body.grant_type === "refresh_token" ? "user-token-2" : "user-token-1", expires_in: 28_800, refresh_token: `refresh-${issued}`, refresh_token_expires_in: 15_811_200 });
      }
      if (String(url).endsWith("/user")) return Response.json({ login: "devUgur" });
      return new Response("no", { status: 500 });
    }) as unknown as typeof fetch;
    const now = 2_000_000_000;
    expect(await completeUserAuthorization(h.env, state, "usercode1", fetcher, now)).toContain("devUgur");
    expect(await userSignIn(h.env, "owner")).toMatchObject({ login: "devUgur" });
    expect(JSON.stringify(await h.db.prepare("SELECT * FROM github_user_tokens").first())).not.toContain("user-token-1");
    expect(await userToken(h.env, "owner", fetcher, now + 60)).toBe("user-token-1");
    // Eight hours later the access is renewed with the refresh token.
    expect(await userToken(h.env, "owner", fetcher, now + 28_800)).toBe("user-token-2");
    expect(issued).toBe(2);
  });
});
