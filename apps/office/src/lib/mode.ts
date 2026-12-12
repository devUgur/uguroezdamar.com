import type { Level } from "./permissions";

/**
 * The mode of a project (ADR 0071, structure plan S1), in the words of the office: the one choice about how a project
 * runs. The API derives it from the autopilot's switch and the project's level (apps/api/src/policy/mode.ts); the
 * project's file sets it (and, as the one shortcut, the menu of its card in the office); every other place only shows it.
 */
export type Mode = "off" | "guided" | "autonomous";
export const MODES: readonly Mode[] = ["off", "guided", "autonomous"];

export const MODE: Record<Mode, { label: string; hint: string; yours: string }> = {
  off: { label: "Aus", hint: "Nichts läuft von selbst.", yours: "Jeder nächste Schritt wartet auf dich." },
  guided: { label: "Begleitet", hint: "Das Team plant und arbeitet bis zum Pull Request.", yours: "Du mergst jedes Ticket." },
  autonomous: { label: "Selbstständig", hint: "Das Team plant, arbeitet und mergt nach bestandener QA selbst, Sprint für Sprint.", yours: "Du gibst nur frei, was fest bei dir liegt." },
};

/** What no mode changes (apps/api/src/policy/catalog.ts, the hard classes). */
export const ALWAYS_YOURS = "Immer bei dir: Release nach main, Produktion, CI/CD und Anmeldung, neue Repositories. Was du dem Assistenten selbst aufträgst, deckt deine Vollmacht.";

/** The platform's own repository is never merged by an agent, in any mode. */
export const OWNER_MERGES = "In diesem Repository mergst immer du: Es ist das Repository der Plattform.";

export const isMode = (value: unknown): value is Mode => typeof value === "string" && (MODES as readonly string[]).includes(value);

/** The mode an API from before S1 does not send: the same rule, from what it does send. The office and the API deploy separately. */
export function modeOf(sent: Mode | undefined, enabled: boolean, level: Level | undefined): Mode {
  if (sent) return sent;
  if (!enabled) return "off";
  return level === "max" ? "autonomous" : "guided";
}
