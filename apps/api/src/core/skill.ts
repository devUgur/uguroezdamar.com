/**
 * One contract for the platform's skills (ADR 0058, B6), after Anthropic's Agent Skills: a name and a description that
 * say when the skill applies, and a body that is loaded only then. Here "when" is decided by the platform, not by the
 * model: a skill names the roles, workflow steps and project profiles it is for, and a step's prompt gets exactly the
 * skills that match. So the planner carries the architecture and backlog rules of the retired Tech Lead and Scrum
 * Master, and a library's planner never reads the rules of a game.
 */
export interface SkillDefinition {
  /** Lowercase letters, digits and hyphens, at most 64 characters (Agent Skills naming). */
  id: string;
  /** What the skill does and when it applies; at most 1,024 characters. */
  description: string;
  /** Roles (agent IDs) the skill is for; empty or absent means every role. */
  roles?: readonly string[];
  /** Workflow steps (e.g. "plan", "implement", "qa"); empty or absent means every step. */
  steps?: readonly string[];
  /** Project profiles (profiles/catalog.ts); empty or absent means every profile, also none. */
  profiles?: readonly string[];
  /**
   * "demand": the skill fits only some of the work of its step (a migration, a new package), so a step's prompt
   * carries its line and the agent reads the rules with skill_read (efficiency plan E15). Absent: whole in the prompt.
   */
  load?: "demand";
  /** The rules, one per line, imperative and short. */
  rules: readonly string[];
}

export interface SkillScope {
  role: string;
  step?: string | null;
  profile?: string | null;
}

export function defineSkill(skill: SkillDefinition): Readonly<SkillDefinition> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(skill.id) || skill.id.length > 64) throw new Error(`Skill-ID "${skill.id}" ist ungültig.`);
  if (!skill.description.trim() || skill.description.length > 1_024) throw new Error(`Skill "${skill.id}": Beschreibung 1 bis 1.024 Zeichen.`);
  if (!skill.rules.length) throw new Error(`Skill "${skill.id}" hat keine Regeln.`);
  return Object.freeze(skill);
}

const within = (list: readonly string[] | undefined, value: string | null | undefined) => !list?.length || (value ? list.includes(value) : false);

/** Whether a skill applies to a step. A skill bound to profiles does not apply while the project has none. */
export function applies(skill: SkillDefinition, scope: SkillScope): boolean {
  return within(skill.roles, scope.role) && within(skill.steps, scope.step) && within(skill.profiles, scope.profile);
}

/** The skills of a step as one prompt section, stable order for the prompt cache; empty when none applies. */
export function skillSection(skills: readonly SkillDefinition[], scope: SkillScope): string {
  const chosen = skills.filter((skill) => applies(skill, scope) && skill.load !== "demand");
  if (!chosen.length) return "";
  return ["Skills für diesen Schritt:", ...chosen.map((skill) => `### ${skill.id}\n${skill.rules.map((rule) => `- ${rule}`).join("\n")}`)].join("\n\n");
}

/** The skills of a step that stand in its prompt as one line each, read on demand. */
export function demandSkills(skills: readonly SkillDefinition[], scope: SkillScope): SkillDefinition[] {
  return skills.filter((skill) => applies(skill, scope) && skill.load === "demand");
}

/** A short stamp of everything a skill says and where it applies: it changes when the skill does (skill check, E16). */
export function skillStamp(skill: SkillDefinition): string {
  let hash = 5381;
  const text = JSON.stringify([skill.description, skill.roles ?? [], skill.steps ?? [], skill.profiles ?? [], skill.load ?? "", skill.rules]);
  for (let index = 0; index < text.length; index += 1) hash = ((hash * 33) ^ text.charCodeAt(index)) >>> 0;
  return hash.toString(36);
}

/** A skill as a SKILL.md file, for Claude Code on the owner's machines (export, ADR 0058, B6). */
export function skillMarkdown(skill: SkillDefinition): string {
  return `---\nname: ${skill.id}\ndescription: ${skill.description.replace(/\n/g, " ")}\n---\n\n${skill.rules.map((rule) => `- ${rule}`).join("\n")}\n`;
}
