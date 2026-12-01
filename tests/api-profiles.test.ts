import { describe, expect, it } from "vitest";
import { PROJECT_STAGES } from "../apps/api/src/core/profile.ts";
import { PROFILE_IDS, PROFILES, profileBrief } from "../apps/api/src/profiles/catalog.ts";
import { checkProfileChange } from "../apps/api/src/profiles/change.ts";

describe("project profiles (ADR 0058, B1)", () => {
  it("gives every profile an epic for every stage, questions and a Definition of Done", () => {
    for (const id of PROFILE_IDS) {
      const profile = PROFILES[id];
      for (const stage of PROJECT_STAGES) expect(profile.firstEpic[stage].length).toBeGreaterThan(5);
      expect(profile.questions.length).toBeGreaterThan(1);
      expect(profile.done.length).toBeGreaterThan(0);
    }
  });

  it("tells the planner the stage rule, the versioning and the questions of a game", () => {
    const brief = profileBrief({ profile: "game", stage: "mvp", versioning: null }, "plan");
    expect(brief).toContain("Spiel");
    expect(brief).toContain("Vertical Slice");
    expect(brief).toContain("SemVer");
    expect(brief).toContain("Kernschleife");
    expect(brief).toContain("Definition of Ready");
  });

  it("asks the planner to derive and set a missing profile", () => {
    const brief = profileBrief({ profile: null, stage: null, versioning: null }, "plan");
    expect(brief).toContain("project_profile");
    expect(brief).toContain("web-app");
  });

  it("gives developer and QA only the Definition of Done, short", () => {
    const brief = profileBrief({ profile: "library", stage: "v1", versioning: "semver" }, "qa");
    expect(brief).toContain("Definition of Done");
    expect(brief).toContain("Major-Version");
    expect(brief).not.toContain("Definition of Ready");
    expect(brief.length).toBeLessThan(400);
    expect(profileBrief({ profile: null, stage: null, versioning: null }, "implement")).toContain("code_verify");
  });

  it("checks a change: known values, null clears, unknown is refused", () => {
    expect(checkProfileChange({ profile: "game", stage: "mvp" })).toEqual({ profile: "game", stage: "mvp" });
    expect(checkProfileChange({ versioning: null })).toEqual({ versioning: null });
    expect(checkProfileChange({ profile: "spreadsheet" })).toHaveProperty("error");
    expect(checkProfileChange({ stage: "beta" })).toHaveProperty("error");
  });
});
