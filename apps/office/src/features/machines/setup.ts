import { BLOCKER, readinessOf, type SeatBlocker } from "../../lib/seat";
import type { Seat, Stage } from "./types";

/**
 * The words and commands of connecting a machine, in one place. Commands are shown to be copied; nothing here runs
 * anything. One command does everything on the machine (`node up`: Docker, pairing, a plan, the connection), so every
 * hint names that one. The portal has the same in English (apps/portal/src/features/machines/setup.ts).
 */
export const commands = {
  clone: "git clone https://github.com/devUgur/uguroezdamar.com.git",
  install: "cd uguroezdamar.com; pnpm install",
  /** The first time: the approval opens in this office. */
  up: (stage: Stage, origin: string) => `pnpm ugur node up --stage ${stage} --portal ${origin}`,
  /** Every time after: the same command, it only asks the passphrase. */
  again: (stage: Stage) => `pnpm ugur node up --stage ${stage}`,
  /** Without a name: the command asks which plan and leads through the sign-in. */
  login: (stage: Stage) => `pnpm ugur node coder login --stage ${stage}`,
} as const;

export const nodeId = (seat: Pick<Seat, "id">): string => seat.id.replace(/^node:/, "");

export interface Step {
  title: string;
  text: string;
  commands: string[];
}

export function connectSteps(stage: Stage, origin: string): Step[] {
  return [
    { title: "Agent holen", text: "Nur beim ersten Mal auf diesem Rechner. Er braucht Git, Node 24, pnpm und ein installiertes Docker Desktop.", commands: [commands.clone, commands.install] },
    {
      title: "Ein Befehl für alles",
      text: "Im Ordner aus Schritt 1. Er startet Docker, koppelt den Rechner (du legst eine Passphrase fest, dann öffnet sich dieses Office: Code vergleichen und freigeben), fragt, mit welchem Abo oder lokalen Modell der Rechner programmiert (Claude Code, Codex, GitHub Copilot, Z.ai GLM, Ollama, LM Studio), und verbindet. Danach hat der Rechner einen Schreibtisch im Büro und arbeitet, solange das Terminal offen ist.",
      commands: [commands.up(stage, origin)],
    },
    {
      title: "Wiederkommen",
      text: "Derselbe Befehl nach jedem Neustart: Er fragt nur noch die Passphrase. Hast du den Arbeitsplatz hier entfernt, koppelt er den Rechner neu und behält die Anmeldung, wenn du dieselbe Passphrase nimmst.",
      commands: [commands.again(stage)],
    },
    { title: "Weiteres Abo", text: "Ein zweites Abo für denselben Rechner, in einem zweiten Terminal neben dem laufenden Agenten:", commands: [commands.login(stage)] },
  ];
}

export interface Missing {
  label: string;
  hint: string;
  /** null: nothing to run, the hint says what to do. */
  command: string | null;
}

/** What a machine lacks before it takes tickets, each with the command that fixes it. */
export function missing(seat: Seat, stage: Stage): Missing[] {
  if (seat.kind === "cloud") return [];
  // The command that helps; a paused CLI needs none. Docker is started by the same command that connects.
  const command: Record<SeatBlocker, string | null> = {
    offline: commands.again(stage),
    silent: commands.again(stage),
    no_containers: commands.again(stage),
    no_coder: commands.login(stage),
    coder_paused: null,
  };
  return readinessOf(seat).blockers.map((blocker) => ({ ...BLOCKER[blocker], command: command[blocker] }));
}

/** The code a machine shows, as the API accepts it. */
export const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/;

export const when = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
