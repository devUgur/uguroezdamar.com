import { defineSkill, type SkillDefinition, type SkillScope, skillSection } from "../core/skill.ts";
import { SKILL_FILES } from "../definitions.generated.ts";

/**
 * The platform's skills (ADR 0058, B6). A skill is a file in the Agent Skills format,
 * `apps/api/definitions/skills/<id>/SKILL.md`: a name, a description that says when it applies, the roles, steps and
 * profiles it is bound to under `metadata`, and its rules as a list (audit of 02.12.2026, step 3). A new rule for a
 * kind of work is a new file; no prompt changes. Rules every role always needs stay with the roles.
 */
export const SKILLS: readonly SkillDefinition[] = SKILL_FILES.map((file) =>
  defineSkill({
    id: file.id,
    description: file.description,
    ...(file.roles.length ? { roles: file.roles } : {}),
    ...(file.steps.length ? { steps: file.steps } : {}),
    ...(file.profiles.length ? { profiles: file.profiles } : {}),
    ...(file.load ? { load: file.load } : {}),
    rules: file.rules,
  }),
);

/** The skills section of a step's prompt (ADR 0058, B6). */
export function skillsFor(scope: SkillScope): string {
  return skillSection(SKILLS, scope);
}
