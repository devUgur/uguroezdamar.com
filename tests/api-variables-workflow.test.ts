import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetWorkflowKeys } from "../apps/api/src/variables/workflow.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Structure plan S7, ADR 0072: a run of the platform's deploy workflow reads the vault with the identity GitHub
 * signs for the job. No secret in the repository; the claims decide project and stage.
 */
const OWNER = { "x-portal-scopes": "variables:write" };
const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "https://api.test";
const WORKFLOW = "devUgur/uguroezdamar.com/.github/workflows/project-deploy.yml@refs/tags/env-v2";

const encode = (input: ArrayBuffer | string): string => {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

let github: CryptoKeyPair;
let stranger: CryptoKeyPair;
let jwks: { keys: JsonWebKey[] };

beforeAll(async () => {
  const generate = () => crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  github = await generate();
  stranger = await generate();
  jwks = { keys: [{ ...(await crypto.subtle.exportKey("jwk", github.publicKey)), kid: "key-1" } as JsonWebKey] };
});

let fetched = 0;
beforeEach(() => {
  forgetWorkflowKeys();
  fetched = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      if (String(input) !== `${ISSUER}/.well-known/jwks`) throw new Error(`unerwarteter Aufruf: ${String(input)}`);
      fetched += 1;
      return new Response(JSON.stringify(jwks), { headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const now = () => Math.floor(Date.now() / 1000);
/** The claims of a push to dev in the project's repository, as GitHub signs them for the deploy job. */
const devRun = (): Record<string, unknown> => ({
  iss: ISSUER,
  aud: AUDIENCE,
  exp: now() + 300,
  nbf: now() - 5,
  repository: "devUgur/Laden",
  ref: "refs/heads/dev",
  event_name: "push",
  environment: "web-dev",
  job_workflow_ref: WORKFLOW,
  run_id: "4711",
});

async function sign(claims: Record<string, unknown>, key: CryptoKey = github.privateKey, kid = "key-1"): Promise<string> {
  const unsigned = `${encode(JSON.stringify({ alg: "RS256", typ: "JWT", kid }))}.${encode(JSON.stringify(claims))}`;
  return `${unsigned}.${encode(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)))}`;
}

async function harness() {
  const h = apiHarness({ PROVIDER_KEYS_SECRET: "a".repeat(48) });
  await h.db.exec("INSERT INTO projects (id, tenant_id, name, status, repo) VALUES ('laden', 'owner', 'Laden', 'active', 'devUgur/laden')");
  await h.db.exec("INSERT INTO project_repositories (id, tenant_id, project_id, repo, is_primary, default_branch, status) VALUES ('r-laden', 'owner', 'laden', 'devUgur/laden', 1, 'main', 'active')");
  const put = (name: string, body: Record<string, unknown>) => h.request(`/api/projects/laden/variables/${name}`, { method: "PUT", headers: OWNER, body });
  await put("CLOUDFLARE_API_TOKEN", { stage: "development", value: "dev-zugang" });
  await put("CLOUDFLARE_API_TOKEN", { stage: "production", value: "prod-zugang" });
  await put("CLOUDFLARE_API_TOKEN", { stage: "preview", value: "vorschau-zugang" });
  await put("SITE_NAME", { stage: "all", value: "Laden", kind: "plain" });
  // Another project's value never travels with this one.
  await h.request("/api/projects/uguroezdamar/variables/CLOUDFLARE_API_TOKEN", { method: "PUT", headers: OWNER, body: { stage: "development", value: "fremd" } });
  const read = async (claims: Record<string, unknown>, key?: CryptoKey, kid?: string) => h.request("/api/variables/workflow", { auth: false, headers: { authorization: `Bearer ${await sign(claims, key, kid)}` } });
  return { h, read };
}

describe("the vault for the deploy workflow (OIDC)", () => {
  it("gives a run on dev the development variables of its project, and says which are plain", async () => {
    const { h, read } = await harness();
    const answer = await read(devRun());
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ project: "laden", stage: "development", variables: { CLOUDFLARE_API_TOKEN: "dev-zugang", SITE_NAME: "Laden" }, plain: ["SITE_NAME"] });
    // The log names the run, and no value.
    const audit = await h.db.rows<{ actor: string; detail: string }>("SELECT actor, detail FROM variable_audit WHERE action = 'deliver' AND owner_id = 'laden'");
    expect(audit).toEqual([{ actor: "workflow:devugur/laden#4711", detail: "2 Variablen" }]);
    // GitHub's keys are fetched once and kept.
    await read(devRun());
    expect(fetched).toBe(1);
  });

  it("decides the stage from the claims: preview for a pull request, production only from the default branch", async () => {
    const { read } = await harness();
    const pull = await read({ ...devRun(), event_name: "pull_request", ref: "refs/pull/7/merge", environment: undefined });
    expect(pull.body).toMatchObject({ stage: "preview", variables: { CLOUDFLARE_API_TOKEN: "vorschau-zugang" } });
    const production = await read({ ...devRun(), ref: "refs/heads/main", environment: "web-production" });
    expect(production.body).toMatchObject({ stage: "production", variables: { CLOUDFLARE_API_TOKEN: "prod-zugang" } });

    // A pull request that names the production environment still gets the preview.
    const posing = await read({ ...devRun(), event_name: "pull_request", ref: "refs/pull/7/merge", environment: "web-production" });
    expect(posing.body).toMatchObject({ stage: "preview" });
    // Production from another branch, dev from another branch, and events that deploy nothing: no stage.
    for (const claims of [
      { ref: "refs/heads/agent/ugr-1", environment: "web-production" },
      { ref: "refs/heads/dev", environment: "web-production" },
      { ref: "refs/heads/agent/ugr-1", environment: "web-dev" },
      { ref: "refs/tags/v1", environment: "web-production" },
      { environment: undefined },
      { event_name: "pull_request_target" },
    ]) {
      const refused = await read({ ...devRun(), ...claims });
      expect(refused.status, JSON.stringify(claims)).toBe(403);
      expect(JSON.stringify(refused.body)).not.toContain("zugang");
    }
  });

  it("refuses a token GitHub did not sign for this API, or that has run out", async () => {
    const { read, h } = await harness();
    const refused = [
      await read(devRun(), stranger.privateKey),
      await read(devRun(), github.privateKey, "key-9"),
      await read({ ...devRun(), iss: "https://token.actions.example.com" }),
      await read({ ...devRun(), aud: "https://api.uguroezdamar.com" }),
      await read({ ...devRun(), exp: now() - 600 }),
      await read({ ...devRun(), nbf: now() + 600 }),
      await h.request("/api/variables/workflow", { auth: false, headers: { authorization: "Bearer a.b.c" } }),
      await h.request("/api/variables/workflow", { auth: false }),
    ];
    for (const answer of refused) {
      expect(answer.status).toBe(401);
      expect(JSON.stringify(answer.body)).not.toContain("zugang");
    }
    // An unsigned token ("alg none") is no token.
    const unsigned = `${encode(JSON.stringify({ alg: "none", kid: "key-1" }))}.${encode(JSON.stringify(devRun()))}.`;
    expect((await h.request("/api/variables/workflow", { auth: false, headers: { authorization: `Bearer ${unsigned}` } })).status).toBe(401);
    expect((await h.request("/api/variables/workflow", { auth: false, method: "POST" })).status).toBe(405);
  });

  it("serves only the platform's deploy workflow at a release tag", async () => {
    const { read } = await harness();
    for (const ref of [
      "devUgur/laden/.github/workflows/deploy.yml@refs/heads/dev",
      "someone/uguroezdamar.com/.github/workflows/project-deploy.yml@refs/tags/env-v2",
      "devUgur/uguroezdamar.com/.github/workflows/project-deploy.yml@refs/heads/agent/ugr-1",
      "devUgur/uguroezdamar.com/.github/workflows/project-deploy.yml@refs/tags/env-v2-test",
      "devUgur/uguroezdamar.com/.github/workflows/other.yml@refs/tags/env-v2",
      undefined,
    ]) {
      const answer = await read({ ...devRun(), job_workflow_ref: ref });
      expect(answer.status, String(ref)).toBe(403);
      expect(JSON.stringify(answer.body)).not.toContain("zugang");
    }
  });

  it("knows only repositories of active projects", async () => {
    const { h, read } = await harness();
    expect((await read({ ...devRun(), repository: "devUgur/anderes" })).status).toBe(403);
    expect((await read({ ...devRun(), repository: undefined })).status).toBe(403);
    await h.db.exec("UPDATE projects SET status = 'archived' WHERE id = 'laden'");
    expect((await read(devRun())).status).toBe(403);
    await h.db.exec("UPDATE projects SET status = 'active' WHERE id = 'laden'");
    await h.db.exec("UPDATE project_repositories SET status = 'archived' WHERE id = 'r-laden'");
    expect((await read(devRun())).status).toBe(403);
  });

  describe("with the project's own names (ADR 0079)", () => {
    const OWN = "devUgur/laden/.github/workflows/deploy.yml";
    const profile = (github: Record<string, unknown>, deploy = "project") => JSON.stringify({ mode: "own", secrets: { store: "vault" }, deploy, github });
    async function declared(github: Record<string, unknown>, deploy?: string) {
      const made = await harness();
      await made.h.db.exec(`INSERT INTO project_manifests (tenant_id, project_id, state, ref, environment) VALUES ('owner', 'laden', 'present', 'main', '${profile(github, deploy)}')`);
      return made;
    }
    const names = { development: { environment: "dev" }, production: { environment: "prod" } };
    /** A push to dev in the project's own workflow, as GitHub signs it. */
    const ownRun = (): Record<string, unknown> => ({ ...devRun(), environment: "dev", job_workflow_ref: `${OWN}@refs/heads/dev` });

    it("lets the workflow the profile names read, by the profile's environment names", async () => {
      const { h, read } = await declared({ workflow: ".github/workflows/deploy.yml", ...names });
      expect((await read(ownRun())).body).toMatchObject({ project: "laden", stage: "development", variables: { CLOUDFLARE_API_TOKEN: "dev-zugang" } });
      const production = await read({ ...ownRun(), ref: "refs/heads/main", environment: "Prod", job_workflow_ref: `${OWN}@refs/heads/main` });
      expect(production.body).toMatchObject({ stage: "production", variables: { CLOUDFLARE_API_TOKEN: "prod-zugang" } });
      const audit = await h.db.rows<{ actor: string }>("SELECT actor FROM variable_audit WHERE action = 'deliver' AND owner_id = 'laden'");
      expect(audit.map((row) => row.actor)).toEqual(["workflow:devugur/laden#4711", "workflow:devugur/laden#4711"]);
    });

    it("gives nothing to another branch, another file, another repository's file, or a pull request", async () => {
      const { read } = await declared({ workflow: ".github/workflows/deploy.yml", ...names });
      for (const claims of [
        // Production's name from the dev branch, and dev's name from the default branch.
        { environment: "prod" },
        { ref: "refs/heads/main", job_workflow_ref: `${OWN}@refs/heads/main` },
        { ref: "refs/heads/agent/ugr-1", environment: "prod", job_workflow_ref: `${OWN}@refs/heads/agent/ugr-1` },
        // The file taken from another ref than the run's, another file, a file elsewhere.
        { ref: "refs/heads/main", environment: "prod", job_workflow_ref: `${OWN}@refs/heads/dev` },
        { job_workflow_ref: "devUgur/laden/.github/workflows/other.yml@refs/heads/dev" },
        { job_workflow_ref: "someone/else/.github/workflows/deploy.yml@refs/heads/dev" },
        { ref: "refs/tags/v1", environment: "prod", job_workflow_ref: `${OWN}@refs/tags/v1` },
        // The platform's endings no longer count once the profile names its own.
        { environment: "web-dev" },
        { environment: undefined },
        // A pull request can change the project's own file: no preview through it.
        { event_name: "pull_request", ref: "refs/pull/7/merge", job_workflow_ref: `${OWN}@refs/pull/7/merge` },
      ]) {
        const refused = await read({ ...ownRun(), ...claims });
        expect(refused.status, JSON.stringify(claims)).toBe(403);
        expect(JSON.stringify(refused.body)).not.toContain("zugang");
      }
    });

    it("keeps the platform's workflow as the only reader where the profile names no file", async () => {
      const { read } = await declared({ development: { environment: "staging", branch: "develop" }, production: { environment: "live" } }, "workflow");
      expect((await read(ownRun())).status).toBe(403);
      // The platform's workflow reads by the declared names and the declared branch.
      expect((await read({ ...devRun(), ref: "refs/heads/develop", environment: "staging" })).body).toMatchObject({ stage: "development" });
      expect((await read({ ...devRun(), ref: "refs/heads/main", environment: "live" })).body).toMatchObject({ stage: "production" });
      expect((await read({ ...devRun(), environment: "staging" })).status).toBe(403);
      expect((await read({ ...devRun(), environment: "web-dev" })).status).toBe(403);
      // A pull request through the platform's workflow still gets the preview.
      expect((await read({ ...devRun(), event_name: "pull_request", ref: "refs/pull/7/merge", environment: undefined })).body).toMatchObject({ stage: "preview" });
    });

    it("never lets a dev branch that is the default branch read development", async () => {
      const { read } = await declared({ workflow: ".github/workflows/deploy.yml", development: { environment: "dev", branch: "main" }, production: { environment: "prod" } });
      expect((await read({ ...ownRun(), ref: "refs/heads/main", job_workflow_ref: `${OWN}@refs/heads/main` })).status).toBe(403);
    });

    it("falls back to the platform's rule where the stored profile is broken", async () => {
      const { h, read } = await harness();
      await h.db.exec("INSERT INTO project_manifests (tenant_id, project_id, state, ref, environment) VALUES ('owner', 'laden', 'present', 'main', '{\"mode\":\"own\",\"github\":{\"workflow\":\"x\"}}')");
      expect((await read(ownRun())).status).toBe(403);
      expect((await read(devRun())).body).toMatchObject({ stage: "development" });
    });
  });
});
