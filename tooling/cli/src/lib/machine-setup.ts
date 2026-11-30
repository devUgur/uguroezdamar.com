import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { run } from "./exec.ts";
import type { Stage } from "./stages.ts";

/**
 * Building blocks of `pnpm ugur setup`: what a machine needs, how to read the identity of each login, and how to
 * install what is missing. Pure functions come first so tests can cover them without touching the machine.
 */

/** Infisical CLI with named profiles and `.infisical.yaml` (ADR 0022). */
export const MIN_INFISICAL_VERSION = [0, 43, 145] as const;
export const MIN_NODE_MAJOR = 24;

/** `text` contains a version at least as new as `minimum`. */
export function versionAtLeast(text: string, minimum: readonly number[]): boolean {
  const found = text.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  if (!found) return false;
  for (let index = 0; index < minimum.length; index += 1) {
    if (found[index]! > minimum[index]!) return true;
    if (found[index]! < minimum[index]!) return false;
  }
  return true;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;

/** The first mail address in a CLI's output, lower-cased; null when there is none. */
export function firstEmail(text: string): string | null {
  return text.match(EMAIL)?.[0].toLowerCase() ?? null;
}

/** Account and organization of the active Infisical profile, from `infisical profile current`. */
export function parseInfisicalProfile(text: string): { profile: string | null; email: string | null; organization: string | null } {
  const field = (name: string) => text.match(new RegExp(`^${name}:\\s*(.+?)\\s*$`, "m"))?.[1] ?? null;
  const organization = field("Organization")?.replace(/\s*\([0-9a-f-]{36}\)\s*$/i, "") ?? null;
  return { profile: field("Profile"), email: field("Email")?.toLowerCase() ?? null, organization };
}

/** The account mail from `neon me --output json`; null for output without one. */
export function parseNeonEmail(json: string): string | null {
  try {
    const data = JSON.parse(json) as Record<string, unknown>;
    const email = data.email ?? data.login;
    return typeof email === "string" && EMAIL.test(email) ? email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Owner of a GitHub remote URL (https or ssh form). */
export function githubOwner(remoteUrl: string): string | null {
  return remoteUrl.match(/github\.com[:/]([^/\s]+)\//i)?.[1] ?? null;
}

export interface Identity {
  service: string;
  /** Null when the service's CLI does not show a mail address. */
  email: string | null;
}

/**
 * Compares the logins of all services against the reference (the dedicated Infisical login, ADR 0022). A service
 * without a readable mail cannot be compared and is reported separately, never counted as a match.
 */
export function compareIdentities(reference: string | null, identities: Identity[]): { differing: Identity[]; unknown: Identity[] } {
  const unknown = identities.filter((identity) => !identity.email);
  const differing = reference ? identities.filter((identity) => identity.email && identity.email !== reference) : [];
  return { differing, unknown };
}

/** Paired nodes of this machine for a stage (`~/.ugur/nodes/<id>.json`). */
export function pairedNodeIds(stage: Stage, directory = join(homedir(), ".ugur", "nodes")): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((file) => /^[0-9a-f-]{36}\.json$/i.test(file))
    .flatMap((file) => {
      try {
        const profile = JSON.parse(readFileSync(join(directory, file), "utf8")) as { nodeId?: string; stage?: string };
        return profile.stage === stage && profile.nodeId ? [profile.nodeId] : [];
      } catch {
        return [];
      }
    });
}

/** A program that answers `--version`. */
export const hasTool = (command: string): boolean => run(command, ["--version"], { capture: true }).code === 0;

/**
 * Windows keeps the PATH of a started process fixed. After an installer ran, the new PATH is read from the system
 * and the user settings so the next command finds the tool without a new terminal.
 */
export function refreshPath(): void {
  if (process.platform !== "win32") return;
  const result = run(
    "powershell",
    ["-NoProfile", "-Command", "[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')"],
    { capture: true },
  );
  const value = result.stdout.trim();
  if (result.code !== 0 || !value) return;
  const key = Object.keys(process.env).find((name) => name.toLowerCase() === "path") ?? "Path";
  process.env[key] = value;
}

/** Installs or upgrades a package with winget (Windows only). The installer may show its own admin prompt. */
export function wingetEnsure(id: string): boolean {
  if (process.platform !== "win32" || !hasTool("winget")) return false;
  const flags = ["--id", id, "-e", "--accept-package-agreements", "--accept-source-agreements"];
  const done = run("winget", ["upgrade", ...flags]).code === 0 || run("winget", ["install", ...flags]).code === 0;
  refreshPath();
  return done;
}

export function npmInstallGlobal(packageName: string): boolean {
  const done = run("npm", ["install", "--global", packageName]).code === 0;
  refreshPath();
  return done;
}

export const dockerRunning = (): boolean => run("docker", ["info"], { capture: true }).code === 0;

const DOCKER_DESKTOP = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";

/** Starts Docker Desktop and waits until the daemon answers. False when it is missing or does not come up in time. */
export async function startDocker(timeoutMs = 180_000): Promise<boolean> {
  if (dockerRunning()) return true;
  const [command, args]: [string, string[]] | [null, never[]] =
    process.platform === "win32" && existsSync(DOCKER_DESKTOP)
      ? [DOCKER_DESKTOP, []]
      : process.platform === "darwin"
        ? ["open", ["-a", "Docker"]]
        : [null, []];
  if (!command) return false;
  try {
    const child = spawn(command, args, { stdio: "ignore", detached: true });
    child.once("error", () => undefined);
    child.unref();
  } catch {
    return false;
  }
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 3_000));
    if (dockerRunning()) return true;
  }
  return false;
}
