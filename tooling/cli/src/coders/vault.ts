import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";
import { processAlive } from "../lib/process-alive.ts";
import { CODERS, coderById } from "./registry.ts";
import { accountLabel, CODER_IDS, type CoderAccount, type CoderAdapter, type CoderId, credentialOf } from "./port.ts";

/** Where a node keeps its key, its profile and the sign-ins of its CLIs. */
export const NODES_DIRECTORY = join(homedir(), ".ugur", "nodes");
/** Windows' own tools by full path: a whoami from Git or MSYS on the PATH takes no /user. */
const WINDOWS_WHOAMI = "C:/Windows/System32/whoami.exe";
const WINDOWS_ICACLS = "C:/Windows/System32/icacls.exe";
const MAX_LOGIN_BYTES = 64 * 1024;

export interface EncryptedKey {
  version: 1;
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export function encryptSecret(secret: string, passphrase: string): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(passphrase, salt, 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return JSON.stringify({ version: 1, salt: salt.toString("base64url"), iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), ciphertext: ciphertext.toString("base64url") } satisfies EncryptedKey);
}

export function decryptSecret(encrypted: EncryptedKey, passphrase: string): string {
  const key = scryptSync(passphrase, Buffer.from(encrypted.salt, "base64url"), 32, { N: 32_768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encrypted.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(encrypted.tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted.ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

/** Limits a directory to this Windows account and returns its SID; null when that failed. */
export function restrictWindowsDirectory(directory: string): string | null {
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

export function restrictWindowsKeyFile(keyPath: string, sid: string): boolean {
  try {
    execFileSync(WINDOWS_ICACLS, [keyPath, "/inheritance:r", "/grant:r", `*${sid}:R`], { timeout: 2_000, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Deletes a file of this folder. On Windows its owner may only read a key, a profile or a sign-in, and deleting asks
 * for more than that, so the right comes first. False when the file is still there.
 */
export async function removeProtected(path: string): Promise<boolean> {
  if (!existsSync(path)) return true;
  if (platform() === "win32") {
    const sid = restrictWindowsDirectory(dirname(path));
    if (sid) {
      try { execFileSync(WINDOWS_ICACLS, [path, "/grant:r", `*${sid}:F`], { timeout: 2_000, stdio: "ignore" }); } catch { /* the removal reports it */ }
    }
  }
  await rm(path, { force: true }).catch(() => undefined);
  return !existsSync(path);
}

/** A CLI's sign-in for exactly one container run: the variables and mounts it needs, and what to do afterwards. */
export interface CoderSession {
  env: Record<string, string>;
  mounts: string[];
  /** The values that must not turn up in what leaves the machine. */
  secrets: string[];
  close(): Promise<void>;
}

/** One variable with the sign-in: the plan's, or the API key's own when the owner signed in with a key. */
export function envSession(adapter: CoderAdapter, credential: string): CoderSession {
  const own = adapter.credential.kind === "job" ? "" : adapter.credential.variable;
  const variable = adapter.apiKey && credentialOf(adapter, credential)?.mode === "api" ? adapter.apiKey.variable : own;
  return { env: { [variable]: credential }, mounts: [], secrets: [credential], close: async () => undefined };
}

/** A model on this machine: its name in the variables the CLI reads it from. Nothing in it is secret. */
export function localSession(adapter: CoderAdapter, model: string): CoderSession {
  const { credential } = adapter;
  const variables = credential.kind === "local" ? [credential.variable, ...credential.also] : [];
  return { env: Object.fromEntries(variables.map((name) => [name, model])), mounts: [], secrets: [], close: async () => undefined };
}

/** A container left this file, so it is read like a stranger's: a plain file of a sane size, never a link. */
async function readLogin(path: string): Promise<string | null> {
  try {
    const info = await lstat(path);
    return info.isFile() && info.size <= MAX_LOGIN_BYTES ? await readFile(path, "utf8") : null;
  } catch {
    return null;
  }
}

/**
 * The sign-ins of one node's plans (ADR 0052), each encrypted with the node's passphrase in its own file. They are
 * read when a job needs them, so a new sign-in counts without a restart. A plan with a model on this machine has no
 * secret; its file holds the name of the chosen model, kept the same way so that one list says what the node has.
 */
export class CoderVault {
  private readonly directory: string;
  private readonly nodeId: string;
  private readonly passphrase: string;

  // No parameter properties: the CLI runs with Node's type stripping, which does not support them.
  constructor(nodeId: string, passphrase: string, directory = NODES_DIRECTORY) {
    this.directory = directory;
    this.nodeId = nodeId;
    this.passphrase = passphrase;
  }

  private path(coder: CoderId): string {
    return join(this.directory, `${this.nodeId}.${coder}.json`);
  }

  private accountPath(coder: CoderId): string {
    return join(this.directory, `${this.nodeId}.${coder}.account.json`);
  }

  /**
   * Which account stands behind each stored sign-in (ADR 0057): the owner's name for it and whether it is a plan or an
   * API key. Plain text next to the encrypted sign-in, read without the passphrase. A sign-in from before has no such
   * file and counts as a plan.
   */
  accounts(): ({ coder: CoderId } & CoderAccount)[] {
    return this.available().map((coder) => {
      try {
        const { mode, label } = JSON.parse(readFileSync(this.accountPath(coder), "utf8")) as Partial<CoderAccount>;
        return { coder, mode: mode === "api" ? "api" : "subscription", label: accountLabel(label) };
      } catch {
        return { coder, mode: "subscription", label: accountLabel(null) };
      }
    });
  }

  async setAccount(coder: CoderId, account: CoderAccount): Promise<void> {
    await writeFile(this.accountPath(coder), JSON.stringify({ mode: account.mode, label: accountLabel(account.label) }), { mode: 0o600 });
  }

  /** The CLIs with a stored sign-in, without opening any. */
  available(): CoderId[] {
    return CODER_IDS.filter((coder) => existsSync(this.path(coder)));
  }

  /** The stored sign-in; null without one or with another passphrase. */
  async read(coder: CoderId): Promise<string | null> {
    try {
      return credentialOf(CODERS[coder], decryptSecret(JSON.parse(await readFile(this.path(coder), "utf8")) as EncryptedKey, this.passphrase))?.value ?? null;
    } catch {
      return null;
    }
  }

  /** Replaces the sign-in in one step, so a crash leaves the old or the new one. False when it could not be protected. */
  async write(coder: CoderId, credential: string): Promise<boolean> {
    const path = this.path(coder);
    const next = `${path}.${process.pid}.new`;
    const sid = platform() === "win32" ? restrictWindowsDirectory(this.directory) : null;
    if (platform() === "win32" && !sid) return false;
    await rm(next, { force: true });
    await writeFile(next, encryptSecret(credential, this.passphrase), { flag: "wx", mode: 0o600 });
    if (sid && existsSync(path)) {
      // A stored sign-in is read-only for this account; replacing it needs the right to delete first.
      try { execFileSync(WINDOWS_ICACLS, [path, "/grant:r", `*${sid}:F`], { timeout: 2_000, stdio: "ignore" }); } catch { /* rename reports it */ }
    }
    try {
      await rename(next, path);
    } catch {
      await rm(next, { force: true });
      return false;
    }
    if (sid && !restrictWindowsKeyFile(path, sid)) {
      await rm(path, { force: true });
      return false;
    }
    return true;
  }

  async remove(coder: CoderId): Promise<boolean> {
    const path = this.path(coder);
    if (!existsSync(path)) return false;
    const sid = platform() === "win32" ? restrictWindowsDirectory(this.directory) : null;
    if (sid) execFileSync(WINDOWS_ICACLS, [path, "/grant:r", `*${sid}:F`], { timeout: 2_000, stdio: "ignore" });
    await rm(path, { force: true });
    await rm(this.accountPath(coder), { force: true });
    return true;
  }

  /** An empty, private folder a container may write its login into; `store` takes what it left. */
  async stateFolder(coder: CoderId): Promise<string> {
    const folder = join(this.directory, `${this.nodeId}.${coder}.state-${process.pid}`);
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { mode: 0o700 });
    if (platform() !== "win32") await chmod(folder, 0o700);
    return folder;
  }

  /** Opens a sign-in for one run; null when none is stored. */
  async open(adapter: CoderAdapter): Promise<CoderSession | null> {
    // A job's own key is no sign-in of this vault (node-implement.ts, jobSession).
    if (adapter.credential.kind === "job") return null;
    // A renewal the last run could not store comes first; jobs run one at a time, so no folder of ours is in use.
    if (adapter.credential.kind === "file") await this.recover();
    const stored = await this.read(adapter.id);
    if (!stored) return null;
    const { credential } = adapter;
    if (credential.kind === "env") return envSession(adapter, stored);
    if (credential.kind === "local") return localSession(adapter, stored);
    const folder = await this.stateFolder(adapter.id);
    await writeFile(join(folder, credential.file), stored, { mode: 0o600 });
    return {
      env: { [credential.variable]: credential.directory },
      mounts: ["--mount", `type=bind,source=${folder},target=${credential.directory}`],
      secrets: stored.match(/[A-Za-z0-9._~+/-]{40,}/g) ?? [],
      close: () => this.settle(adapter, folder, stored),
    };
  }

  /** After a run: keeps a renewed login, then removes the folder with everything else the container left in it. */
  private async settle(adapter: CoderAdapter, folder: string, stored: string): Promise<void> {
    const { credential } = adapter;
    if (credential.kind !== "file") return;
    const left = await readLogin(join(folder, credential.file));
    const renewed = left ? credential.refreshed(stored, left) : null;
    // A renewal that could not be stored stays in its folder for recover(): the old login may no longer count.
    if (renewed && !(await this.write(adapter.id, renewed).catch(() => false))) return;
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }

  /** Takes over logins a crashed process left open, so a renewal in its last run is not lost. */
  async recover(): Promise<void> {
    for (const name of await readdir(this.directory).catch(() => [] as string[])) {
      const match = name.startsWith(`${this.nodeId}.`) ? name.slice(this.nodeId.length).match(/^\.([a-z]+)\.state-(\d+)$/) : null;
      const adapter = match ? coderById(match[1]) : null;
      if (!match || !adapter || (Number(match[2]) !== process.pid && processAlive(Number(match[2])))) continue;
      const stored = await this.read(adapter.id);
      const folder = join(this.directory, name);
      if (stored) await this.settle(adapter, folder, stored);
      else await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}
