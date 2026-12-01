import { execFileSync, spawn } from "node:child_process";
import { createPrivateKey, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { rmSync } from "node:fs";
import { chmod, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { cpus, freemem, homedir, hostname, platform, totalmem } from "node:os";
import { join } from "node:path";
import { agentOutdated, restartHint } from "../lib/agent-code.ts";
import { DockerWatch } from "../lib/docker.ts";
import { pairedNodeIds } from "../lib/machine-setup.ts";
import { askHidden } from "../lib/prompt.ts";
import { scanClis } from "../coders/inventory.ts";
import type { CoderId } from "../coders/port.ts";
import { CODERS } from "../coders/registry.ts";
import { CoderVault, decryptSecret, type EncryptedKey, encryptSecret, processAlive, restrictWindowsDirectory, restrictWindowsKeyFile } from "../coders/vault.ts";
import { transcriptRelay } from "./coder-relay.ts";
import { offerSignIn } from "./node-coder.ts";
import { runAsk, runImplement, validAskJob, validImplementJob } from "./node-implement.ts";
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
export async function joinNode(stage: Stage, code: string | undefined, portalOverride?: string, replace = false): Promise<number> {
  let browser: { portal: string } | undefined;
  if (!code) {
    const portal = portalOrigin(stage, portalOverride);
    if (!portal) {
      console.error("--portal muss eine https-Adresse sein, oder http://localhost für ein Portal auf dieser Maschine.");
      return 1;
    }
    browser = { portal };
  }
  const paired = await pairNode(stage, code, browser, replace);
  if (paired !== 0 || !joined) return paired || 1;
  // Before it connects: a workplace without a coding CLI takes no ticket, and nothing else would lead there.
  await offerSignIn(stage, joined.nodeId, joined.passphrase);
  console.log("");
  return connectNode(stage, joined.nodeId);
}

/** The machine's one node of a stage, so nobody has to look up its id; null (with the reason said) otherwise. */
export async function localNode(stage: Stage): Promise<string | null> {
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
    console.error(`Auf diesem Rechner ist kein Node für ${stage} gekoppelt. Koppeln: pnpm ugur node join --stage ${stage}`);
    return null;
  }
  if (ids.length > 1) {
    console.error(`Dieser Rechner ist für ${stage} mehrfach gekoppelt. Ein Rechner ist ein Arbeitsplatz: Entferne die überzähligen im Office unter Einstellungen → Rechner. Bis dahin mit der ID arbeiten: ${ids.map((id) => `pnpm ugur node connect ${id} --stage ${stage}`).join(" | ")}`);
    return null;
  }
  return ids[0]!;
}

/** Connects the machine's one node of this stage. */
export async function startNode(stage: Stage): Promise<number> {
  const nodeId = await localNode(stage);
  return nodeId ? connectNode(stage, nodeId) : 1;
}

/**
 * Why this computer may not be paired now, or null. One computer is one workplace: a second identity would show the
 * same machine twice in the Office and let it take two tickets at once. `--replace` is for a workplace that was removed
 * in the Office; it needs the old agent stopped.
 */
export function pairingRefusal(stage: Stage, existing: readonly string[], replace: boolean, running: (nodeId: string) => boolean): string | null {
  if (!existing.length) return null;
  if (!replace) {
    return [
      `Dieser Rechner ist für ${stage} schon gekoppelt (${existing.join(", ")}). Ein Rechner ist ein Arbeitsplatz.`,
      `Wieder verbinden: pnpm ugur node start --stage ${stage}`,
      "Einen anderen Computer koppelst du mit demselben Befehl auf jenem Computer.",
      `Wurde der Arbeitsplatz im Office entfernt: pnpm ugur node join --stage ${stage} --replace`,
    ].join("\n");
  }
  const live = existing.filter(running);
  return live.length ? `Der Agent dieses Rechners läuft noch (${live.join(", ")}). Beende ihn dort mit Ctrl+C, dann noch einmal.` : null;
}

/** Whether the agent of one of this machine's identities runs right now (its lock names a living process). */
async function agentRuns(directory: string, nodeId: string): Promise<boolean> {
  const holder = Number(await readFile(join(directory, `${nodeId}.lock`), "utf8").catch(() => ""));
  return holder !== process.pid && processAlive(holder);
}

export async function pairNode(stage: Stage, given?: string, browser?: { portal: string }, replace = false): Promise<number> {
  const nodes = join(homedir(), ".ugur", "nodes");
  const existing = pairedNodeIds(stage);
  const alive = new Set<string>();
  for (const id of existing) if (await agentRuns(nodes, id)) alive.add(id);
  const refusal = pairingRefusal(stage, existing, replace, (id) => alive.has(id));
  if (refusal) {
    console.error(refusal);
    return 1;
  }
  /** The identities this pairing replaces: gone from this machine once the new one stands. */
  const forget = async () => {
    for (const id of existing) for (const ending of ["json", "key", "lock", "claude.json", "codex.json", "copilot.json"]) await rm(join(nodes, `${id}.${ending}`), { force: true });
  };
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
  await writeFile(keyPath, encryptSecret(privateKey.export({ type: "pkcs8", format: "pem" }).toString(), passphrase), { flag: "wx", mode: 0o600 });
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
    await forget();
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
  await forget();
  console.log(`Node registriert (${stage}), Status: ${result.status ?? "paired"}.`);
  console.log(`Geräte-ID: ${nodeId}`);
  console.log(`Verschlüsselte Geräteidentität gespeichert: ${keyPath}`);
  return 0;
}

/** A bounded, read-only inventory. This never contacts the control plane or reads credentials. */
export async function inspectNode(): Promise<number> {
  console.log(JSON.stringify(await snapshotNode(), null, 2));
  return 0;
}

/** One for the process, so a reconnect keeps what is known. */
const docker = new DockerWatch();

async function snapshotNode() {
  // During a job the machine is busy with it: what was known before counts.
  const containers = busy ? docker.current : await docker.look();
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
    // The name tells two computers apart in the Office, and shows there when one computer was paired twice.
    host: { name: hostname(), platform: platform(), architecture: process.arch, logicalCpus: cpus().length, memoryBytes: totalmem(), freeMemoryBytes: freemem() },
    containers: containers.available ? { available: true, rootless: containers.rootless } : { available: false },
    gpus,
    localModelServices: services,
    clis: scanClis(),
    security: [
      "This command is read-only and does not enroll this machine.",
      "Only fixed loopback endpoints are queried; provider credentials and model payloads are never read.",
    ],
  };
  return output;
}

let stopping = false;
let activeSocket: WebSocket | null = null;
/** One job at a time; a second one is refused, not queued. */
let busy = false;

/**
 * What the owner reads when the agent starts: whether this machine will take tickets, and the one command that is
 * missing when it will not. A connected machine without Docker or without a sign-in looks fine in the terminal otherwise.
 */
export function workplaceReport(stage: Stage, containers: boolean, signedIn: readonly CoderId[]): string[] {
  const lines: string[] = [];
  if (!containers) lines.push("Docker läuft nicht: Dieser Rechner nimmt kein Ticket. Starte Docker Desktop; der Agent meldet es von selbst.");
  if (!signedIn.length) lines.push(`Kein Coding-CLI angemeldet: Dieser Rechner nimmt kein Ticket. In einem zweiten Terminal: pnpm ugur node coder login --stage ${stage}`);
  else lines.push(`Programmiert mit deinem Abo: ${signedIn.map((coder) => CODERS[coder].label).join(", ")}.`);
  if (containers && signedIn.length) lines.push("Arbeitsbereit: Tickets kommen von selbst, sobald ein Projekt sie auf deinen Rechnern umsetzt.");
  return lines;
}

/** How often the agent looks whether a sign-in or Docker changed, so the Office does not wait for the next heartbeat. */
const WATCH_MS = 20_000;

/**
 * What this agent takes beyond check jobs. Sent with every heartbeat: the platform sends a kind only to an agent that
 * names it, because an agent closes its connection on a message it does not know (apps/api/src/nodes/port.ts).
 */
export const NODE_JOBS = ["implement", "ask"] as const;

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
    privatePem = decryptSecret(encrypted, passphrase);
  } catch {
    console.error("Geräteschlüssel konnte nicht entschlüsselt werden.");
    return 1;
  }
  const privateKey = createPrivateKey(privatePem);
  const vault = new CoderVault(nodeId, passphrase);
  await vault.recover();
  const clis = scanClis();
  stopping = false;
  await writeFile(lockPath, String(process.pid), { mode: 0o600 });
  process.once("exit", () => { try { rmSync(lockPath, { force: true }); } catch { /* nothing to clean up */ } });
  process.once("SIGINT", () => { stopping = true; activeSocket?.close(1000, "node stopping"); });
  console.log(`Node ${nodeId} verbindet sich mit ${stage}. Er meldet Status und Fähigkeiten und führt Prüfaufträge (install, check, test …) nur im Container aus. Mit Ctrl+C beenden.`);
  let attempt = 0;
  while (!stopping) {
    await connectOnce(stage, nodeId, privateKey, vault, clis).catch(() => undefined);
    if (stopping) break;
    const backoff = Math.min(30_000, 1_000 * 2 ** Math.min(attempt++, 5)) + Math.floor(Math.random() * 1_000);
    await new Promise((resolve) => setTimeout(resolve, backoff));
  }
  return 0;
}

/** Said once per start, not after every reconnect. */
let reported = false;
let outdatedSaid = false;
/** When this process loaded its code. */
const STARTED_AT = Date.now();

function connectOnce(stage: Stage, nodeId: string, privateKey: ReturnType<typeof createPrivateKey>, vault: CoderVault, clis: ReturnType<typeof scanClis>): Promise<void> {
  return new Promise((resolve) => {
    const origin = API_ORIGINS[stage].replace(/^https:/, "wss:");
    const socket = new WebSocket(`${origin}/api/nodes/connect?nodeId=${encodeURIComponent(nodeId)}`);
    activeSocket = socket;
    let authenticated = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let watch: ReturnType<typeof setInterval> | undefined;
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
          // Asking the machine takes a moment; the connection may be gone by now.
          if (socket.readyState !== WebSocket.OPEN) return;
          socket.send(JSON.stringify({ type: "heartbeat", job: currentJob, capabilities: { host: snapshot.host, containers: snapshot.containers, gpus: snapshot.gpus.slice(0, 16), localModelServices: snapshot.localModelServices.map((service) => ({ name: service.name, models: service.models.slice(0, 25) })), coders: snapshot.containers.available ? vault.available() : [], jobs: NODE_JOBS, clis: clis.filter((cli) => cli.installed).map(({ id, desktopLogin }) => ({ id, desktopLogin })) } }));
        };
        await send();
        // Every 4 minutes: the session ends after 12 minutes without one (NodeSession). Fewer wake-ups, fewer writes.
        heartbeat = setInterval(() => { void send(); }, 4 * 60_000);
        // In between only when something the Office shows changed: a new sign-in (a file appears) or Docker. A running
        // Docker is asked every third look (it costs a process), a missing one every time. Never during a job.
        let known = `${vault.available().join(",")}|${docker.current.available}`;
        if (!reported) {
          reported = true;
          for (const line of workplaceReport(stage, docker.current.available, vault.available())) console.log(line);
        }
        let looks = 0;
        const look = async () => {
          if (busy) return;
          looks += 1;
          if (looks % 3 === 0 || !docker.current.available) await docker.look();
          if (!outdatedSaid && agentOutdated(STARTED_AT)) {
            outdatedSaid = true;
            console.log(`Der Code dieses Checkouts ist neuer als dieser Agent. ${restartHint(stage)}`);
          }
          const now = `${vault.available().join(",")}|${docker.current.available}`;
          if (now === known) return;
          known = now;
          for (const line of workplaceReport(stage, docker.current.available, vault.available())) console.log(line);
          await send();
        };
        watch = setInterval(() => { void look(); }, WATCH_MS);
        return;
      }
      if (authenticated && message.type === "implement") {
        const job = (message as { job?: unknown }).job;
        const id = job && typeof job === "object" && typeof (job as { id?: unknown }).id === "string" ? (job as { id: string }).id : "";
        // Through the outbox: the connection that brought the job may be gone when the work is done.
        const reply = (result: unknown) => { outbox.add(JSON.stringify({ type: "implement_result", result })); sendWaitingResults(); };
        const refuse = (summary: string) => reply({ id, ok: false, summary, files: [], verify: { state: "no_check", steps: [] }, durationMs: 0 });
        if (!validImplementJob(job)) return refuse("Auftrag entspricht nicht dem Vertrag (implement, Version 1).");
        if (busy) return refuse("Der Node bearbeitet schon einen Auftrag.");
        busy = true;
        currentJob = id;
        const phase = (name: string) => {
          if (ready && activeSocket?.readyState === WebSocket.OPEN) activeSocket.send(JSON.stringify({ type: "job_progress", id, phase: name }));
        };
        const relay = streamsTranscript
          ? transcriptRelay(id, (text) => { if (ready && activeSocket?.readyState === WebSocket.OPEN) activeSocket.send(text); })
          : undefined;
        void runImplement(API_ORIGINS[stage], job, (adapter) => vault.open(adapter), (line) => console.log(line), phase, relay)
          .then((result) => { relay?.flush(); reply(result); })
          .finally(() => { busy = false; currentJob = null; });
        return;
      }
      if (authenticated && message.type === "ask") {
        // A question in a conversation (ADR 0055): read and answer, in the same container as a ticket. One job at a time.
        const job = (message as { job?: unknown }).job;
        const id = job && typeof job === "object" && typeof (job as { id?: unknown }).id === "string" ? (job as { id: string }).id : "";
        const reply = (result: unknown) => { outbox.add(JSON.stringify({ type: "ask_result", result })); sendWaitingResults(); };
        const refuse = (text: string) => reply({ id, ok: false, text, discarded: 0, durationMs: 0 });
        if (!validAskJob(job)) return refuse("Auftrag entspricht nicht dem Vertrag (ask, Version 1).");
        if (busy) return refuse("Der Node bearbeitet schon einen Auftrag.");
        busy = true;
        currentJob = id;
        const phase = (name: string) => {
          if (ready && activeSocket?.readyState === WebSocket.OPEN) activeSocket.send(JSON.stringify({ type: "job_progress", id, phase: name }));
        };
        const relay = streamsTranscript
          ? transcriptRelay(id, (text) => { if (ready && activeSocket?.readyState === WebSocket.OPEN) activeSocket.send(text); })
          : undefined;
        void runAsk(API_ORIGINS[stage], job, (adapter) => vault.open(adapter), (line) => console.log(line), phase, relay)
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
      if (watch) clearInterval(watch);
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
