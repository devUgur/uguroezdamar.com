import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: a plain .mjs of the action, without types.
import { plan, touches } from "../.github/actions/platform-plan/plan.mjs";

/** ADR 0063, E4: the reusable deploy workflow decides stage and apps from the event and the manifest. */
const root = resolve(__dirname, "..");
const manifest = JSON.stringify({
  apps: [
    { id: "web", path: "apps/web", kind: "web", target: "cloudflare-workers", preview: true, production: { domain: "viralsync.io" } },
    { id: "api", path: "apps/api", kind: "api", target: "cloudflare-workers", health: "/health", dev: { url: "https://vrl-api-dev.example.workers.dev/" } },
    { id: "site", path: "apps/site", kind: "web", target: "vercel", vercel: "vrl-site" },
  ],
});
const pull = (action: string, number = 12, fork = false) => ({
  action,
  pull_request: { number, head: { repo: { full_name: fork ? "someone/vrl" : "devUgur/vrl" } }, base: { repo: { full_name: "devUgur/vrl" } } },
});
const ids = (result: { apps: { id: string }[] }) => result.apps.map((app) => app.id);

describe("the plan of a deploy run", () => {
  it("deploys pushes to main to production and to dev to dev, with the manifest's address", () => {
    const production = plan({ eventName: "push", event: {}, refName: "main", manifest, changed: null });
    expect(production.stage).toBe("production");
    expect(production.apps).toEqual([
      { id: "web", path: "apps/web", health: null, url: "https://viralsync.io" },
      { id: "api", path: "apps/api", health: "/health", url: null },
    ]);
    const dev = plan({ eventName: "push", event: {}, refName: "dev", manifest, changed: null });
    expect(dev.stage).toBe("dev");
    expect(dev.apps.find((app: { id: string }) => app.id === "api")?.url).toBe("https://vrl-api-dev.example.workers.dev");
    expect(plan({ eventName: "push", event: {}, refName: "feature/x", manifest, changed: null }).stage).toBe("none");
  });

  it("only deploys the apps a change concerns; shared files concern all", () => {
    expect(ids(plan({ eventName: "push", event: {}, refName: "dev", manifest, changed: ["apps/api/src/index.ts"] }))).toEqual(["api"]);
    expect(ids(plan({ eventName: "push", event: {}, refName: "dev", manifest, changed: ["pnpm-lock.yaml"] }))).toEqual(["web", "api"]);
    expect(ids(plan({ eventName: "push", event: {}, refName: "dev", manifest, changed: ["packages/ui/button.tsx"] }))).toEqual(["web", "api"]);
    const none = plan({ eventName: "push", event: {}, refName: "dev", manifest, changed: ["apps/site/page.tsx"] });
    expect(none.stage).toBe("none");
    expect(none.reason).toContain("keine App betroffen");
    expect(touches({ path: "apps/api" }, ["apps/api-gateway/x.ts"], ["apps/api", "apps/api-gateway"])).toBe(false);
  });

  it("gives pull requests a preview of the apps that want one, and tears it down when closed", () => {
    const preview = plan({ eventName: "pull_request", event: pull("synchronize"), refName: "12/merge", manifest, changed: ["apps/web/page.tsx"] });
    expect(preview).toMatchObject({ stage: "preview", pr: 12, apps: [{ id: "web", url: null }] });
    const teardown = plan({ eventName: "pull_request", event: pull("closed"), refName: "12/merge", manifest, changed: [] });
    expect(teardown).toMatchObject({ stage: "teardown", pr: 12, apps: [{ id: "web" }] });
    expect(plan({ eventName: "pull_request", event: pull("labeled"), refName: "12/merge", manifest, changed: null }).stage).toBe("none");
  });

  it("does nothing for pull requests from forks, without a manifest or for Vercel apps alone", () => {
    expect(plan({ eventName: "pull_request", event: pull("opened", 3, true), refName: "3/merge", manifest, changed: null })).toMatchObject({ stage: "none", reason: "Pull Request aus einem Fork" });
    expect(plan({ eventName: "push", event: {}, refName: "main", manifest: null, changed: null })).toMatchObject({ stage: "none", reason: ".github/platform.json fehlt" });
    const vercelOnly = JSON.stringify({ apps: [{ id: "site", kind: "web", target: "vercel" }] });
    expect(plan({ eventName: "push", event: {}, refName: "main", manifest: vercelOnly, changed: null }).stage).toBe("none");
  });

  it("stops on a manifest it cannot trust", () => {
    expect(() => plan({ eventName: "push", event: {}, refName: "main", manifest: "{", changed: null })).toThrow("kein gültiges JSON");
    const escape = JSON.stringify({ apps: [{ id: "web", path: "../other", kind: "web", target: "cloudflare-workers" }] });
    expect(() => plan({ eventName: "push", event: {}, refName: "main", manifest: escape, changed: null })).toThrow("path");
  });
});

describe("the workflow's supply chain", () => {
  const files = [".github/workflows/project-deploy.yml", ".github/actions/platform-setup/action.yml", ".github/actions/platform-smoke/action.yml", ".github/actions/platform-cloudflare/action.yml", ".github/actions/platform-vault/action.yml"];
  const uses = files.flatMap((file) => [...readFileSync(resolve(root, file), "utf8").matchAll(/uses:\s*(\S+)/g)].map((match) => match[1] ?? ""));

  it("pins third-party actions by commit and its own by the release tag", () => {
    expect(uses.length).toBeGreaterThan(5);
    for (const ref of uses) {
      if (ref.startsWith("devUgur/uguroezdamar.com/")) expect(ref).toMatch(/@env-v\d+$/);
      else expect(ref).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it("refers only to actions that exist in this repository", () => {
    for (const ref of uses.filter((value) => value.startsWith("devUgur/uguroezdamar.com/"))) {
      const path = ref.slice("devUgur/uguroezdamar.com/".length).replace(/@.*$/, "");
      expect(existsSync(resolve(root, path.endsWith(".yml") ? path : `${path}/action.yml`)), path).toBe(true);
    }
  });
});
