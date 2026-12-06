import { afterEach, describe, expect, it } from "vitest";
import { selectApps } from "../tooling/cli/src/commands/dev.ts";

/**
 * Office master plan, S1: a local run shows api-dev. The Node host with its own database starts only on request, so
 * `pnpm dev:all` does not collide on port 3103 with anything else that provides an API there.
 */
const before = process.env.UGUR_API;
afterEach(() => {
  if (before === undefined) delete process.env.UGUR_API;
  else process.env.UGUR_API = before;
});

describe("which apps a local run starts", () => {
  it("starts the three surfaces for --all and no local API", () => {
    delete process.env.UGUR_API;
    expect(selectApps([], true)).toEqual(["site", "portal", "office"]);
    expect(selectApps(["portal", "office"])).toEqual(["portal", "office"]);
    expect(selectApps([])).toEqual(["site"]);
  });

  it("adds the Node host only when the local API is asked for or named", () => {
    process.env.UGUR_API = "local";
    expect(selectApps([], true)).toEqual(["site", "portal", "office", "node-host"]);
    expect(selectApps(["portal"])).toEqual(["portal", "node-host"]);
    delete process.env.UGUR_API;
    expect(selectApps(["portal", "node-host"])).toEqual(["portal", "node-host"]);
  });

  it("names a filter that is no app", () => {
    expect(selectApps(["protal"])).toEqual({ unknown: ["protal"] });
  });
});
