import { describe, expect, it } from "vitest";
import { PROJECT_STAGES } from "../apps/api/src/core/profile.ts";
import { PROFILE_IDS, PROFILES, profileBrief } from "../apps/api/src/profiles/catalog.ts";
import { checkProfileChange } from "../apps/api/src/profiles/change.ts";
import { PROFILE_LABELS, STAGE_LABELS as OFFICE_STAGES } from "../apps/office/src/features/projects/types.ts";
import { DESIGN_PROFILES } from "../apps/office/src/features/agents/ui/initiatives/phase.ts";
import { STAGE_LABELS } from "../apps/api/src/core/profile.ts";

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

  it("gives intake the questions of the profile as the fields of the brief, and asks only for what is missing (B2)", () => {
    const brief = profileBrief({ profile: "game", stage: "mvp", versioning: null }, "intake");
    expect(brief).toContain("Pflichtfelder des Briefs");
    expect(brief).toContain("Kernschleife");
    expect(brief).toContain("nur nach Feldern, die keine Quelle beantwortet");
    expect(brief).not.toContain("Definition of Done");
    expect(brief.length).toBeLessThan(600);
    expect(profileBrief({ profile: null, stage: null, versioning: null }, "intake")).toContain("Typ (web-app");
  });

  it("offers the Office the same profiles and stages as the API", () => {
    expect(PROFILE_LABELS).toEqual(Object.fromEntries(PROFILE_IDS.map((id) => [id, PROFILES[id].label])));
    expect(OFFICE_STAGES).toEqual(STAGE_LABELS);
    // Whether a new initiative is designed first (O4): the Office's default is the API's.
    expect(DESIGN_PROFILES).toEqual(PROFILE_IDS.filter((id) => PROFILES[id].design));
  });

  it("checks a change: known values, null clears, unknown is refused", () => {
    expect(checkProfileChange({ profile: "game", stage: "mvp" })).toEqual({ profile: "game", stage: "mvp" });
    expect(checkProfileChange({ versioning: null })).toEqual({ versioning: null });
    expect(checkProfileChange({ profile: "spreadsheet" })).toHaveProperty("error");
    expect(checkProfileChange({ stage: "beta" })).toHaveProperty("error");
  });
});
