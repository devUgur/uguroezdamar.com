import { BLOCKER, readinessOf, type SeatBlocker } from "../../lib/seat";
import type { Seat, Stage } from "./types";

/**
 * The words and commands of connecting a machine, in one place. Commands are shown to be copied; nothing here runs
 * anything. The portal has the same in English (apps/portal/src/features/machines/setup.ts).
 */
export const commands = {
  clone: "git clone https://github.com/devUgur/uguroezdamar.com.git",
  install: "cd uguroezdamar.com; pnpm install",
  join: (stage: Stage, origin: string) => `pnpm ugur node join --stage ${stage} --portal ${origin}`,
  start: (stage: Stage) => `pnpm ugur node start --stage ${stage}`,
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
    { title: "Agent holen", text: "Nur beim ersten Mal auf diesem Rechner. Er braucht Git, Node 24, pnpm und ein laufendes Docker.", commands: [commands.clone, commands.install] },
    { title: "Verbindung starten", text: "Im Ordner aus Schritt 1. Du wählst eine Passphrase für den Schlüssel des Rechners, dann öffnet sich dieses Office im Browser.", commands: [commands.join(stage, origin)] },
    { title: "Im Browser freigeben", text: "Stimmt der Code mit dem im Terminal überein, gib frei.", commands: [] },
    {
      title: "Abo anmelden",
      text: "Zurück im Terminal fragt derselbe Befehl, mit welchem Abo der Rechner programmiert: Claude Code, Codex oder GitHub Copilot. Die Anmeldung läuft im Browser und wird im Container geprüft (beim ersten Mal einige Minuten). Danach verbindet sich der Rechner und bekommt einen Schreibtisch im Büro. Ein weiteres Abo oder ein übersprungenes meldest du später so an:",
      commands: [commands.login(stage)],
    },
    { title: "Wieder verbinden", text: "Der Rechner arbeitet, solange das Terminal offen ist. Nach einem Neustart: Docker starten, dann diesen Befehl. Er fragt nur die Passphrase.", commands: [commands.start(stage)] },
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
  // The command that helps; Docker and a paused CLI need none.
  const command: Record<SeatBlocker, string | null> = {
    offline: commands.start(stage),
    silent: commands.start(stage),
    no_containers: null,
    no_coder: commands.login(stage),
    coder_paused: null,
  };
  return readinessOf(seat).blockers.map((blocker) => ({ ...BLOCKER[blocker], command: command[blocker] }));
}

/** The code a machine shows, as the API accepts it. */
export const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/;

export const when = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
