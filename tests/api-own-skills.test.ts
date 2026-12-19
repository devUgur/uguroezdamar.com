import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applies } from "../apps/api/src/core/skill.ts";
import { SKILLS, skillsFor } from "../apps/api/src/skills/catalog.ts";
import { readSkill, stepSkills } from "../apps/api/src/skills/runtime.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * The platform's own skills from the findings (efficiency plan E15). Each has cases: a situation, who is in it, and
 * whether the skill is to be read then. They are written by hand, not taken from runs; whether a model reads the
 * skill in them is measured by the skill check (E16). Here only what needs no model: the files are complete, and a
 * case that expects the skill names a role and step the skill reaches at all.
 */
const ROOT = join(import.meta.dirname, "..", "apps", "api", "definitions", "skills");
const OWN = ["claim-verification", "rework-from-findings", "root-cause-investigation", "security-review", "schema-migration", "dependency-change", "ci-and-preview", "order-triage", "ui-implementation"];
interface Case {
  situation: string;
  role: string;
  step: string | null;
  read: boolean;
}
const casesOf = (id: string) => JSON.parse(readFileSync(join(ROOT, id, "cases.json"), "utf8")) as Case[];
const skill = (id: string) => SKILLS.find((entry) => entry.id === id)!;

describe("the platform's own skills", () => {
  it.each(OWN)("%s has a trigger, rules with an example, and at least five cases of both kinds", (id) => {
    const definition = skill(id);
    expect(definition, id).toBeDefined();
    expect(definition.roles?.length).toBeGreaterThan(0);
    expect(definition.rules.length).toBeGreaterThanOrEqual(5);
    expect(definition.rules.length).toBeLessThanOrEqual(8);
    expect(definition.rules.some((rule) => rule.includes("Beispiel:"))).toBe(true);
    // Read on demand, the description is the only trigger: it says when.
    if (definition.load === "demand") expect(definition.description).toContain("Lesen");

    const cases = casesOf(id);
    expect(cases.length).toBeGreaterThanOrEqual(5);
    expect(new Set(cases.map((entry) => entry.situation)).size).toBe(cases.length);
    expect(cases.filter((entry) => entry.read).length).toBeGreaterThanOrEqual(4);
    expect(cases.some((entry) => !entry.read)).toBe(true);
    for (const entry of cases) {
      expect(entry.situation.trim().length, entry.situation).toBeGreaterThan(10);
      const reached = applies(definition, { role: entry.role, step: entry.step });
      if (entry.read) expect(reached, `${id}: ${entry.situation}`).toBe(true);
      // A skill that stands whole in the prompt is chosen by role and step alone: its other cases lie outside them.
      else if (definition.load !== "demand" && definition.steps?.length) expect(reached, `${id}: ${entry.situation}`).toBe(false);
    }
  });

  it("has cases only for skills that exist", () => {
    const withCases = readdirSync(ROOT, { withFileTypes: true }).filter((entry) => entry.isDirectory() && readdirSync(join(ROOT, entry.name)).includes("cases.json")).map((entry) => entry.name);
    expect(withCases.sort()).toEqual([...OWN].sort());
  });

  it("puts a skill for some of the work into a step as a line, and the rest whole", async () => {
    const { env } = apiHarness();
    const developer = await stepSkills(env, "owner", { role: "developer", step: "implement", profile: null, projectId: "uguroezdamar" });
    expect(developer).toContain("### git-workflow");
    for (const id of ["rework-from-findings", "root-cause-investigation", "schema-migration", "dependency-change", "ui-implementation"]) {
      expect(developer).toContain(`- ${id}: `);
      expect(developer).not.toContain(`### ${id}`);
    }
    expect(developer).toContain("skill_read");
    // Five skills on demand cost the step five lines, not their text.
    expect(developer.length - skillsFor({ role: "developer", step: "implement" }).length).toBeLessThan(1_500);

    const qa = await stepSkills(env, "owner", { role: "reviewer", step: "qa", profile: null, projectId: "uguroezdamar" });
    expect(qa).toContain("### claim-verification");
    expect(qa).toContain("- security-review: ");
    // A ticket without claims gets no rules about claims.
    expect(await stepSkills(env, "owner", { role: "reviewer", step: "qa", profile: null, projectId: "uguroezdamar", without: ["claim-verification"] })).not.toContain("claim-verification");
    expect(await stepSkills(env, "owner", { role: "devops", step: "implement", profile: null, projectId: "uguroezdamar" })).toContain("### ci-and-preview");

    expect(await readSkill(env, "owner", { agentId: "developer", projectId: "uguroezdamar" }, "schema-migration")).toMatchObject({ text: expect.stringContaining("neue Migration") });
    expect(await readSkill(env, "owner", { agentId: "developer", projectId: "uguroezdamar" }, "security-review")).toMatchObject({ error: expect.any(String) });
  });
});
