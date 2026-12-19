import { applies, demandSkills, type SkillScope, skillSection } from "../core/skill.ts";
import type { Env } from "../env.ts";
import { projectProfile } from "../projects/policy.ts";
import { readBundle } from "./bundle.ts";
import { SKILLS } from "./catalog.ts";
import { type InstalledSkill, listInstalls } from "./installs.ts";
import { withheldSkills } from "./withheld.ts";

/**
 * Skills at run time, in stages (ADR 0068, O7c; efficiency plan E14). Stage one is a line per skill in the prompt:
 * its name and when it applies. Stage two is its text, which the agent fetches with the tool `skill_read` when the
 * work at hand fits. Stage three are a skill's further files, read one at a time.
 *
 * - Built-in skills of a workflow step stay whole in the step's prompt: the platform chose them by role, step and
 *   profile, so "when" is already decided, and a model that skips a tool call still works to the rules.
 * - A built-in skill marked `load: demand` fits only some of a step's work (a migration, a new package): it is a line.
 * - Installed skills reach a run only as lines; their text is never in a prompt nobody asked for.
 * - In a conversation there is no step: every skill of the role is a line, built-in and installed alike.
 * - A ticket of a regression round may work without some built-in skills (skills/withheld.ts, E16): they are neither
 *   in its prompt nor readable.
 */

export interface SkillReach {
  agentId: string;
  /** Empty on the company level: only installs for every project reach it. */
  projectId: string;
  step?: string | null;
  /** The ticket of the run, where there is one: a regression round may withhold skills from it. */
  taskId?: string | null;
}

const LINE_CHARS = 240;
/** A skill's text or file as the tool returns it; longer ones are cut and say so. */
export const SKILL_READ_CHARS = 16_000;
const BUILT_IN = new Set(SKILLS.map((skill) => skill.id));
const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();
const nameOf = (install: InstalledSkill) => oneLine(install.name);
const narrowness = (install: InstalledSkill) => (install.agentId ? 1 : 0) + (install.projectId ? 1 : 0);

/**
 * The installs that reach an agent in a project, one per name: the narrower scope wins (agent and project, then one
 * of both, then everybody), also when it is switched off, which is how a skill for all is taken from one agent. A
 * built-in skill of the same name always comes first, so an install can never replace the platform's own rules.
 */
async function reaching(env: Env, tenantId: string, reach: SkillReach): Promise<InstalledSkill[]> {
  const installs = await listInstalls(env.DB, tenantId, { agentId: reach.agentId, projectId: reach.projectId || null });
  const chosen = new Map<string, InstalledSkill>();
  for (const install of installs) {
    if (install.projectId && install.projectId !== reach.projectId) continue;
    const name = nameOf(install);
    if (!name || BUILT_IN.has(name)) continue;
    const known = chosen.get(name);
    // Newest first in the list: with equal narrowness the newer install stays.
    if (!known || narrowness(install) > narrowness(known)) chosen.set(name, install);
  }
  return [...chosen.values()].sort((a, b) => (nameOf(a) < nameOf(b) ? -1 : 1));
}

/** Whether an install is on for a step: the step's own switch, else the install's. Without a step, the install's. */
const onFor = (install: InstalledSkill, step?: string | null) => (step && install.steps[step] !== undefined ? install.steps[step] : install.enabled);
/** Whether its text may be read at all: on, or on for at least one step (the tool does not know the step). */
const readable = (install: InstalledSkill) => install.enabled || Object.values(install.steps).some(Boolean);

function lines(entries: { name: string; description: string }[]): string {
  if (!entries.length) return "";
  return [
    "Weitere Skills, je eine Zeile mit Name und Anlass. Passt einer zu dem, was du gleich tust, lies ihn zuerst mit skill_read und halte dich an seine Regeln:",
    ...entries.map((entry) => `- ${entry.name}: ${oneLine(entry.description).slice(0, LINE_CHARS)}`),
  ].join("\n");
}

/** The skills section of a workflow step's prompt: its built-in skills whole, the installed ones as lines. */
export async function stepSkills(env: Env, tenantId: string, scope: SkillScope & { projectId: string | null; without?: readonly string[]; taskId?: string | null }): Promise<string> {
  const installed = await reaching(env, tenantId, { agentId: scope.role, projectId: scope.projectId ?? "", step: scope.step }).catch((error: unknown) => {
    // A step must not fail because the installs could not be read: it then works with the built-in skills alone.
    console.error(`skills: Installationen für ${scope.role} nicht lesbar`, error);
    return [];
  });
  // What the platform knows not to fit this run (a ticket without claims needs no rules about claims) is left out.
  const withheld = await withheldSkills(env, tenantId, scope.taskId);
  const fits = SKILLS.filter((skill) => !scope.without?.includes(skill.id) && !withheld.includes(skill.id));
  const onDemand = demandSkills(fits, scope).map((skill) => ({ name: skill.id, description: skill.description }));
  return [skillSection(fits, scope), lines([...onDemand, ...installed.filter((install) => onFor(install, scope.step)).map((install) => ({ name: nameOf(install), description: install.description }))])].filter(Boolean).join("\n\n");
}

/** The skills of a conversation as lines (ADR 0068, E4): the role's built-in skills of every step, and the installs. */
export async function conversationSkills(env: Env, tenantId: string, reach: SkillReach): Promise<string> {
  const profile = reach.projectId ? (await projectProfile(env, tenantId, reach.projectId)).profile : null;
  const builtIn = SKILLS.filter((skill) => applies({ ...skill, steps: [] }, { role: reach.agentId, profile }));
  const installed = (await reaching(env, tenantId, reach)).filter((install) => install.enabled);
  return lines([...builtIn.map((skill) => ({ name: skill.id, description: skill.description })), ...installed.map((install) => ({ name: nameOf(install), description: install.description }))]);
}

export type SkillText = { name: string; text: string; files?: string[]; truncated?: true } | { error: string };

const cut = (text: string): { text: string; truncated?: true } => (text.length > SKILL_READ_CHARS ? { text: text.slice(0, SKILL_READ_CHARS), truncated: true } : { text });

/** A skill's text for the tool `skill_read`: a built-in skill's rules, or an installed skill's SKILL.md or one of its files. */
export async function readSkill(env: Env, tenantId: string, reach: SkillReach, name: string, file?: string): Promise<SkillText> {
  const wanted = oneLine(name);
  const builtIn = SKILLS.find((skill) => skill.id === wanted);
  if (builtIn) {
    if (builtIn.roles?.length && !builtIn.roles.includes(reach.agentId)) return { error: `Der Skill „${wanted}“ gehört nicht zu deiner Rolle.` };
    if ((await withheldSkills(env, tenantId, reach.taskId)).includes(wanted)) return { error: `Der Skill „${wanted}“ ist für dieses Ticket abgeschaltet. Arbeite ohne ihn.` };
    return { name: builtIn.id, text: builtIn.rules.map((rule) => `- ${rule}`).join("\n") };
  }
  const install = (await reaching(env, tenantId, reach)).find((entry) => nameOf(entry) === wanted && readable(entry));
  if (!install) return { error: `Kein Skill „${wanted}“ für dich in diesem Projekt. Lesbar sind nur die Skills aus der Liste im Auftrag.` };
  const bundle = await readBundle(env, install.version.contentHash);
  if (!bundle) return { error: `Der Inhalt des Skills „${wanted}“ ist nicht lesbar. Arbeite ohne ihn und sag es in deiner Antwort.` };
  const path = file?.trim() || "SKILL.md";
  const found = bundle.files.find((entry) => entry.path === path);
  const others = bundle.files.map((entry) => entry.path).filter((entry) => entry !== "SKILL.md");
  if (!found) return { error: `Der Skill „${wanted}“ hat keine Datei „${path}“. Vorhanden: ${others.join(", ") || "nur SKILL.md"}.` };
  // The head of SKILL.md (name, description) already stood in the prompt.
  const body = path === "SKILL.md" ? found.content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").trim() : found.content;
  return { name: wanted, ...cut(body), ...(path === "SKILL.md" && others.length ? { files: others } : {}) };
}
