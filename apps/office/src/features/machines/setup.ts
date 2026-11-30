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
  login: (coder: string, nodeId: string, stage: Stage) => `pnpm ugur node coder login ${coder} ${nodeId} --stage ${stage}`,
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
    { title: "Im Browser freigeben", text: "Stimmt der Code mit dem im Terminal überein, gib frei. Der Rechner verbindet sich selbst und bekommt einen Schreibtisch im Büro.", commands: [] },
  ];
}

export interface Missing {
  label: string;
  hint: string;
  command: string;
}

/** What a machine lacks before it takes tickets, each with the command that fixes it. */
export function missing(seat: Seat, stage: Stage): Missing[] {
  if (seat.kind === "cloud") return [];
  const list: Missing[] = [];
  if (seat.status !== "online") list.push({ label: "Nicht verbunden", hint: "Den Agenten auf diesem Rechner starten.", command: commands.start(stage) });
  if (!seat.capabilities?.containers) list.push({ label: "Docker läuft nicht", hint: "Docker Desktop starten, dann den Agenten neu starten.", command: commands.start(stage) });
  if (!seat.capabilities?.coders.length) list.push({ label: "Kein Coding-CLI angemeldet", hint: "Eines deiner Abos für diesen Rechner anmelden: claude, codex oder copilot.", command: commands.login("claude", nodeId(seat), stage) });
  return list;
}

const PLATFORM: Record<string, string> = { win32: "Windows", darwin: "macOS", linux: "Linux" };

export function deviceText({ device }: Pick<Seat, "device">): string {
  return [device?.platform ? (PLATFORM[device.platform] ?? device.platform) : null, device?.logicalCpus ? `${device.logicalCpus} Kerne` : null, device?.memoryBytes ? `${Math.round(device.memoryBytes / 1024 ** 3)} GB` : null].filter(Boolean).join(" · ");
}

/** The code a machine shows, as the API accepts it. */
export const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ2-9]{4}-[BCDFGHJKLMNPQRSTVWXZ2-9]{4}$/;

export const when = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });
