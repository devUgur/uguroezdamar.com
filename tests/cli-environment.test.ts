import { githubLine } from "../tooling/cli/src/lib/environment-check.ts";
import { describe, expect, it } from "vitest";

import { parseManifest } from "../apps/api/src/environments/manifest.ts";
import { repoOfRemote } from "../tooling/cli/src/commands/environment.ts";
import { checkProjects, type Probe, type RepoFacts, reportFailed, type StoreAnswer } from "../tooling/cli/src/lib/environment-check.ts";

const PLATFORM = "4".repeat(32);
const PRODUCT = "9".repeat(32);
const store = { store: "infisical", project: "50635bbf-0000-4000-8000-000000000000", domain: "https://eu.infisical.com" };

const repo = (name: string, manifest: Record<string, unknown> | null): RepoFacts => ({ dir: `/work/${name}`, repo: `devUgur/${name}`, manifest: manifest ? parseManifest(JSON.stringify(manifest)) : null });
const answer = (keys: string[], account = PRODUCT): StoreAnswer => ({ keys, cloudflareAccountIs: (id) => id === account });
const probe = (over: Partial<Probe> = {}): Probe => ({ platformAccount: PLATFORM, store: () => null, wranglerAccounts: () => `Account ID ${PLATFORM}`, ...over });
const texts = (repos: RepoFacts[], with_: Probe, stage: "dev" | "production" = "dev") => checkProjects(repos, with_, stage).flatMap((report) => report.lines.map((line) => `${line.ok === null ? "-" : line.ok ? "ok" : "FAIL"} ${line.text}`));

const worker = [{ id: "site", kind: "static", target: "cloudflare-workers" }];
const product = {
  project: "VRL",
  environment: { mode: "own", secrets: store, accounts: { viralsync: { provider: "cloudflare", id: PRODUCT, credentials: "secrets" } } },
  apps: [{ id: "api", kind: "api", target: "cloudflare-workers", production: { account: "viralsync" } }],
};

describe("pnpm ugur env check (ADR 0074)", () => {
  it("reads the repository from https and ssh remotes", () => {
    expect(repoOfRemote("https://github.com/devUgur/spotlees.de.git\n")).toBe("devUgur/spotlees.de");
    expect(repoOfRemote("git@github.com:devUgur/viralsync.io.git")).toBe("devUgur/viralsync.io");
    expect(repoOfRemote("https://example.com/x/y.git")).toBeNull();
  });

  it("treats a repository without project and profile as a platform project of its own", () => {
    const reports = checkProjects([repo("spotlees.de", { apps: worker })], probe());
    expect(reports).toHaveLength(1);
    expect(reports[0]?.profile.mode).toBe("platform");
    expect(reportFailed(reports)).toBe(false);
    expect(texts([repo("spotlees.de", { apps: worker })], probe())).toContain(`ok devUgur/spotlees.de: Wrangler zeigt auf das Konto der Plattform (44444444…)`);
  });

  it("fails a platform project whose checkout points at another Cloudflare account", () => {
    const reports = checkProjects([repo("spotlees.de", { apps: worker })], probe({ wranglerAccounts: () => `Account ID ${PRODUCT}` }));
    expect(reportFailed(reports)).toBe(true);
    expect(reportFailed(checkProjects([repo("spotlees.de", { apps: worker })], probe({ wranglerAccounts: () => null })))).toBe(true);
  });

  it("checks several repositories that name one project as one project", () => {
    const repos = [repo("viralsync.io", product), repo("viralsync-mobile", { project: "VRL", apps: [{ id: "app", kind: "mobile", target: "expo" }] })];
    const reports = checkProjects(repos, probe({ store: () => answer(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "DATABASE_URL"]) }));
    expect(reports.map((report) => report.project)).toEqual(["VRL"]);
    expect(reports[0]?.profile.mode).toBe("own");
    expect(reportFailed(reports)).toBe(false);
    const lines = texts(repos, probe({ store: () => answer(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "DATABASE_URL"]) }));
    expect(lines).toContain("- Umgebungsprofil aus devUgur/viralsync.io: own, Auslieferung durch das Projekt selbst");
    expect(lines).toContain("ok Variablen: Infisical https://eu.infisical.com, Umgebung dev: 3 mit Wert");
    expect(lines).toContain("ok Konto viralsync (cloudflare, 99999999…): Zugang im Tresor, Konto stimmt");
  });

  it("reads the store's environment of the wanted stage", () => {
    const seen: string[] = [];
    checkProjects([repo("viralsync.io", product)], probe({ store: (_store, environment) => (seen.push(environment), answer([])) }), "production");
    expect(seen).toEqual(["prod"]);
  });

  it("says what to do when the machine has no access to the project's store", () => {
    const reports = checkProjects([repo("viralsync.io", product)], probe());
    expect(reportFailed(reports)).toBe(true);
    const line = reports[0]?.lines.find((entry) => entry.text.startsWith("Variablen"));
    expect(line).toMatchObject({ ok: false, hint: "infisical login --domain https://eu.infisical.com" });
  });

  it("fails when the store names another account or lacks the credentials", () => {
    const other = texts([repo("viralsync.io", product)], probe({ store: () => answer(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"], PLATFORM) }));
    expect(other).toContain("FAIL Konto viralsync (cloudflare, 99999999…): CLOUDFLARE_ACCOUNT_ID im Tresor nennt ein anderes Konto");
    const missing = texts([repo("viralsync.io", product)], probe({ store: () => answer(["CLOUDFLARE_ACCOUNT_ID"]) }));
    expect(missing).toContain("FAIL Konto viralsync (cloudflare, 99999999…): im Tresor fehlt CLOUDFLARE_API_TOKEN");
  });

  it("fails a profile declared in more than one repository, a missing and a broken manifest", () => {
    const twice = checkProjects([repo("a", product), repo("b", product)], probe({ store: () => answer(["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"]) }));
    expect(twice[0]?.lines.some((line) => line.ok === false && line.text.includes("steht in 2 Repositories"))).toBe(true);
    expect(reportFailed(checkProjects([repo("none", null)], probe()))).toBe(true);
    expect(reportFailed(checkProjects([repo("broken", { apps: [] })], probe()))).toBe(true);
  });

  it("never prints a value of the store", () => {
    const secret = "cf-token-value-123";
    const lines = texts([repo("viralsync.io", product)], probe({ store: () => ({ keys: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"], cloudflareAccountIs: (id) => id === PRODUCT && secret.length > 0 }) }));
    expect(lines.join("\n")).not.toContain(secret);
  });

  it("says which GitHub environment reads which stage (ADR 0079)", () => {
    expect(githubLine({ workflow: ".github/workflows/deploy.yml", development: { environment: "dev", branch: "dev" }, production: { environment: "prod" } })).toBe(
      "Tresor über GitHub: Umgebung dev auf Branch dev liest development; Umgebung prod auf dem Standard-Branch liest production; lesen darf .github/workflows/deploy.yml",
    );
    expect(githubLine({ production: { environment: "live" } })).toBe("Tresor über GitHub: Umgebung live auf dem Standard-Branch liest production; lesen darf der Workflow der Plattform");
  });
});
