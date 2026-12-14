import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildDefinitions, GENERATED, parseDefinition } from "../apps/api/scripts/definitions.ts";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { fillRole, roleFromFile } from "../apps/api/src/core/agent.ts";
import { skillMarkdown } from "../apps/api/src/core/skill.ts";
import { ROLE_FILES, SKILL_FILES } from "../apps/api/src/definitions.generated.ts";
import { SKILLS, skillsFor } from "../apps/api/src/skills/catalog.ts";
import { TOOL_NAMES } from "../apps/api/src/tools/names.ts";

/**
 * Audit of 02.12.2026, step 3: roles and skills are files in the repository (apps/api/definitions), in the format of
 * Agent Skills. The runtime reads a module generated from them; these tests keep the two from drifting apart and keep
 * a typo in a file from reaching a prompt.
 */
describe("roles and skills as files", () => {
  it("are what the runtime reads: the generated module is as new as the files", () => {
    expect(readFileSync(GENERATED, "utf8").replace(/\r\n/g, "\n"), "run `pnpm --filter @ugur/api definitions`").toBe(buildDefinitions());
  });

  it("give every role a name, a model, tools that exist and a prompt without a leftover placeholder", () => {
    expect(ROLE_FILES.map((file) => file.id)).toEqual(["chef", "designer", "developer", "devops", "product-owner", "reviewer", "scrum-master", "tech-lead"]);
    for (const agent of Object.values(AGENTS)) {
      expect(agent.name && agent.summary && agent.modelAlias).toBeTruthy();
      for (const tool of agent.tools) expect(TOOL_NAMES, `${agent.id}: ${tool}`).toContain(tool);
      for (const repo of ["devUgur/x", ""]) {
        const prompt = agent.systemPrompt({ repo, projectName: "X", memories: ["Tests mit pnpm check"] });
        expect(prompt, agent.id).not.toMatch(/\{\{|\}\}/);
        expect(prompt.length).toBeGreaterThan(200);
      }
    }
  });

  it("fill a role's text for a project and for the company level", () => {
    const body = "Du arbeitest {{where}}.{{#repo}} Repository {{repo}}, Projekt {{project}}.{{/repo}}{{^repo}} Ohne Repository.{{/repo}}";
    expect(fillRole(body, { repo: "devUgur/x", projectName: "X" })).toBe('Du arbeitest im Projekt "X" (Repository devUgur/x). Repository devUgur/x, Projekt X.');
    expect(fillRole(body, { repo: "", projectName: "Firma" })).toBe("Du arbeitest auf Firmenebene (kein Repository; lesen mit repo=owner/name). Ohne Repository.");
    const role = roleFromFile({ id: "x", name: "X", summary: "s", modelAlias: "coder", tools: ["tasks_list", "tasks_list"], rules: "delivery", notes: "Notizen:", projectNotes: true, body: "Text." }, { delivery: ["Regel eins"] });
    expect(role.tools).toEqual(["tasks_list"]);
    expect(role.systemPrompt({ repo: "", projectName: "", memories: [] })).toBe("Text.\n\nRegeln:\n- Regel eins");
    expect(role.systemPrompt({ repo: "", projectName: "", memories: ["a"] })).toBe("Text.\n\nRegeln:\n- Regel eins\n\nNotizen:\n- a");
    // The reviewer judges without the project's notes, whatever the conversation carries.
    expect(AGENTS.reviewer!.systemPrompt({ repo: "o/r", projectName: "P", memories: ["geheim"] })).not.toContain("geheim");
    expect(() => roleFromFile({ id: "x", name: "X", summary: "s", modelAlias: "m", tools: [], rules: "fehlt", notes: null, projectNotes: true, body: "T" }, {})).toThrow("Regeln");
  });

  it("refuse a file the parser does not fully understand", () => {
    expect(parseDefinition("---\nname: a\ndescription: Eins: zwei\nmetadata:\n  roles: x, y\n---\n- Regel\n", "f")).toEqual({ fields: { name: "a", description: "Eins: zwei" }, metadata: { roles: "x, y" }, body: "- Regel" });
    // Windows line endings are the same file.
    expect(parseDefinition("---\r\nname: a\r\n---\r\nText\r\n", "f").body).toBe("Text");
    expect(() => parseDefinition("name: a\n", "f")).toThrow("Kopf fehlt");
    expect(() => parseDefinition("---\nName mit Leerzeichen\n---\n", "f")).toThrow("nicht lesbar");
    expect(() => parseDefinition("---\n  roles: x\n---\n", "f")).toThrow("außerhalb von metadata");
  });

  it("keep the skills bound to the roles, steps and profiles their files name", () => {
    expect(SKILL_FILES.map((file) => file.id)).toEqual(["architecture-sketch", "backlog-slicing", "ci-and-preview", "claim-verification", "dependency-change", "game-planning", "git-workflow", "interface-states", "milestone-planning", "order-triage", "playbook-library", "playbook-service", "playbook-web-app", "playbook-website", "project-charter", "question-design", "release-tickets", "review-checklist", "rework-from-findings", "root-cause-investigation", "schema-migration", "security-review", "site-animal-welfare", "site-barbershop", "site-beauty-studio", "site-cleaning-service", "site-local-business", "site-vehicle-appraiser", "ticket-writing", "ui-implementation", "verification-bootstrap", "wireframes"]);
    expect(skillsFor({ role: "designer", step: "design" })).toContain("### wireframes");
    expect(skillsFor({ role: "developer", step: "implement" })).toContain("### git-workflow");
    expect(skillsFor({ role: "product-owner", step: "plan", profile: "game" })).toContain("### game-planning");
    expect(skillsFor({ role: "product-owner", step: "plan", profile: "library" })).not.toContain("### game-planning");
    expect(skillsFor({ role: "devops", step: "implement" })).not.toContain("### git-workflow");
    expect(skillsFor({ role: "devops", step: "implement" })).toContain("### verification-bootstrap");
    // A skill leaves the platform as the same kind of file it came from.
    expect(skillMarkdown(SKILLS[0]!)).toMatch(/^---\nname: architecture-sketch\ndescription: .+\n---\n\n- /);
  });
});
