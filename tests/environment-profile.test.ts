import { describe, expect, it } from "vitest";

import { APP_TARGETS, parseManifest, PLATFORM_SCHEMA } from "../apps/api/src/environments/manifest.ts";
import { ACCOUNT_PROVIDERS, CREDENTIAL_SOURCES, DEPLOYERS, ENVIRONMENT_MODES, PLATFORM_PROFILE, storedProfile } from "../apps/api/src/environments/profile.ts";

const apps = [{ id: "web", kind: "web", target: "cloudflare-workers" }];
const store = { store: "infisical", project: "50635bbf-0000-4000-8000-000000000000", domain: "https://eu.infisical.com" };
const account = { provider: "cloudflare", id: "a".repeat(32) };
const parse = (extra: Record<string, unknown>, list: unknown[] = apps) => parseManifest(JSON.stringify({ apps: list, ...extra }));
const errorOf = (extra: Record<string, unknown>, list?: unknown[]) => {
  const result = parse(extra, list);
  return "error" in result ? result.error : null;
};

describe("environment profile in .github/platform.json (ADR 0074)", () => {
  it("keeps a manifest without project and profile as it was", () => {
    expect(parse({})).toMatchObject({ project: null, environment: null, apps: [{ id: "web" }] });
  });

  it("reads the project key several repositories share", () => {
    expect(parse({ project: "VRL" })).toMatchObject({ project: "VRL" });
    expect(errorOf({ project: "vrl" })).toContain("project: das Kürzel");
    expect(errorOf({ project: "TOOLONGKEY" })).toContain("project: das Kürzel");
  });

  it("reads a platform profile and fills what it leaves out", () => {
    expect(parse({ environment: { mode: "platform" } })).toMatchObject({ environment: PLATFORM_PROFILE });
  });

  it("reads a project with its own store, accounts and delivery", () => {
    const result = parse(
      { project: "VRL", environment: { mode: "own", secrets: store, accounts: { viralsync: { ...account, credentials: "secrets" } } } },
      [{ id: "api", kind: "api", target: "cloudflare-workers", production: { domain: "api.viralsync.io", account: "viralsync" } }, { id: "marketing", kind: "static", target: "cloudflare-pages" }],
    );
    expect(result).toMatchObject({
      project: "VRL",
      environment: {
        mode: "own",
        deploy: "project",
        secrets: { store: "infisical", stages: { dev: "dev", production: "prod" } },
        accounts: { viralsync: { provider: "cloudflare", credentials: "secrets" } },
      },
    });
  });

  it("reads which GitHub environment belongs to which stage of the vault (ADR 0079)", () => {
    const own = { mode: "own", secrets: { store: "vault" } };
    expect(parse({ environment: { ...own, github: { workflow: ".github/workflows/deploy.yml", development: { environment: "dev" }, production: { environment: "prod" } } } })).toMatchObject({
      environment: { deploy: "project", github: { workflow: ".github/workflows/deploy.yml", development: { environment: "dev", branch: "dev" }, production: { environment: "prod" } } },
    });
    expect(parse({ environment: { mode: "platform", github: { development: { environment: "staging", branch: "develop" } } } })).toMatchObject({ environment: { github: { development: { environment: "staging", branch: "develop" } } } });
    // A profile without it carries no such key.
    expect(parse({ environment: { mode: "platform" } })?.environment).not.toHaveProperty("github");

    expect(errorOf({ environment: { ...own, github: {} } })).toContain("environment.github: development oder production erwartet");
    expect(errorOf({ environment: { ...own, github: { development: { environment: "x" }, production: { environment: "X" } } } })).toContain("verschiedene GitHub-Umgebungen");
    expect(errorOf({ environment: { ...own, github: { production: { environment: "prod", branch: "release" } } } })).toContain("environment.github.production.branch: unbekanntes Feld");
    expect(errorOf({ environment: { ...own, github: { development: { environment: "a b" } } } })).toContain("environment.github.development.environment");
    expect(errorOf({ environment: { ...own, github: { workflow: "deploy.yml", production: { environment: "prod" } } } })).toContain("environment.github.workflow: der Pfad");
    expect(errorOf({ environment: { ...own, github: { workflow: "../.github/workflows/x.yml", production: { environment: "prod" } } } })).toContain("environment.github.workflow");
    expect(errorOf({ environment: { mode: "platform", github: { workflow: ".github/workflows/deploy.yml", production: { environment: "prod" } } } })).toContain("nur mit deploy project");
    expect(errorOf({ environment: { mode: "own", secrets: store, github: { production: { environment: "prod" } } } })).toContain("environment.github: nur mit secrets.store vault");
    expect(errorOf({ environment: { ...own, github: { preview: { environment: "pr" } } } })).toContain("environment.github.preview: unbekanntes Feld");
  });

  it("names every reason a profile is not valid", () => {
    expect(errorOf({ environment: { mode: "shared" } })).toContain("environment.mode: platform | own");
    expect(errorOf({ environment: { mode: "platform", secrets: store } })).toContain("mit mode platform nur vault");
    expect(errorOf({ environment: { mode: "own" } })).toContain("environment.secrets: mit mode own erforderlich");
    expect(errorOf({ environment: { mode: "own", secrets: { ...store, domain: "http://eu.infisical.com" } } })).toContain("environment.secrets.domain");
    expect(errorOf({ environment: { mode: "own", secrets: { ...store, token: "x" } } })).toContain("environment.secrets.token: unbekanntes Feld");
    expect(errorOf({ environment: { mode: "own", secrets: store, accounts: { viralsync: { provider: "cloudflare", id: "token-not-an-id" } } } })).toContain("Konto-ID von Cloudflare");
    expect(errorOf({ environment: { mode: "own", secrets: store, accounts: { Viral: account } } })).toContain("ein Name wie viralsync");
    expect(errorOf({ environment: { mode: "own", secrets: { store: "vault" }, accounts: { viralsync: { ...account, credentials: "secrets" } } } })).toContain("verlangt einen eigenen Tresor");
    expect(errorOf({ environment: { mode: "platform", apiKey: "x" } })).toContain("environment.apiKey: unbekanntes Feld");
  });

  it("refuses an app that names an account the profile does not list", () => {
    const list = [{ id: "api", kind: "api", target: "cloudflare-workers", production: { account: "other" } }];
    expect(errorOf({ environment: { mode: "own", secrets: store, accounts: { viralsync: account } } }, list)).toContain("other steht nicht in environment.accounts");
    // Without a list of accounts the name stays a free reference, as before.
    expect(errorOf({}, list)).toBeNull();
  });

  it("reads a stored profile back, and falls to the platform's way on anything else", () => {
    const result = parse({ environment: { mode: "own", secrets: store } });
    if ("error" in result || !result.environment) throw new Error("expected a profile");
    expect(storedProfile(JSON.stringify(result.environment))).toEqual(result.environment);
    expect(storedProfile(null)).toEqual(PLATFORM_PROFILE);
    expect(storedProfile("{not json")).toEqual(PLATFORM_PROFILE);
    expect(storedProfile(JSON.stringify({ mode: "own" }))).toEqual(PLATFORM_PROFILE);
  });

  it("serves the same rules as JSON Schema", () => {
    const schema = PLATFORM_SCHEMA.properties.environment;
    expect(schema.properties.mode.enum).toEqual([...ENVIRONMENT_MODES]);
    expect(schema.properties.deploy.enum).toEqual([...DEPLOYERS]);
    expect(schema.properties.accounts.additionalProperties.properties.provider.enum).toEqual([...ACCOUNT_PROVIDERS]);
    expect(schema.properties.accounts.additionalProperties.properties.credentials.enum).toEqual([...CREDENTIAL_SOURCES]);
    expect(schema.properties.secrets.oneOf.map((entry) => entry.properties.store.const)).toEqual(["vault", "infisical"]);
    expect(PLATFORM_SCHEMA.properties.apps.items.properties.target.enum).toEqual([...APP_TARGETS]);
    expect(APP_TARGETS).toContain("cloudflare-pages");
    const patterns = JSON.stringify(PLATFORM_SCHEMA).match(/"pattern":"((?:[^"\\]|\\.)*)"/g) ?? [];
    for (const entry of patterns) expect(() => new RegExp(JSON.parse(`{${entry}}`).pattern, "u")).not.toThrow();
  });
});
