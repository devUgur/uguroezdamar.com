import { describe, expect, it } from "vitest";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { applies, skillMarkdown } from "../apps/api/src/core/skill.ts";
import { PROFILE_IDS } from "../apps/api/src/profiles/catalog.ts";
import { SKILLS, skillsFor } from "../apps/api/src/skills/catalog.ts";

/** ADR 0058, B6: each step gets exactly the skills of its role, step and profile. */
describe("skills", () => {
  it("names only roles and profiles that exist, with Agent Skills limits", () => {
    for (const skill of SKILLS) {
      for (const role of skill.roles ?? []) expect(AGENTS[role], `${skill.id}: ${role}`).toBeDefined();
      for (const profile of skill.profiles ?? []) expect(PROFILE_IDS as readonly string[]).toContain(profile);
      expect(skill.id.length).toBeLessThanOrEqual(64);
      expect(skill.description.length).toBeLessThanOrEqual(1_024);
    }
    expect(new Set(SKILLS.map((skill) => skill.id)).size).toBe(SKILLS.length);
  });

  it("gives the planner the tech lead's and scrum master's rules, and the game rules only in a game", () => {
    const library = skillsFor({ role: "product-owner", step: "plan", profile: "library" });
    expect(library).toContain("architecture-sketch");
    expect(library).toContain("backlog-slicing");
    expect(library).toContain("release-tickets");
    expect(library).not.toContain("game-planning");
    expect(skillsFor({ role: "product-owner", step: "plan", profile: "game" })).toContain("Kernschleife");
    // a skill bound to profiles stays out while the project has none
    expect(skillsFor({ role: "product-owner", step: "plan", profile: null })).not.toContain("release-tickets");
  });

  it("gives the planner its own skills with examples, and the playbook of the project's profile (PL5)", () => {
    const plan = skillsFor({ role: "product-owner", step: "plan", profile: "website" });
    for (const id of ["ticket-writing", "milestone-planning", "question-design", "playbook-website"]) expect(plan).toContain(`### ${id}`);
    expect(plan).not.toContain("playbook-web-app");
    expect(plan).toContain("Beispiel:");
    const goal = skillsFor({ role: "product-owner", step: "goal", profile: null });
    expect(goal).toContain("### project-charter");
    expect(goal).not.toContain("ticket-writing");
    const implement = skillsFor({ role: "developer", step: "implement" });
    expect(implement).toContain("### verification-bootstrap");
    expect(implement).toContain("### question-design");
    expect(implement).not.toContain("project-charter");
  });

  it("keeps each role to its own step", () => {
    expect(skillsFor({ role: "developer", step: "implement" })).toContain("git-workflow");
    expect(skillsFor({ role: "developer", step: "implement" })).not.toContain("review-checklist");
    expect(skillsFor({ role: "reviewer", step: "qa" })).toContain("review-checklist");
    expect(skillsFor({ role: "chef", step: "intake" })).toBe("");
    expect(applies(SKILLS[0]!, { role: "developer", step: "plan" })).toBe(false);
  });

  it("exports a skill as SKILL.md with name and description", () => {
    const markdown = skillMarkdown(SKILLS.find((skill) => skill.id === "git-workflow")!);
    expect(markdown).toMatch(/^---\nname: git-workflow\ndescription: .+\n---\n/);
  });
});
