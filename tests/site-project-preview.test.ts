import { describe, expect, it } from "vitest";

import { isPreviewUrl, previewReachable, previewUrl } from "../apps/site/src/content/preview";

const demo = "https://spotlees-demo-dev.uguroezdamar.workers.dev";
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
    expect(previewUrl({ links: { live: demo } })).toBe(demo);
    expect(previewUrl({ links: {} })).toBeNull();
    expect(previewUrl({ links: { live: "https://example.com" } })).toBeNull();
  });

  it("lets a project name another deployment or keep its cover image", () => {
    expect(previewUrl({ preview: { url: demo }, links: { live: "https://example.com" } })).toBe(demo);
    expect(previewUrl({ preview: false, links: { live: demo } })).toBeNull();
  });

  it("shows the frame when the deployment answers and may be framed", async () => {
    expect(await previewReachable(demo, answer(200))).toBe(true);
    expect(await previewReachable(demo, answer(200, { "content-security-policy": "frame-ancestors 'self' https://uguroezdamar.com" }))).toBe(true);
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
});
