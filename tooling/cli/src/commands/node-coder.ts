import { execFileSync } from "node:child_process";
import { readFile, rm } from "node:fs/promises";
import { platform } from "node:os";
import { join } from "node:path";
import { scanClis } from "../coders/inventory.ts";
import { CODER_IDS, type CoderAdapter } from "../coders/port.ts";
import { coderById } from "../coders/registry.ts";
import { CoderVault, decryptSecret, type EncryptedKey, envSession, NODES_DIRECTORY } from "../coders/vault.ts";
import { processAlive } from "../lib/process-alive.ts";
import { askHidden } from "../lib/prompt.ts";
import type { Stage } from "../lib/stages.ts";
import { checkCoder, loginInContainer } from "./node-implement.ts";
import { localNode } from "./node.ts";

/**
 * The sign-ins of a node's coding CLIs (ADR 0052). Each one is the node's own, made for this purpose; the desktop's
 * logins are neither read nor copied. Values are never printed and never sent to the platform.
 */
export async function nodeCoder(stage: Stage, action: string, coder?: string, givenNode?: string): Promise<number> {
  if (!["list", "login", "test", "logout"].includes(action)) {
    console.error("pnpm ugur node coder list | login <cli> | test <cli> | logout <cli>");
    return 1;
  }
  const nodeId = givenNode ?? (await localNode(stage));
  if (!nodeId) return 1;
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(nodeId)) {
    console.error("Node-ID ungültig.");
    return 1;
  }
  if (action === "list") return list(nodeId);
  const adapter = coderById(coder);
  if (!adapter) {
    console.error(`Welches CLI? ${CODER_IDS.join(", ")}`);
    return 1;
  }
  const passphrase = await askHidden("Geräte-Schlüssel-Passphrase: ");
  if (!passphrase) {
    console.error("Ein interaktives Terminal ist erforderlich.");
    return 1;
  }
  try {
    decryptSecret(JSON.parse(await readFile(join(NODES_DIRECTORY, `${nodeId}.key`), "utf8")) as EncryptedKey, passphrase);
  } catch {
    console.error("Passphrase passt nicht zu diesem Node.");
    return 1;
  }
  // A login that renews itself has one user at a time: the running node would renew it under our hands.
  if (adapter.credential.kind === "file" && processAlive(Number(await readFile(join(NODES_DIRECTORY, `${nodeId}.lock`), "utf8").catch(() => "")))) {
    console.error(`Dieser Node läuft gerade. Beende ihn mit Ctrl+C, bevor du ${adapter.label} hier anmeldest, prüfst oder abmeldest.`);
    return 1;
  }
  const vault = new CoderVault(nodeId, passphrase);
  if (action === "logout") {
    console.log((await vault.remove(adapter.id)) ? `${adapter.label}: Anmeldung auf diesem Rechner gelöscht. Beim Anbieter gilt sie weiter, bis du sie dort widerrufst.` : `${adapter.label} war nicht angemeldet.`);
    return 0;
  }
  if (action === "test") return test(adapter, vault);
  return adapter.credential.kind === "file" ? loginWithFile(adapter, vault) : loginWithToken(adapter, vault);
}

function list(nodeId: string): number {
  const signedIn = new CoderVault(nodeId, "").available();
  for (const cli of scanClis()) {
    const state = cli.coder
      ? signedIn.includes(cli.coder) ? "für diesen Node angemeldet" : `nicht angemeldet → pnpm ugur node coder login ${cli.coder}`
      : cli.note;
    console.log(`${cli.label.padEnd(16)} ${(cli.installed ? "installiert" : "nicht installiert").padEnd(18)} ${state}`);
  }
  console.log("\nInstalliert sein muss nichts davon: Der Node bringt jedes CLI in einem eigenen Container mit.");
  return 0;
}

async function loginWithToken(adapter: CoderAdapter, vault: CoderVault): Promise<number> {
  console.log(adapter.instructions);
  // Long tokens wrap in a terminal. Reading the clipboard keeps all parts; a typed line would end at the first break.
  await askHidden("Danach hier Enter drücken: ");
  const token = adapter.extract(readClipboard() ?? "");
  if (!token) {
    console.error(`In der Zwischenablage steht kein vollständiger Token für ${adapter.label}. Bitte erneut kopieren. Abgebrochen.`);
    return 1;
  }
  console.log("Token gefunden. Prüfe ihn im Container …");
  // Only a token that works is stored: a cut or expired one fails here, not in the middle of a ticket.
  const check = await checkCoder(adapter, envSession(adapter, token), (line) => console.log(line));
  if (!check.ok) {
    console.error(`${adapter.label} nimmt den Token nicht an, nichts gespeichert: ${check.output.slice(-300)}`);
    return 1;
  }
  if (!(await vault.write(adapter.id, token))) {
    console.error("Die Datei ließ sich nicht schützen. Nichts gespeichert.");
    return 1;
  }
  return stored(adapter, "Leere jetzt die Zwischenablage.");
}

async function loginWithFile(adapter: CoderAdapter, vault: CoderVault): Promise<number> {
  const { credential } = adapter;
  if (credential.kind !== "file") return 1;
  console.log(adapter.instructions);
  const folder = await vault.stateFolder(adapter.id);
  try {
    if (!(await loginInContainer(adapter, folder, (line) => console.log(line)))) {
      console.error("Anmeldung nicht abgeschlossen, nichts gespeichert.");
      return 1;
    }
    const login = adapter.extract(await readFile(join(folder, credential.file), "utf8").catch(() => ""));
    if (!login) {
      console.error(`${adapter.label} hat keine Anmeldung über das Abo hinterlassen, nichts gespeichert.`);
      return 1;
    }
    if (!(await vault.write(adapter.id, login))) {
      console.error("Die Datei ließ sich nicht schützen. Nichts gespeichert.");
      return 1;
    }
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
  const tested = await test(adapter, vault);
  return tested === 0 ? stored(adapter) : tested;
}

async function test(adapter: CoderAdapter, vault: CoderVault): Promise<number> {
  const session = await vault.open(adapter);
  if (!session) {
    console.error(`${adapter.label} ist für diesen Node nicht angemeldet.`);
    return 1;
  }
  const result = await checkCoder(adapter, session, (line) => console.log(line)).finally(() => session.close());
  console.log(result.ok ? `${adapter.label} antwortet.` : `${adapter.label} meldet: ${result.output}`);
  return result.ok ? 0 : 1;
}

function stored(adapter: CoderAdapter, more = ""): number {
  console.log(`${adapter.label} ist angemeldet und verschlüsselt gespeichert. ${more} Ein laufender Node meldet es mit dem nächsten Lebenszeichen (höchstens 4 Minuten).`.replace("  ", " "));
  return 0;
}

/** The clipboard as text, read with the platform's own tool; null when none is available. */
function readClipboard(): string | null {
  const commands: [string, string[]][] = platform() === "win32"
    ? [["powershell", ["-NoProfile", "-NonInteractive", "-Command", "Get-Clipboard -Raw"]]]
    : platform() === "darwin"
      ? [["pbpaste", []]]
      : [["wl-paste", ["--no-newline"]], ["xclip", ["-selection", "clipboard", "-o"]]];
  for (const [command, args] of commands) {
    try {
      return execFileSync(command, args, { encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      // Try the next tool.
    }
  }
  return null;
}
