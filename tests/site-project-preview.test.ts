import { describe, expect, it } from "vitest";

import { framingAllowed, isPreviewUrl, portfolioOrigin, portfolioStage, previewReachable, previewUrl } from "../apps/site/src/content/preview";
import { contentSecurityPolicy } from "../apps/site/src/security/csp";

const demo = "https://spotlees-demo-dev.uguroezdamar.workers.dev";
const site = "https://uguroezdamar.com";
const answer = (status: number, headers: Record<string, string> = {}) => (async () => new Response(null, { status, headers })) as unknown as typeof fetch;

describe("live project preview", () => {
  it("embeds only https addresses on the owner's hosts", () => {
    expect(isPreviewUrl(demo)).toBe(true);
    expect(isPreviewUrl("https://demo.uguroezdamar.com/path")).toBe(true);
    expect(isPreviewUrl("https://viralsync.io")).toBe(true);
    expect(isPreviewUrl("https://app.viralsync.io")).toBe(true);
    for (const url of [
      "http://spotlees-demo-dev.uguroezdamar.workers.dev",
      "https://example.com",
      "https://other.workers.dev",
      "https://notviralsync.io",
      "https://uguroezdamar.workers.dev",
      "https://uguroezdamar.workers.dev.example.com",
      "https://evil.com/.uguroezdamar.workers.dev",
      "https://user@spotlees-demo-dev.uguroezdamar.workers.dev",
      "https://spotlees-demo-dev.uguroezdamar.workers.dev:8443",
      "javascript:alert(1)",
      "not a url",
    ]) {
      expect(isPreviewUrl(url), url).toBe(false);
    }
  });

  it("takes the preview from the live link without configuration", () => {
    expect(previewUrl({ links: { live: demo } }, "production")).toBe(demo);
    expect(previewUrl({ links: { live: demo } }, "development")).toBe(demo);
    expect(previewUrl({ links: {} }, "production")).toBeNull();
    expect(previewUrl({ links: { live: "https://example.com" } }, "production")).toBeNull();
  });

  it("lets a project name another deployment or keep its cover image", () => {
    expect(previewUrl({ preview: { url: demo }, links: { live: "https://example.com" } }, "production")).toBe(demo);
    expect(previewUrl({ preview: false, links: { live: demo } }, "development")).toBeNull();
  });

  it("shows a project's dev deployment while the portfolio runs in development", () => {
    const viralsync = { preview: { devUrl: "https://dev.viralsync-marketing.pages.dev" }, links: { live: "https://viralsync.io" } };
    expect(previewUrl(viralsync, "development")).toBe("https://dev.viralsync-marketing.pages.dev");
    expect(previewUrl(viralsync, "production")).toBe("https://viralsync.io");
    expect(isPreviewUrl("https://dev.viralsync-marketing.pages.dev")).toBe(true);
    expect(isPreviewUrl("https://other.pages.dev")).toBe(false);
  });

  it("counts a Vercel preview and a local server as development", () => {
    expect(portfolioStage({ NODE_ENV: "production", VERCEL_ENV: "production" })).toBe("production");
    expect(portfolioStage({ NODE_ENV: "production" })).toBe("production");
    expect(portfolioStage({ NODE_ENV: "production", VERCEL_ENV: "preview" })).toBe("development");
    expect(portfolioStage({ NODE_ENV: "development" })).toBe("development");
  });

  it("shows the frame when the deployment answers and may be framed", async () => {
    expect(await previewReachable(demo, answer(200), site)).toBe(true);
    expect(await previewReachable(demo, answer(200, { "content-security-policy": "frame-ancestors 'self' https://uguroezdamar.com" }), site)).toBe(true);
  });

  it("falls back when the deployment is gone, redirects, refuses framing or does not answer", async () => {
    expect(await previewReachable(demo, answer(404))).toBe(false);
    expect(await previewReachable(demo, answer(302, { location: "https://example.com" }))).toBe(false);
    expect(await previewReachable(demo, answer(200, { "x-frame-options": "DENY" }))).toBe(false);
    expect(await previewReachable(demo, answer(200, { "content-security-policy": "default-src 'self'; frame-ancestors 'none'" }))).toBe(false);
    expect(await previewReachable(demo, answer(200, { "content-security-policy": "frame-ancestors 'self'" }))).toBe(false);
    const failing = (async () => { throw new Error("network"); }) as unknown as typeof fetch;
    expect(await previewReachable(demo, failing)).toBe(false);
  });

  it("never asks a host that may not be embedded", async () => {
    let asked = false;
    const spy = (async () => { asked = true; return new Response(null, { status: 200 }); }) as unknown as typeof fetch;
    expect(await previewReachable("https://example.com", spy)).toBe(false);
    expect(asked).toBe(false);
  });

  it("reads frame-ancestors for the origin the portfolio is served at", () => {
    const allowed = (policy: string, origin: string) => framingAllowed(new Headers({ "content-security-policy": policy }), origin);
    const policy = "default-src 'self'; frame-ancestors 'self' https://uguroezdamar.com https://*.uguroezdamar.com https://*.vercel.app http://localhost:3100; base-uri 'self'";
    expect(allowed(policy, site)).toBe(true);
    expect(allowed(policy, "https://www.uguroezdamar.com")).toBe(true);
    expect(allowed(policy, "https://uguroezdamar-abc-team.vercel.app")).toBe(true);
    expect(allowed(policy, "http://localhost:3100")).toBe(true);
    expect(allowed(policy, "http://localhost:3000")).toBe(false);
    expect(allowed(policy, "http://uguroezdamar.com")).toBe(false);
    expect(allowed(policy, "https://uguroezdamar.com.example.com")).toBe(false);
    // A production site that names only the public address: a preview deployment keeps the cover image.
    expect(allowed("frame-ancestors 'self' https://uguroezdamar.com", "https://uguroezdamar-abc-team.vercel.app")).toBe(false);
    expect(allowed("frame-ancestors *", site)).toBe(true);
    expect(allowed("frame-ancestors https:", site)).toBe(true);
    expect(allowed("default-src 'self'", site)).toBe(true);
    expect(framingAllowed(new Headers({ "x-frame-options": "SAMEORIGIN" }), site)).toBe(false);
  });

  it("knows its own origin on a preview, in production and locally", () => {
    expect(portfolioOrigin({ NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_URL: "x-team.vercel.app" })).toBe("https://x-team.vercel.app");
    expect(portfolioOrigin({ NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_URL: "x-abc-team.vercel.app", VERCEL_BRANCH_URL: "x-git-dev-team.vercel.app" }))
      .toBe("https://x-git-dev-team.vercel.app");
    expect(portfolioOrigin({ NODE_ENV: "production", VERCEL_ENV: "production", VERCEL_URL: "x-team.vercel.app" })).toBe(site);
    expect(portfolioOrigin({ NODE_ENV: "development" })).toBe("http://localhost:3100");
  });
});

describe("site content security policy", () => {
  const directive = (policy: string, name: string) =>
    policy.split("; ").find((part) => part.startsWith(`${name} `) || part === name)?.split(" ").slice(1) ?? null;

  it("lets the frames load exactly the hosts a preview may embed", () => {
    const frames = directive(contentSecurityPolicy(), "frame-src") ?? [];
    const allowed = (url: string) => {
      const origin = new URL(url);
      return frames.some((source) => {
        const [, wildcard, host] = source.match(/^https:\/\/(\*\.)?(.+)$/) ?? [];
        return wildcard ? origin.hostname.endsWith(`.${host}`) : origin.hostname === host;
      });
    };
    for (const url of [demo, "https://demo.uguroezdamar.com", "https://viralsync.io", "https://app.viralsync.io"]) {
      expect(isPreviewUrl(url)).toBe(true);
      expect(allowed(url)).toBe(true);
    }
    expect(allowed("https://evil.example")).toBe(false);
  });

  it("allows nothing foreign in production and Vercel's toolbar only on a preview", () => {
    const production = contentSecurityPolicy();
    expect(directive(production, "script-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directive(production, "connect-src")).toEqual(["'self'"]);
    expect(directive(production, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(production, "object-src")).toEqual(["'none'"]);
    expect(production).not.toContain("vercel.live");
    expect(directive(contentSecurityPolicy({ preview: true }), "script-src")).toContain("https://vercel.live");
  });
});
