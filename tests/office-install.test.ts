import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../apps/office/app/manifest.ts";

const at = (path: string) => resolve(import.meta.dirname, "..", path);

/** The office on a phone's home screen (PL6, ADR 0073): installable, with the one logo of the site. */
describe("the office as an installed app", () => {
  it("uses the canonical logo, unchanged", () => {
    expect(readFileSync(at("apps/office/app/icon.svg"), "utf8").replace(/\r\n/g, "\n")).toBe(readFileSync(at("apps/site/app/icon.svg"), "utf8").replace(/\r\n/g, "\n"));
  });

  it("names icons that exist, in the sizes a home screen asks for", () => {
    const { icons = [], display, start_url: start } = manifest();
    expect(display).toBe("standalone");
    expect(start).toBe("/");
    expect(icons.map((icon) => icon.sizes)).toEqual(["any", "192x192", "512x512"]);
    for (const icon of icons) expect(existsSync(at(icon.src === "/icon.svg" ? "apps/office/app/icon.svg" : `apps/office/public${icon.src}`)), icon.src).toBe(true);
    // iOS takes its icon from the app directory.
    expect(existsSync(at("apps/office/app/apple-icon.png"))).toBe(true);
  });
});
