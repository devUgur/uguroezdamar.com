import { execFileSync, spawn } from "node:child_process";
import { createCipheriv, createDecipheriv, createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, scryptSync, sign } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { chmod, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { cpus, freemem, homedir, hostname, platform, totalmem } from "node:os";
import { join } from "node:path";
import { askHidden } from "../lib/prompt.ts";
import { transcriptRelay } from "./coder-relay.ts";
import { checkCoderToken, runImplement, validImplementJob } from "./node-implement.ts";
import { runJob, validJob } from "./node-job.ts";
import type { Stage } from "../lib/stages.ts";

type LocalModelService = { name: string; models: string[] };
const API_ORIGINS: Record<Stage, string> = { dev: "https://api-dev.uguroezdamar.com", prod: "https://api.uguroezdamar.com" };

/** Registers only a public key with a single-use code. The private key stays in the local user's config. */
/** What `node join` hands from pairing to connecting within one process: the new id and the passphrase just set. */
let joined: { nodeId: string; passphrase: string } | null = null;

/** The pairing code as the portal shows it: one use, ten minutes. */
export function validPairingCode(code: string | undefined | null): code is string {
  return typeof code === "string" && /^[A-Za-z0-9_-]{40,48}$/.test(code);
}

/** Where the owner approves a machine. `--portal` names another one, e.g. a portal running on this machine. */
const PORTAL_ORIGINS: Record<Stage, string> = {
  dev: "https://uguroezdamar-portal-git-dev-devugur1s-projects.vercel.app",
  prod: "https://portal.uguroezdamar.com",
};

/** The portal to open: https, or http on this machine only, and nothing but an origin. Null when it is neither. */
export function portalOrigin(stage: Stage, override?: string): string | null {
  if (!override) return PORTAL_ORIGINS[stage];
  try {
    const url = new URL(override);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.username || url.password || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** Opens the address in the user's browser. False when no opener is there, e.g. on a server without a desktop. */
function openBrowser(url: string): Promise<boolean> {
  const [command, args]: [string, string[]] =
    platform() === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : platform() === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  return new Promise((resolve) => {
    try {
      const child = spawn(command, args, { stdio: "ignore", detached: true, windowsHide: true });
      child.once("error", () => resolve(false));
      child.once("spawn", () => { child.unref(); resolve(true); });
    } catch {
      resolve(false);
    }
  });
}

/**
 * Asks the platform to connect this machine and waits until the owner decided in the browser (apps/api nodes/link.ts,
 * in the manner of the OAuth device grant). Returns null when he approved, else why not.
 */
async function linkInBrowser(stage: Stage, nodeId: string, publicKey: string, portal: string): Promise<string | null> {
  const api = API_ORIGINS[stage];
  const post = (path: string, body: unknown) =>
    fetch(`${api}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
  let link: { deviceCode?: string; userCode?: string; expiresIn?: number; interval?: number; error?: string };
  try {
    const started = await post("/api/nodes/link", { nodeId, publicKey, name: hostname(), platform: platform() });
    link = (await started.json().catch(() => ({}))) as typeof link;
    if (!started.ok || !link.deviceCode || !link.userCode) return link.error ?? `Die Anfrage wurde abgelehnt (${started.status}).`;
  } catch {
    return "Die Plattform ist nicht erreichbar.";
  }
  const url = `${portal}/settings/machines/link?code=${encodeURIComponent(link.userCode)}`;
  console.log("");
  console.log(`Im Browser bestätigen: ${url}`);
  console.log(`Code: ${link.userCode}   (im Browser muss derselbe Code stehen)`);
  if (!(await openBrowser(url))) console.log("Der Browser ließ sich nicht öffnen. Öffne die Adresse von Hand, auch auf einem anderen Gerät.");
  console.log("Warte auf die Bestätigung …");

  const deadline = Date.now() + (link.expiresIn ?? 600) * 1000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, (link.interval ?? 3) * 1000));
    try {
      const answer = (await (await post("/api/nodes/link/poll", { deviceCode: link.deviceCode })).json().catch(() => ({}))) as { status?: string };
      if (answer.status === "approved") return null;
      if (answer.status === "denied") return "Im Browser abgelehnt.";
      if (answer.status === "expired") return "Die Anfrage ist abgelaufen. Den Befehl noch einmal starten.";
    } catch {
      // A short network loss: ask again until the time is up.
    }
  }
  return "Zehn Minuten ohne Bestätigung. Den Befehl noch einmal starten.";
}

/**
 * One command for a new machine: connect it and stay connected. Without a code the browser opens and the signed-in
 * owner approves there; nothing is copied. With a one-time code from the portal it pairs directly, for machines whose
 * request cannot reach a browser. The passphrase is always asked hidden.
 */
export async function joinNode(stage: Stage, code: string | undefined, portalOverride?: string): Promise<number> {
  let browser: { portal: string } | undefined;
  if (!code) {
    const portal = portalOrigin(stage, portalOverride);
    if (!portal) {
      console.error("--portal muss eine https-Adresse sein, oder http://localhost für ein Portal auf dieser Maschine.");
      return 1;
    }
    browser = { portal };
  }
  const paired = await pairNode(stage, code, browser);
  if (paired !== 0 || !joined) return paired || 1;
  console.log("");
  return connectNode(stage, joined.nodeId);
}

/** Connects the machine's one node of this stage, so nobody has to look up its id. */
export async function startNode(stage: Stage): Promise<number> {
  const directory = join(homedir(), ".ugur", "nodes");
  const ids: string[] = [];
  for (const file of await readdir(directory).catch(() => [] as string[])) {
    if (!/^[0-9a-f-]{36}\.json$/i.test(file)) continue;
    try {
      const profile = JSON.parse(await readFile(join(directory, file), "utf8")) as { nodeId?: string; stage?: Stage };
      if (profile.stage === stage && profile.nodeId) ids.push(profile.nodeId);
    } catch {
      // Not a profile.
    }
  }
  if (ids.length === 0) {
    console.error(`Auf diesem Rechner ist kein Node für ${stage} gekoppelt. Im Portal unter Machines eine Maschine hinzufügen und den dort gezeigten Befehl ausführen.`);
    return 1;
  }
  if (ids.length > 1) {
    console.error(`Mehrere Nodes für ${stage} gefunden. Einen wählen: ${ids.map((id) => `pnpm ugur node connect ${id} --stage ${stage}`).join(" | ")}`);
    return 1;
  }
  return connectNode(stage, ids[0]!);
}

export async function pairNode(stage: Stage, given?: string, browser?: { portal: string }): Promise<number> {
  const code = browser ? "" : given ?? (await askHidden("Einmaligen Pairing-Code aus dem Owner-Portal eingeben: "));
  if (!browser && !validPairingCode(code)) {
    console.error("Pairing abgebrochen: Code ungültig oder es wird ein interaktives Terminal benötigt.");
    return 1;
  }
  const passphrase = await askHidden("Schlüssel-Passphrase festlegen (mindestens 14 Zeichen): ");
  if (!passphrase || passphrase.length < 14) {
    console.error("Pairing abgebrochen: Die Passphrase muss mindestens 14 Zeichen lang sein.");
    return 1;
  }
  const confirmation = await askHidden("Passphrase wiederholen: ");
  if (passphrase !== confirmation) {
    console.error("Pairing abgebrochen: Passphrases stimmen nicht überein.");
    return 1;
  }
  const nodeId = randomUUID();
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const directory = join(homedir(), ".ugur", "nodes");
  const keyPath = join(directory, `${nodeId}.key`);
  const profilePath = join(directory, `${nodeId}.json`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (platform() !== "win32") await chmod(directory, 0o700);
  const windowsSid = platform() === "win32" ? restrictWindowsDirectory(directory) : null;
  if (platform() === "win32" && !windowsSid) {
    console.error("Pairing abgebrochen: Der lokale Schlüsselordner ließ sich nicht auf dieses Windows-Konto beschränken.");
    return 1;
  }
  await writeFile(keyPath, encryptPrivateKey(privateKey.export({ type: "pkcs8", format: "pem" }).toString(), passphrase), { flag: "wx", mode: 0o600 });
  if (platform() !== "win32") await chmod(keyPath, 0o600);
  if (windowsSid && !restrictWindowsKeyFile(keyPath, windowsSid)) {
    await rm(keyPath, { force: true });
    console.error("Pairing abgebrochen: Der lokale Schlüsselordner ließ sich nicht auf dieses Windows-Konto beschränken.");
    return 1;
  }
  await writeFile(profilePath, JSON.stringify({ version: 1, nodeId, stage }), { flag: "wx", mode: 0o600 });
  if (platform() !== "win32") await chmod(profilePath, 0o600);
  if (windowsSid && !restrictWindowsKeyFile(profilePath, windowsSid)) {
    await rm(keyPath, { force: true });
    await rm(profilePath, { force: true });
    console.error("Pairing abgebrochen: Das lokale Geräteprofil ließ sich nicht beschränken.");
    return 1;
  }
  const publicKeyBase64 = publicKey.export({ type: "spki", format: "der" }).toString("base64url");
  if (browser) {
    const refused = await linkInBrowser(stage, nodeId, publicKeyBase64, browser.portal);
    if (refused) {
      await rm(keyPath, { force: true });
      await rm(profilePath, { force: true });
      console.error(`Nicht verbunden: ${refused}`);
      return 1;
    }
    joined = { nodeId, passphrase };
    console.log(`Maschine verbunden (${stage}). Geräte-ID: ${nodeId}`);
    return 0;
  }
  let response: Response;
  try {
    response = await fetch(`${API_ORIGINS[stage]}/api/nodes/enroll`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, nodeId, publicKey: publicKeyBase64 }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    console.error(`Verbindung fehlgeschlagen. Die verschlüsselte Geräteidentität bleibt unter ${keyPath}; falls der Server den Code bereits verbraucht hat, ist ein neuer Pairing-Code nötig.`);
    return 1;
  }
  const result = await response.json().catch(() => ({})) as { error?: string; status?: string };
  if (!response.ok) {
    await rm(keyPath, { force: true });
    await rm(profilePath, { force: true });
    console.error(result.error ?? `Pairing fehlgeschlagen (${response.status}).`);
    return 1;
  }
  joined = { nodeId, passphrase };
  console.log(`Node registriert (${stage}), Status: ${result.status ?? "paired"}.`);
  console.log(`Geräte-ID: ${nodeId}`);
  console.log(`Verschlüsselte Geräteidentität gespeichert: ${keyPath}`);
  return 0;
}

/**
 * Stores the long-lived Claude subscription token (from `claude setup-token`) for this node, encrypted with the node's
 * passphrase like its key (L3). The token is asked for hidden and never printed or sent to the platform.
 */
export async function storeCoderToken(nodeId: string): Promise<number> {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(nodeId)) {
    console.error("Node-ID ungültig. Verwende die Geräte-ID aus `pnpm ugur node pair`.");
    return 1;
  }
  const directory = join(homedir(), ".ugur", "nodes");
  const keyPath = join(directory, `${nodeId}.key`);
  const passphrase = await askHidden("Geräte-Schlüssel-Passphrase: ");
  if (!passphrase) { console.error("Ein interaktives Terminal ist erforderlich."); return 1; }
  try {
    decryptPrivateKey(JSON.parse(await readFile(keyPath, "utf8")) as EncryptedKey, passphrase);
  } catch {
    console.error("Passphrase passt nicht zu diesem Node.");
    return 1;
  }
  // The token is one long line that terminals wrap. Reading it from the clipboard keeps all its parts; a typed
  // line would end at the first break (the cause of a cut token).
  console.log("Kopiere in der Ausgabe von `claude setup-token` den ganzen Token (bei Umbruch alle Zeilen, Text drumherum stört nicht).");
  await askHidden("Danach hier Enter drücken: ");
  const token = extractClaudeToken(readClipboard() ?? "");
  if (!token) {
    console.error("In der Zwischenablage steht kein vollständiger Claude-Token (sk-ant-oat01-…). Bitte erneut kopieren. Abgebrochen.");
    return 1;
  }
  console.log(`Gefunden: ${token.slice(0, 14)}… (${token.length} Zeichen). Prüfe ihn im Coder-Container …`);
  // Only a token that works is stored: a cut or expired one fails here, not in the middle of a ticket.
  const check = await checkCoderToken(token, (line) => console.log(line));
  if (!check.ok) {
    console.error(`Claude Code nimmt den Token nicht an, nichts gespeichert: ${check.output.slice(-200)}`);
    return 1;
  }
  const tokenPath = join(directory, `${nodeId}.claude.json`);
  // A stored token is read-only for this account (Windows ACL, POSIX 0600 after write); replacing it needs the
  // right to delete first. Only this one file is touched.
  if (existsSync(tokenPath)) {
    if (platform() === "win32") {
      const owner = restrictWindowsDirectory(directory);
      if (owner) {
        try { execFileSync(WINDOWS_ICACLS, [tokenPath, "/grant:r", `*${owner}:F`], { timeout: 2_000, stdio: "ignore" }); } catch { /* rm reports it */ }
      }
    } else {
      await chmod(tokenPath, 0o600);
    }
    await rm(tokenPath, { force: true });
  }
  await writeFile(tokenPath, encryptPrivateKey(token.trim(), passphrase), { mode: 0o600 });
  if (platform() !== "win32") await chmod(tokenPath, 0o600);
  const sid = platform() === "win32" ? restrictWindowsDirectory(directory) : null;
  if (sid && !restrictWindowsKeyFile(tokenPath, sid)) {
    await rm(tokenPath, { force: true });
    console.error("Die Token-Datei ließ sich nicht auf dieses Windows-Konto beschränken. Abgebrochen.");
    return 1;
  }
  console.log("Token funktioniert und ist verschlüsselt gespeichert. Leere jetzt die Zwischenablage; beim nächsten `node connect` meldet der Node Claude Code als Entwickler.");
  return 0;
}

/**
 * The Claude token in a copied text: the line that starts it plus the following lines that are only token characters
 * (a terminal's wrap), joined. Null without a complete token.
 */
export function extractClaudeToken(text: string): string | null {
  const lines = text.replace(/\r/g, "").split("\n");
  const start = lines.findIndex((line) => /sk-ant-oat\d{2}-/.test(line));
  if (start < 0) return null;
  let token = (lines[start] ?? "").slice((lines[start] ?? "").search(/sk-ant-oat\d{2}-/)).trim();
  if (!/^[A-Za-z0-9_-]+$/.test(token)) token = token.match(/^[A-Za-z0-9_-]+/)?.[0] ?? "";
  for (const line of lines.slice(start + 1)) {
    const part = line.trim();
    if (!part || !/^[A-Za-z0-9_-]+$/.test(part)) break;
    token += part;
  }
  return /^sk-ant-oat\d{2}-[A-Za-z0-9_-]{80,}$/.test(token) ? token : null;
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

/** Tests the stored token on exactly the path a job uses: the coder container. Shows only its start and length. */
export async function testCoderToken(nodeId: string): Promise<number> {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(nodeId)) {
    console.error("Node-ID ungültig.");
    return 1;
  }
  const directory = join(homedir(), ".ugur", "nodes");
  const passphrase = await askHidden("Geräte-Schlüssel-Passphrase: ");
  if (!passphrase) { console.error("Ein interaktives Terminal ist erforderlich."); return 1; }
  let token: string;
  try {
    token = decryptPrivateKey(JSON.parse(await readFile(join(directory, `${nodeId}.claude.json`), "utf8")) as EncryptedKey, passphrase);
  } catch {
    console.error("Kein Token gespeichert oder die Passphrase passt nicht.");
    return 1;
  }
  console.log(`Gespeicherter Token: ${token.slice(0, 14)}… (${token.length} Zeichen)`);
  const result = await checkCoderToken(token, (line) => console.log(line));
  console.log(result.ok ? "Claude Code antwortet: Der Token funktioniert." : `Claude Code meldet: ${result.output}`);
  return result.ok ? 0 : 1;
}

interface EncryptedKey {
  version: 1;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

function encryptPrivateKey(privatePem: string, passphrase: string): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(privatePem, "utf8"), cipher.final()]);
  return JSON.stringify({ version: 1, salt: salt.toString("base64url"), iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), ciphertext: ciphertext.toString("base64url") } satisfies EncryptedKey);
}

function decryptPrivateKey(encrypted: EncryptedKey, passphrase: string): string {
  const key = scryptSync(passphrase, Buffer.from(encrypted.salt, "base64url"), 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encrypted.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(encrypted.tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted.ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

function restrictWindowsDirectory(directory: string): string | null {
  try {
    const identity = execFileSync(WINDOWS_WHOAMI, ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", timeout: 2_000, stdio: ["ignore", "pipe", "ignore"] });
    const sid = identity.match(/S-1-[0-9-]+/)?.[0];
    if (!sid) return null;
    execFileSync(WINDOWS_ICACLS, [directory, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`], { timeout: 2_000, stdio: "ignore" });
    return sid;
  } catch {
    return null;
  }
}

function restrictWindowsKeyFile(keyPath: string, sid: string): boolean {
  try {
    execFileSync(WINDOWS_ICACLS, [keyPath, "/inheritance:r", "/grant:r", `*${sid}:R`], { timeout: 2_000, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** A bounded, read-only inventory. This never contacts the control plane or reads credentials. */
export async function inspectNode(): Promise<number> {
  console.log(JSON.stringify(await snapshotNode(), null, 2));
  return 0;
}

async function snapshotNode() {
  const dockerSecurity = readDockerSecurity();
  const [ollama, lmStudio] = await Promise.all([
    readModels("Ollama", "http://127.0.0.1:11434/api/tags", (body) =>
      Array.isArray(body.models) ? body.models.map((item) => stringField(item, "name")) : []),
    readModels("LM Studio", "http://127.0.0.1:1234/v1/models", (body) =>
      Array.isArray(body.data) ? body.data.map((item) => stringField(item, "id")) : []),
  ]);
  const gpus = readGpuNames();
  const services = [ollama, lmStudio].filter((value): value is LocalModelService => value !== null);
  const output = {
    status: "local-only inventory",
    host: { platform: platform(), architecture: process.arch, logicalCpus: cpus().length, memoryBytes: totalmem(), freeMemoryBytes: freemem() },
    containers: dockerSecurity === null ? { available: false } : {
      available: true,
      rootless: dockerSecurity.some((value) => value.toLowerCase().includes("rootless")),
    },
    gpus,
    localModelServices: services,
    security: [
      "This command is read-only and does not enroll this machine.",
      "Only fixed loopback endpoints are queried; provider credentials and model payloads are never read.",
    ],
  };
  return output;
}

/** Windows' own tools by full path: a whoami from Git or MSYS on the PATH takes no /user. */
const WINDOWS_WHOAMI = "C:/Windows/System32/whoami.exe";
const WINDOWS_ICACLS = "C:/Windows/System32/icacls.exe";

let stopping = false;
let activeSocket: WebSocket | null = null;
/** One job at a time; a second one is refused, not queued. */
let busy = false;

/** Close code of the platform when another connection of the same node took over (NodeSession). */
export const REPLACED_CLOSE_CODE = 4001;

/**
 * Results that could not be sent because the connection was gone when the job ended. They go out with the next
 * connection, so a reconnect in the middle of a job does not lose the work (the platform accepts a result by its
 * job id, not by the connection). Only the newest few are kept.
 */
export class ResultOutbox {
  private readonly waiting: string[] = [];
  private readonly limit: number;
  // No parameter property: the CLI runs with Node's type stripping, which does not support them.
  constructor(limit = 5) {
    this.limit = limit;
  }
  add(message: string): void {
    this.waiting.push(message);
    while (this.waiting.length > this.limit) this.waiting.shift();
  }
  /** Sends what waits; a message stays when sending fails. Returns how many went out. */
  flush(send: (message: string) => boolean): number {
    let sent = 0;
    while (this.waiting.length) {
      if (!send(this.waiting[0]!)) break;
      this.waiting.shift();
      sent += 1;
    }
    return sent;
  }
  get size(): number {
    return this.waiting.length;
  }
}

const outbox = new ResultOutbox();
/** The implementation this process works on; reported with every heartbeat, so the platform notices a lost job at once. */
let currentJob: string | null = null;
/** Only an authenticated connection may carry results. */
let ready = false;
/** The connected API stores the coder's transcript (ADR 0049); announced with "authenticated". */
let streamsTranscript = false;

function sendWaitingResults(): void {
  const sent = outbox.flush((message) => {
    if (!ready || activeSocket?.readyState !== WebSocket.OPEN) return false;
    try { activeSocket.send(message); return true; } catch { return false; }
  });
  if (!sent && outbox.size) console.log(`Verbindung getrennt: ${outbox.size} Ergebnis(se) warten auf die nächste Verbindung.`);
}

/** Whether the process that wrote a lock file is still alive. */
export function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}

/**
 * Runs the node connection: presence and capabilities, and since L1 check jobs. A job runs only package-manager steps
 * of the contract in a fresh container (node-job.ts); there is no shell command and no other message that acts.
 */
export async function connectNode(stage: Stage, nodeId: string): Promise<number> {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(nodeId)) {
    console.error("Node-ID ungültig. Verwende die Geräte-ID aus `pnpm ugur node pair`.");
    return 1;
  }
  const directory = join(homedir(), ".ugur", "nodes");
  const profilePath = join(directory, `${nodeId}.json`);
  const keyPath = join(directory, `${nodeId}.key`);
  let profile: { version?: number; nodeId?: string; stage?: Stage };
  try { profile = JSON.parse(await readFile(profilePath, "utf8")) as typeof profile; }
  catch { console.error("Lokales Node-Profil nicht gefunden. Pairing erneut ausführen."); return 1; }
  if (profile.version !== 1 || profile.nodeId !== nodeId || profile.stage !== stage) {
    console.error("Die Node-ID gehört nicht zu diesem Environment.");
    return 1;
  }
  // One process per node on this machine: two would take the connection from each other, and a job's result is lost.
  const lockPath = join(directory, `${nodeId}.lock`);
  const holder = Number(await readFile(lockPath, "utf8").catch(() => ""));
  if (holder !== process.pid && processAlive(holder)) {
    console.error(`Dieser Node ist auf diesem Rechner schon verbunden (Prozess ${holder}). Beende ihn dort mit Ctrl+C, bevor du ihn erneut startest.`);
    return 1;
  }
  // Right after `node join` the passphrase was just set in this process; otherwise it is asked hidden.
  const passphrase = joined?.nodeId === nodeId ? joined.passphrase : await askHidden("Geräte-Schlüssel-Passphrase: ");
  joined = null;
  if (!passphrase) { console.error("Ein interaktives Terminal ist erforderlich."); return 1; }
  let privatePem: string;
  try {
    const encrypted = JSON.parse(await readFile(keyPath, "utf8")) as EncryptedKey;
    privatePem = decryptPrivateKey(encrypted, passphrase);
  } catch {
    console.error("Geräteschlüssel konnte nicht entschlüsselt werden.");
    return 1;
  }
  const privateKey = createPrivateKey(privatePem);
  let coderToken: string | null = null;
  try {
    coderToken = decryptPrivateKey(JSON.parse(await readFile(join(directory, `${nodeId}.claude.json`), "utf8")) as EncryptedKey, passphrase);
  } catch {
    // No token stored: the node only checks, it does not implement.
  }
  stopping = false;
  await writeFile(lockPath, String(process.pid), { mode: 0o600 });
  process.once("exit", () => { try { rmSync(lockPath, { force: true }); } catch { /* nothing to clean up */ } });
  process.once("SIGINT", () => { stopping = true; activeSocket?.close(1000, "node stopping"); });
  console.log(`Node ${nodeId} verbindet sich mit ${stage}. Er meldet Status und Fähigkeiten und führt Prüfaufträge (install, check, test …) nur im Container aus. Mit Ctrl+C beenden.`);
  let attempt = 0;
  while (!stopping) {
    await connectOnce(stage, nodeId, privateKey, coderToken).catch(() => undefined);
    if (stopping) break;
    const backoff = Math.min(30_000, 1_000 * 2 ** Math.min(attempt++, 5)) + Math.floor(Math.random() * 1_000);
    await new Promise((resolve) => setTimeout(resolve, backoff));
  }
  return 0;
}

function connectOnce(stage: Stage, nodeId: string, privateKey: ReturnType<typeof createPrivateKey>, coderToken: string | null): Promise<void> {
  return new Promise((resolve) => {
    const origin = API_ORIGINS[stage].replace(/^https:/, "wss:");
    const socket = new WebSocket(`${origin}/api/nodes/connect?nodeId=${encodeURIComponent(nodeId)}`);
    activeSocket = socket;
    let authenticated = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    socket.addEventListener("open", () => console.log("WebSocket verbunden; Geräte-Challenge wird geprüft."), { once: true });
    socket.addEventListener("message", async (event) => {
      if (typeof event.data !== "string") return;
      let message: { type?: string; challenge?: string };
      try { message = JSON.parse(event.data) as typeof message; } catch { socket.close(1008, "invalid message"); return; }
      if (!authenticated && message.type === "challenge" && message.challenge && /^[A-Za-z0-9_-]{40,64}$/.test(message.challenge)) {
        const payload = Buffer.from(`ugur-node-v1:${nodeId}:${message.challenge}`);
        const signature = sign(null, payload, privateKey).toString("base64url");
        socket.send(JSON.stringify({ type: "authenticate", signature }));
        return;
      }
      if (!authenticated && message.type === "authenticated") {
        authenticated = true;
        // Older APIs close the socket on messages they do not know; the transcript only goes to one that asks for it.
        streamsTranscript = Array.isArray((message as { features?: unknown }).features) && ((message as { features: unknown[] }).features).includes("transcript");
        ready = true;
        console.log("Node ist online.");
        sendWaitingResults();
        const send = async () => {
          if (socket.readyState !== WebSocket.OPEN) return;
          const snapshot = await snapshotNode();
          socket.send(JSON.stringify({ type: "heartbeat", job: currentJob, capabilities: { host: snapshot.host, containers: snapshot.containers, gpus: snapshot.gpus.slice(0, 16), localModelServices: snapshot.localModelServices.map((service) => ({ name: service.name, models: service.models.slice(0, 25) })), coders: coderToken && snapshot.containers.available ? ["claude"] : [] } }));
        };
        await send();
        // Every 4 minutes: the session ends after 12 minutes without one (NodeSession). Fewer wake-ups, fewer writes.
        heartbeat = setInterval(() => { void send(); }, 4 * 60_000);
        return;
      }
      if (authenticated && message.type === "implement") {
        const job = (message as { job?: unknown }).job;
        const id = job && typeof job === "object" && typeof (job as { id?: unknown }).id === "string" ? (job as { id: string }).id : "";
        // Through the outbox: the connection that brought the job may be gone when the work is done.
        const reply = (result: unknown) => { outbox.add(JSON.stringify({ type: "implement_result", result })); sendWaitingResults(); };
        const refuse = (summary: string) => reply({ id, ok: false, summary, files: [], verify: { state: "no_check", steps: [] }, durationMs: 0 });
        if (!validImplementJob(job)) return refuse("Auftrag entspricht nicht dem Vertrag (implement, Version 1).");
        if (!coderToken) return refuse("Auf diesem Node ist kein Claude-Token hinterlegt (pnpm ugur node coder-token).");
        if (busy) return refuse("Der Node bearbeitet schon einen Auftrag.");
        busy = true;
        currentJob = id;
        const phase = (name: string) => {
          if (ready && activeSocket?.readyState === WebSocket.OPEN) activeSocket.send(JSON.stringify({ type: "job_progress", id, phase: name }));
        };
        const relay = streamsTranscript
          ? transcriptRelay(id, (text) => { if (ready && activeSocket?.readyState === WebSocket.OPEN) activeSocket.send(text); })
          : undefined;
        void runImplement(API_ORIGINS[stage], job, coderToken, (line) => console.log(line), phase, relay)
          .then((result) => { relay?.flush(); reply(result); })
          .finally(() => { busy = false; currentJob = null; });
        return;
      }
      if (authenticated && message.type === "job") {
        const job = (message as { job?: unknown }).job;
        const id = job && typeof job === "object" && typeof (job as { id?: unknown }).id === "string" ? (job as { id: string }).id : "";
        const reply = (result: unknown) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "job_result", result })); };
        if (!validJob(job)) {
          reply({ id, ok: false, failedAt: "source", steps: [{ name: "source", command: "Vertrag", exitCode: 1, durationMs: 0, output: "Auftrag entspricht nicht dem Vertrag (Version 1).", truncated: false }], durationMs: 0 });
          return;
        }
        if (busy) {
          reply({ id, ok: false, failedAt: "source", steps: [{ name: "source", command: "Auftrag", exitCode: 1, durationMs: 0, output: "Der Node bearbeitet schon einen Auftrag.", truncated: false }], durationMs: 0 });
          return;
        }
        busy = true;
        void runJob(API_ORIGINS[stage], job, (line) => console.log(line))
          .then(reply)
          .finally(() => { busy = false; });
        return;
      }
      // There is no other operation: no shell, no free command.
      if (message.type === "revoked") socket.close(1008, "revoked");
      else if (message.type !== "heartbeat_ack") socket.close(1008, "unsupported message");
    });
    socket.addEventListener("close", (event) => {
      if (heartbeat) clearInterval(heartbeat);
      if (activeSocket === socket) {
        activeSocket = null;
        ready = false;
        // Another connection of this node took over: reconnecting would only take it back and forth.
        if (event.code === REPLACED_CLOSE_CODE) {
          stopping = true;
          console.error("Eine andere Verbindung dieses Nodes hat übernommen (zweiter Prozess oder zweiter Rechner mit demselben Schlüssel). Dieser Prozess beendet sich.");
        }
      }
      resolve();
    }, { once: true });
    socket.addEventListener("error", () => socket.close(), { once: true });
  });
}

function readDockerSecurity(): string[] | null {
  try {
    const output = execFileSync("docker", ["info", "--format", "{{json .SecurityOptions}}"], { encoding: "utf8", timeout: 2_000, stdio: ["ignore", "pipe", "ignore"] });
    const parsed: unknown = JSON.parse(output.trim());
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : null;
  } catch {
    return null;
  }
}

function readGpuNames(): string[] {
  try {
    return execFileSync("nvidia-smi", ["--query-gpu=name", "--format=csv,noheader"], { encoding: "utf8", timeout: 2_000, stdio: ["ignore", "pipe", "ignore"] })
      .split(/\r?\n/).map((name) => name.trim()).filter(Boolean).slice(0, 16);
  } catch {
    return [];
  }
}

async function readModels(name: string, url: string, extract: (body: Record<string, unknown>) => string[]): Promise<LocalModelService | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 800);
  try {
    const response = await fetch(url, { signal: controller.signal, redirect: "error", headers: { accept: "application/json" } });
    if (!response.ok) return null;
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > 256_000) return null;
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256_000) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const models = extract(body as Record<string, unknown>).filter(Boolean).slice(0, 100);
    return { name, models };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function stringField(value: unknown, field: string): string {
  if (!value || typeof value !== "object") return "";
  const fieldValue = (value as Record<string, unknown>)[field];
  return typeof fieldValue === "string" ? fieldValue.slice(0, 160) : "";
}
