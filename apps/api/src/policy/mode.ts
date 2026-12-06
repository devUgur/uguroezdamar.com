import { AUTOMATIONS, type AutonomyLevel, reaches } from "./catalog.ts";

/**
 * The mode of a project (ADR 0071, structure plan S1): the one choice Ugur makes about how a project runs. It is not
 * stored: it is what the autopilot's switch and the project's level say together, so the two can never disagree with it.
 *
 * - off:        the autopilot is off; every next step waits for Ugur. The level stays as it was.
 * - guided:     the autopilot takes the next step, the team works up to the pull request, Ugur merges every ticket.
 * - autonomous: as guided, and a ticket whose QA passed is merged by the platform (workflow/complete.ts).
 *
 * The hard limits hold in every mode (catalog.ts): release, CI and deployment, sign-in, new repositories, protected
 * files, and the platform's own repository.
 */
export const MODES = ["off", "guided", "autonomous"] as const;
export type Mode = (typeof MODES)[number];

export const MODE_LABEL: Record<Mode, string> = { off: "Aus", guided: "Begleitet", autonomous: "Selbstständig" };

/** The level a mode sets when Ugur picks it; "off" leaves the level alone. */
export const MODE_LEVEL: Record<Mode, AutonomyLevel | null> = { off: null, guided: "high", autonomous: AUTOMATIONS.merge.from };

export const isMode = (value: unknown): value is Mode => typeof value === "string" && (MODES as readonly string[]).includes(value);

/** The mode the switch and the level amount to. A level below "high" with the autopilot on is still guided: more waits for Ugur. */
export function modeOf(enabled: boolean, level: AutonomyLevel): Mode {
  if (!enabled) return "off";
  return reaches(level, AUTOMATIONS.merge.from) ? "autonomous" : "guided";
}

/** The platform's own repository changes only through Ugur, in every mode (workflow/complete.ts). */
export function ownerMerges(repo: string | null | undefined, platformRepo: string | undefined): boolean {
  return Boolean(repo && platformRepo && repo.toLowerCase() === platformRepo.toLowerCase());
}
