import { existsSync } from "node:fs";
import { homedir, platform } from "node:os";
import { delimiter, join } from "node:path";
import type { CoderId } from "./port.ts";

/**
 * Which AI CLIs this machine has and whether they look signed in (ADR 0052). Nothing is started and no credential is
 * opened: a program counts when a file of that name lies on the PATH, a login when the CLI's login file exists. A
 * login in the system keychain is not visible this way, so `desktopLogin` is a hint and never decides anything.
 */
export interface CliEntry {
  id: string;
  label: string;
  installed: boolean;
  desktopLogin: boolean;
  /** The adapter that runs it on this node; null when it is only listed. */
  coder: CoderId | null;
  note: string | null;
}

interface Known {
  id: string;
  label: string;
  bin: string;
  logins: string[];
  coder: CoderId | null;
  note: string | null;
}

const KNOWN: Known[] = [
  { id: "claude", label: "Claude Code", bin: "claude", logins: [".claude/.credentials.json"], coder: "claude", note: null },
  { id: "codex", label: "Codex", bin: "codex", logins: [".codex/auth.json"], coder: "codex", note: null },
  { id: "copilot", label: "GitHub Copilot", bin: "copilot", logins: [], coder: "copilot", note: null },
  { id: "gemini", label: "Gemini CLI", bin: "gemini", logins: [".gemini/oauth_creds.json"], coder: null, note: "Google untersagt fremder Software die Anmeldung der Gemini CLI. Gemini läuft über einen API-Schlüssel (Modelle)." },
  { id: "kimi", label: "Kimi Code", bin: "kimi", logins: [".kimi-code/credentials"], coder: null, note: "Moonshot erlaubt das Kimi-Code-Abo nur interaktiv, nicht für unbeaufsichtigte Läufe. Kimi läuft über einen API-Schlüssel (Modelle)." },
  { id: "opencode", label: "OpenCode", bin: "opencode", logins: [".local/share/opencode/opencode.db", ".local/share/opencode/auth.json"], coder: null, note: "Kein Adapter: Das Format seiner Ausgabe ist nicht dokumentiert, und es vermittelt nur Anmeldungen, die hier direkt angebunden sind." },
  { id: "cursor", label: "Cursor Agent", bin: "cursor-agent", logins: [], coder: null, note: "Noch kein Adapter." },
];

/** Whether a program of this name lies on the PATH. */
function onPath(name: string, path: string): boolean {
  const suffixes = platform() === "win32" ? [".exe", ".cmd", ".bat"] : [""];
  return path.split(delimiter).filter(Boolean).some((directory) => suffixes.some((suffix) => existsSync(join(directory, name + suffix))));
}

export function scanClis(options: { home?: string; path?: string } = {}): CliEntry[] {
  const home = options.home ?? homedir();
  const path = options.path ?? process.env.PATH ?? "";
  return KNOWN.map(({ id, label, bin, logins, coder, note }) => ({
    id,
    label,
    installed: onPath(bin, path),
    desktopLogin: logins.some((file) => existsSync(join(home, file))),
    coder,
    note,
  }));
}
