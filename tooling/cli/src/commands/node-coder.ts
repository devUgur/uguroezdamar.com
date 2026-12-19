import { execFileSync } from "node:child_process";
import { readFile, rm, stat } from "node:fs/promises";
import { homedir, platform } from "node:os";
import { join } from "node:path";
import { type CliEntry, scanClis } from "../coders/inventory.ts";
import { LOCAL_SERVICES, localModels } from "../coders/local.ts";
import { accountLabel, CODER_IDS, type CoderAdapter, type CoderId, type CoderMode } from "../coders/port.ts";
import { CODERS, coderById } from "../coders/registry.ts";
import { CoderVault, decryptSecret, type EncryptedKey, envSession, localSession, NODES_DIRECTORY } from "../coders/vault.ts";
import { agentOutdated, restartHint } from "../lib/agent-code.ts";
import { run } from "../lib/exec.ts";
import { dockerRunning, startDocker } from "../lib/machine-setup.ts";
import { processAlive } from "../lib/process-alive.ts";
import { ask, askHidden, choose, confirm } from "../lib/prompt.ts";
import type { Stage } from "../lib/stages.ts";
import { checkCoder, loginInContainer } from "./node-implement.ts";
import { currentNode } from "./node-identity.ts";

const NODE_ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

/**
 * The sign-ins of a node's coding CLIs (ADR 0052). Each one is the node's own, made for this purpose; the desktop's
 * logins are neither read nor copied. Values are never printed and never sent to the platform.
 *
 * `login` without a CLI asks which one and leads through it, so nobody has to know the names or the steps.
 */
export async function nodeCoder(stage: Stage, action: string, coder?: string, givenNode?: string, options: { apiKey?: boolean; record?: boolean } = {}): Promise<number> {
  if (!["list", "login", "name", "test", "logout"].includes(action)) {
    console.error("pnpm ugur node coder list | login [cli] [--api-key] | name <cli> | test <cli> [--record] | logout <cli>");
    return 1;
  }
  // `login <node-id>`: the id stands where the CLI would.
  if (action === "login" && coder && !coderById(coder) && NODE_ID.test(coder) && !givenNode) [coder, givenNode] = [undefined, coder];
  const nodeId = givenNode ?? (await currentNode(stage));
  if (!nodeId) return 1;
  if (!NODE_ID.test(nodeId)) {
    console.error("Node-ID ungültig.");
    return 1;
  }
  if (action === "list") return list(nodeId, stage);
  // A CLI is not a plan: the owner may name a program he knows that has no adapter here.
  const listed = coder && !coderById(coder) ? scanClis().find((cli) => cli.id === coder && !cli.coder) : undefined;
  if (listed) {
    console.error(`${listed.label}: ${listed.note ?? "Dafür gibt es keinen Adapter."}`);
    return 1;
  }
  const adapter = coder === undefined && action === "login" ? await pick(nodeId) : coderById(coder);
  if (!adapter) {
    console.error(coder === undefined && action === "login" ? `Nichts gewählt. Später: pnpm ugur node coder login --stage ${stage}` : `Welches Abo oder lokale Modell? ${CODER_IDS.join(", ")}`);
    return 1;
  }
  // The platform's models need no sign-in: every job brings its own key (node-implement.ts, jobSession).
  if (adapter.credential.kind === "job") {
    console.log(`${adapter.label}: ${adapter.instructions}`);
    return action === "list" ? 0 : 1;
  }
  if (options.apiKey && (action !== "login" || !adapter.apiKey)) {
    console.error(action === "login" ? `${adapter.label} meldet sich hier nur über das Abo an. Mit API-Schlüssel: ${CODER_IDS.filter((id) => CODERS[id].apiKey).join(", ")}` : "--api-key gehört zu login.");
    return 1;
  }
  // The name of an account is no secret and needs no passphrase.
  if (action === "name") return rename(adapter, new CoderVault(nodeId, ""));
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
  const vault = new CoderVault(nodeId, passphrase);
  if (action === "logout") {
    if (await renewsWhileRunning(adapter, nodeId)) return 1;
    console.log((await vault.remove(adapter.id)) ? `${adapter.label}: Anmeldung auf diesem Rechner gelöscht. Beim Anbieter gilt sie weiter, bis du sie dort widerrufst.` : `${adapter.label} war nicht angemeldet.`);
    return 0;
  }
  if (action === "test") return (await renewsWhileRunning(adapter, nodeId)) ? 1 : test(adapter, vault, options.record);
  return signIn(adapter, nodeId, vault, stage, options.apiKey ? "api" : "subscription");
}

/**
 * Right after pairing, before the machine connects: without a coding CLI it is a workplace nobody works at. Asks once
 * which plan to use; Enter skips it. Never fails the pairing.
 */
export async function offerSignIn(stage: Stage, nodeId: string, passphrase: string): Promise<void> {
  if (!process.stdin.isTTY || new CoderVault(nodeId, "").available().length) return;
  console.log("\nDamit dieser Rechner Tickets umsetzt, braucht er ein Coding-CLI mit deinem Abo. Das CLI selbst läuft im Container und muss hier nicht installiert sein.");
  const vault = new CoderVault(nodeId, passphrase);
  for (;;) {
    const adapter = await pick(nodeId);
    if (!adapter) break;
    await signIn(adapter, nodeId, vault, stage).catch((error: unknown) => console.error(error instanceof Error ? error.message : String(error)));
    if (!(await confirm("Noch ein Abo für diesen Rechner anmelden?"))) break;
  }
  if (!vault.available().length) console.log(`Ohne Anmeldung verbindet sich der Rechner, nimmt aber kein Ticket. Später in einem zweiten Terminal: pnpm ugur node coder login --stage ${stage}`);
}

/** The model servers that answer on this machine right now, with their models. */
async function runningServices(): Promise<{ name: string; models: string[] }[]> {
  const found = await Promise.all(LOCAL_SERVICES.map(async (service) => ({ name: service.name, models: await localModels(service) })));
  return found.flatMap(({ name, models }) => (models ? [{ name, models }] : []));
}

/**
 * What the owner chooses from: every plan the node can work with, with what this machine already has of it. A plan
 * with a model on this machine is only offered while its server answers here.
 */
export function loginChoices(clis: readonly CliEntry[], signedIn: readonly CoderId[], services: readonly { name: string; models: string[] }[] = []): { coder: CoderId; text: string }[] {
  return CODER_IDS.flatMap((id) => {
    const adapter = CODERS[id];
    const { credential } = adapter;
    const service = credential.kind === "local" ? services.find((found) => found.name === credential.service.name) : null;
    if ((credential.kind === "local" && !service) || credential.kind === "job") return [];
    const installed = clis.some((cli) => cli.coder === id && cli.installed);
    const state = signedIn.includes(id)
      ? credential.kind === "local" ? "Modell gewählt (neu wählen ersetzt es)" : "für diesen Rechner angemeldet (neu anmelden ersetzt es)"
      : service ? `läuft hier mit ${service.models.length} ${service.models.length === 1 ? "Modell" : "Modellen"}, braucht kein Abo`
      : installed ? "hier installiert, für diesen Rechner noch nicht angemeldet" : "noch nicht angemeldet";
    return [{ coder: id, text: `${adapter.label.padEnd(18)} ${state}` }];
  });
}

async function pick(nodeId: string): Promise<CoderAdapter | null> {
  const choices = loginChoices(scanClis(), new CoderVault(nodeId, "").available(), await runningServices());
  console.log("\nMit welchem Abo oder lokalen Modell soll dieser Rechner programmieren?");
  const index = await choose("Nummer (Enter: keines):", choices.map((choice) => choice.text));
  return index === null ? null : CODERS[choices[index]!.coder];
}

/** A login that renews itself has one user at a time: the running node would renew it under our hands. */
async function renewsWhileRunning(adapter: CoderAdapter, nodeId: string): Promise<boolean> {
  if (adapter.credential.kind !== "file" || !processAlive(Number(await readFile(join(NODES_DIRECTORY, `${nodeId}.lock`), "utf8").catch(() => "")))) return false;
  console.error(`Dieser Node läuft gerade. Beende ihn mit Ctrl+C, bevor du ${adapter.label} hier anmeldest, prüfst oder abmeldest.`);
  return true;
}

/** The sign-in, and then what the Office will see of it: that depends on the agent that runs right now. */
async function signIn(adapter: CoderAdapter, nodeId: string, vault: CoderVault, stage: Stage, mode: CoderMode = "subscription"): Promise<number> {
  const result = await obtain(adapter, nodeId, vault, mode);
  if (result === 0) {
    // A model on this machine has no account to name; chooseLocalModel wrote the model's name in its place.
    if (adapter.credential.kind !== "local") await nameAccount(adapter, vault, mode);
    await sayWhatHappensNext(nodeId, stage);
  }
  return result;
}

/**
 * Asks what the owner calls the account behind this sign-in (ADR 0057). The Office shows the name at the workplace and
 * adds up usage under it; two machines with the same name use the same plan. Enter keeps the name it has.
 */
async function nameAccount(adapter: CoderAdapter, vault: CoderVault, mode: CoderMode): Promise<void> {
  const before = vault.accounts().find((account) => account.coder === adapter.id);
  const current = before && before.mode === mode ? before.label : accountLabel(mode === "api" ? "API" : null);
  console.log(`\nWie heißt dieses Konto bei dir? Das Office zeigt den Namen am Arbeitsplatz und zählt den Verbrauch darunter.`);
  console.log("Nimm auf jedem Rechner mit demselben Abo denselben Namen, bei einem anderen Abo einen anderen (z. B. „Max privat“, „Pro Arbeit“).");
  const typed = await ask(`Name (Enter: ${current}):`);
  await vault.setAccount(adapter.id, { mode, label: typed ? accountLabel(typed) : current });
}

async function rename(adapter: CoderAdapter, vault: CoderVault): Promise<number> {
  const account = vault.accounts().find((entry) => entry.coder === adapter.id);
  if (!account) {
    console.error(`${adapter.label} ist für diesen Node nicht angemeldet.`);
    return 1;
  }
  if (adapter.credential.kind === "local") {
    console.error(`${adapter.label} hat kein Konto: Dort steht das gewählte Modell. Ein anderes wählst du mit pnpm ugur node coder login ${adapter.id}.`);
    return 1;
  }
  await nameAccount(adapter, vault, account.mode);
  console.log("Gespeichert. Ein laufender Agent meldet den Namen innerhalb einer halben Minute im Office.");
  return 0;
}

async function sayWhatHappensNext(nodeId: string, stage: Stage): Promise<void> {
  const lock = join(NODES_DIRECTORY, `${nodeId}.lock`);
  const holder = Number(await readFile(lock, "utf8").catch(() => ""));
  if (!processAlive(holder)) {
    console.log(`Der Agent verbindet sich nach dem Koppeln von selbst, sonst mit: pnpm ugur node up --stage ${stage}`);
    return;
  }
  // The agent writes its lock when it starts.
  const startedAt = (await stat(lock).catch(() => null))?.mtimeMs ?? 0;
  console.log(agentOutdated(startedAt)
    ? `Der laufende Agent ist älter als der Code dieses Checkouts und übernimmt die Anmeldung womöglich nicht. ${restartHint(stage)}`
    : "Der laufende Agent meldet es innerhalb einer halben Minute im Office.");
}

/** Signs one CLI in for this node; the sign-in is tested in the container before it is stored. */
async function obtain(adapter: CoderAdapter, nodeId: string, vault: CoderVault, mode: CoderMode): Promise<number> {
  if (await renewsWhileRunning(adapter, nodeId)) return 1;
  // The test and Codex' own login run in a container; better said now than after the browser round trip.
  if (!dockerRunning()) {
    console.log("Docker läuft nicht. Docker Desktop wird gestartet …");
    if (!(await startDocker())) {
      console.error("Docker ließ sich nicht starten. Starte Docker Desktop und führe den Befehl noch einmal aus.");
      return 1;
    }
  }
  if (mode === "api") return loginWithApiKey(adapter, vault);
  if (adapter.credential.kind === "local") return chooseLocalModel(adapter, vault);
  if (adapter.caution) {
    console.log(`\n${adapter.caution}`);
    if (!(await confirm(`${adapter.label} für diesen Rechner anmelden?`))) return 1;
  }
  return adapter.credential.kind === "file" ? loginWithFile(adapter, vault) : loginWithToken(adapter, vault);
}

/**
 * A plan with a model on this machine: nothing to sign in, but one model to choose. The server must run now, the model
 * is tested in the container on the path a ticket takes, and only its name is stored. The name also stands where
 * another plan has its account (ADR 0057), so the Office shows which model works at this workplace.
 */
async function chooseLocalModel(adapter: CoderAdapter, vault: CoderVault): Promise<number> {
  const { credential } = adapter;
  if (credential.kind !== "local") return 1;
  const models = await localModels(credential.service, 3_000);
  if (!models?.length) {
    console.error(`${credential.service.name} ${models ? "hat kein Modell" : "antwortet auf diesem Rechner nicht"}. ${adapter.instructions}`);
    return 1;
  }
  console.log(`\n${adapter.instructions}\n\nWelches Modell soll ${adapter.label} für Tickets nehmen?`);
  const index = await choose("Nummer (Enter: keines):", models);
  const model = index === null ? null : adapter.extract(models[index]!);
  if (!model) {
    console.error("Nichts gewählt.");
    return 1;
  }
  console.log(`Prüfe ${model} im Container (das Modell wird dazu geladen; beim ersten Mal wird das Image gebaut) …`);
  const check = await checkCoder(adapter, localSession(adapter, model), (line) => console.log(line));
  if (!check.ok) {
    console.error(`${adapter.label} antwortet mit ${model} nicht, nichts gespeichert: ${check.output.slice(-300)}`);
    return 1;
  }
  if (!(await vault.write(adapter.id, model))) {
    console.error("Die Datei ließ sich nicht schützen. Nichts gespeichert.");
    return 1;
  }
  await vault.setAccount(adapter.id, { mode: "subscription", label: model.replace(/[:/]/g, " ") });
  console.log(`${adapter.label} arbeitet mit ${model}. Der Rechner bietet es an, solange ${credential.service.name} läuft.`);
  return 0;
}

/**
 * Signs the CLI in with an API key instead of a plan: read from the clipboard like a token, tested in the container,
 * stored encrypted. It replaces a plan's sign-in of the same CLI on this node; a container never gets both.
 */
async function loginWithApiKey(adapter: CoderAdapter, vault: CoderVault): Promise<number> {
  const { apiKey } = adapter;
  if (!apiKey) return 1;
  console.log(`\n${adapter.label} arbeitet mit diesem Schlüssel außerhalb deines Abos: Jeder Lauf wird beim Anbieter nach Tokens berechnet.`);
  console.log(apiKey.instructions);
  const typed = await askHidden("Danach hier Enter drücken (oder den Schlüssel einfügen): ");
  const key = apiKey.extract(readClipboard() ?? "") ?? apiKey.extract(typed ?? "");
  if (!key) {
    console.error("In der Zwischenablage steht kein vollständiger API-Schlüssel. Nichts gespeichert.");
    return 1;
  }
  console.log("Schlüssel gefunden. Prüfe ihn im Container (beim ersten Mal wird das Image gebaut, einige Minuten) …");
  const check = await checkCoder(adapter, envSession(adapter, key), (line) => console.log(line));
  if (!check.ok) {
    console.error(`${adapter.label} nimmt den Schlüssel nicht an, nichts gespeichert: ${check.output.slice(-300)}`);
    return 1;
  }
  if (!(await vault.write(adapter.id, key))) {
    console.error("Die Datei ließ sich nicht schützen. Nichts gespeichert.");
    return 1;
  }
  return stored(adapter, "Leere jetzt die Zwischenablage.");
}

async function list(nodeId: string, stage: Stage): Promise<number> {
  const accounts = new CoderVault(nodeId, "").accounts();
  const signedIn = accounts.map((account) => account.coder);
  const clis = scanClis();
  const services = await runningServices();
  for (const id of CODER_IDS) {
    const adapter = CODERS[id];
    const { credential } = adapter;
    const account = accounts.find((entry) => entry.coder === id);
    const there = credential.kind === "local"
      ? services.some((service) => service.name === credential.service.name) ? "läuft" : "läuft nicht"
      : clis.some((cli) => cli.coder === id && cli.installed) ? "installiert" : adapter.cli === id ? "nicht installiert" : `über ${CODERS[adapter.cli].label}`;
    const state = !account
      ? `nicht angemeldet → pnpm ugur node coder login ${id} --stage ${stage}`
      : credential.kind === "local" ? `für diesen Node gewählt: Modell „${account.label}“`
      : `für diesen Node angemeldet: ${account.mode === "api" ? "API-Schlüssel" : "Abo"} „${account.label}“`;
    console.log(`${adapter.label.padEnd(18)} ${there.padEnd(18)} ${state}`);
  }
  for (const cli of clis.filter((entry) => !entry.coder)) console.log(`${cli.label.padEnd(18)} ${(cli.installed ? "installiert" : "nicht installiert").padEnd(18)} ${cli.note}`);
  console.log("\nInstalliert sein muss kein CLI: Der Node bringt jedes in einem eigenen Container mit. Ein lokales Modell braucht seinen Server (Ollama, LM Studio) auf diesem Rechner.");
  if (!signedIn.length) console.log(`Geführt anmelden: pnpm ugur node coder login --stage ${stage}`);
  return 0;
}

/**
 * Lets the CLI make its token in this terminal: its own browser sign-in, then it prints the token. Nothing of it is
 * read here; the owner copies it. False when the CLI could not be started, so the written instructions take over.
 */
function makeToken(adapter: CoderAdapter): boolean {
  const installed = scanClis().some((cli) => cli.coder === adapter.id && cli.installed);
  const command = adapter.token?.(installed);
  if (!command) return false;
  console.log(`\n${adapter.label} erstellt jetzt den Token für diesen Rechner: ${command.join(" ")}`);
  console.log("Der Browser öffnet sich. Bestätige dort mit dem Konto deines Abos; danach zeigt dieses Terminal den Token.\n");
  // Outside the checkout: the CLI shall not take this repository for its project.
  return run(command[0]!, command.slice(1), { cwd: homedir() }).code === 0;
}

async function loginWithToken(adapter: CoderAdapter, vault: CoderVault): Promise<number> {
  // Default: the CLI makes the token now. Only an explicit "j" skips that, and a failed attempt offers it again.
  let made = adapter.token && !(await confirm(`Hast du den Token für ${adapter.label} schon kopiert (steht in der Zwischenablage)?`)) ? makeToken(adapter) : false;
  let token: string | null = null;
  for (let attempt = 1; attempt <= 3 && !token; attempt += 1) {
    console.log(made ? "\nMarkiere den ganzen Token (bei Umbruch alle Zeilen, Text drumherum stört nicht) und kopiere ihn." : adapter.instructions);
    // Long tokens wrap in a terminal. Reading the clipboard keeps all parts; a typed line would end at the first break.
    const typed = await askHidden("Danach hier Enter drücken (oder den Token einzeilig einfügen): ");
    token = adapter.extract(readClipboard() ?? "") ?? adapter.extract(typed ?? "");
    if (token) break;
    console.error(`In der Zwischenablage steht kein vollständiger Token für ${adapter.label}.`);
    // Only shape, never content: whether the clipboard is readable, how much text it holds and whether a token starts in it.
    const seen = readClipboard();
    console.error(seen === null
      ? "Die Zwischenablage ließ sich nicht lesen."
      : `Gelesen: ${seen.length} Zeichen, ${seen.split(/\r?\n/).length} Zeilen${adapter.tokenStart ? `, Token-Anfang ${adapter.tokenStart.test(seen) ? "gefunden" : "nicht gefunden"}` : ""}.`);
    if (attempt === 3 || !adapter.token || !(await confirm(`Soll ${adapter.label} den Token jetzt neu erstellen?`))) break;
    made = makeToken(adapter);
  }
  if (!token) {
    console.error("Abgebrochen. Noch einmal: pnpm ugur node coder login");
    return 1;
  }
  console.log("Token gefunden. Prüfe ihn im Container (beim ersten Mal wird das Image gebaut, einige Minuten) …");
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

/** `record`: also prints the shape of every kind of line the CLI sent, and of its account status (ADR 0061, R1). */
async function test(adapter: CoderAdapter, vault: CoderVault, record = false): Promise<number> {
  const session = await vault.open(adapter);
  if (!session) {
    console.error(`${adapter.label} ist für diesen Node nicht angemeldet.`);
    return 1;
  }
  if (record) console.log("Aufzeichnung: Art und Felder jeder Zeile; Text, Adressen und Anmeldung bleiben weg.");
  const result = await checkCoder(adapter, session, (line) => console.log(line), record ? (line) => console.log(`  ${line}`) : undefined).finally(() => session.close());
  console.log(result.ok ? `${adapter.label} antwortet.` : `${adapter.label} meldet: ${result.output}`);
  return result.ok ? 0 : 1;
}

function stored(adapter: CoderAdapter, more = ""): number {
  console.log(`${adapter.label} ist angemeldet und verschlüsselt gespeichert.${more ? ` ${more}` : ""}`);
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
