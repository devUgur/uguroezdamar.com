import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { hostname, platform, tmpdir } from "node:os";
import { join } from "node:path";
import { egressArgs, openEgress, refusedLine, REGISTRY_HOSTS, type Egress } from "../egress/egress.ts";
import { processAlive } from "../lib/process-alive.ts";

/**
 * The check executor of a local node (local-developer-plan.md, L1; ADR 0042 gate 4). It runs only what the job
 * contract allows: package-manager steps the platform derived from its allowlist, each in a fresh container without
 * a shell, without host paths other than the job's own folder, without credentials and, except for installing,
 * without network. Installing reaches the package registries and nothing else (egress/). The source comes from the platform with the job's one-time token; the node never sees GitHub.
 */
/** What the tools image starts from. */
export const BASE_IMAGE = "node:24-bookworm-slim";
/**
 * The image of every check step and the base of every coder image (ADR 0042, Nachtrag „Toolchains“): Node with Python
 * and Go beside it, so a repository in those languages can run its own tests behind its "check" script. Built on the
 * node once. Raise the number when the file below changes: nodes then build it anew.
 */
export const IMAGE = "ugur-tools:1";
/** Where a container keeps what must outlive a step; the job folder is its only mount. Never part of a commit. */
export const TOOL_CACHE = ".toolcache";
export const TOOLS_DOCKERFILE = `FROM golang:1.25-bookworm AS go
FROM ${BASE_IMAGE}
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates python3 python3-venv python3-pip && rm -rf /var/lib/apt/lists/*
COPY --from=go /usr/local/go /usr/local/go
ENV PATH=/work/${TOOL_CACHE}/python/bin:/work/${TOOL_CACHE}/go/bin:/usr/local/go/bin:$PATH
ENV GOPATH=/work/${TOOL_CACHE}/go GOCACHE=/tmp/go-build GOFLAGS=-buildvcs=false GOTOOLCHAIN=auto
ENV PYTHONUSERBASE=/work/${TOOL_CACHE}/python PIP_BREAK_SYSTEM_PACKAGES=1 PIP_CACHE_DIR=/tmp/pip PIP_DISABLE_PIP_VERSION_CHECK=1 PYTHONDONTWRITEBYTECODE=1
`;
const PROGRAMS = new Set(["pnpm", "npm", "yarn"]);
const ARG = /^[A-Za-z0-9@._:=/-]{1,60}$/;
const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;
/** Windows' own bsdtar: a GNU tar from Git or MSYS on the PATH would read "C:" as a remote host. */
const WINDOWS_TAR = "C:/Windows/System32/tar.exe";
const TAR = platform() === "win32" && existsSync(WINDOWS_TAR) ? WINDOWS_TAR : "tar";

export interface JobStep {
  name: string;
  argv: string[];
  timeoutSeconds: number;
  /** Whether the step reaches the package registries. */
  network: boolean;
}

export interface Job {
  version: 1;
  id: string;
  repo: string;
  sha: string;
  steps: JobStep[];
  maxSeconds: number;
  maxOutputChars: number;
  source: { path: string; token: string };
}

export interface StepOutcome {
  name: string;
  command: string;
  exitCode: number;
  durationMs: number;
  output: string;
  truncated: boolean;
}

export interface JobOutcome {
  id: string;
  ok: boolean;
  failedAt: string | null;
  steps: StepOutcome[];
  durationMs: number;
}

/** The node's own check of the contract; it does not trust the platform blindly either. */
export function validJob(value: unknown): value is Job {
  if (!value || typeof value !== "object") return false;
  const job = value as Record<string, unknown>;
  const source = job.source as Record<string, unknown> | undefined;
  return (
    job.version === 1 &&
    typeof job.id === "string" && /^[0-9a-f-]{36}$/.test(job.id) &&
    typeof job.repo === "string" && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(job.repo) &&
    typeof job.sha === "string" && /^[0-9a-f]{40}$/.test(job.sha) &&
    typeof job.maxSeconds === "number" && job.maxSeconds > 0 && job.maxSeconds <= 900 &&
    typeof job.maxOutputChars === "number" && job.maxOutputChars > 0 && job.maxOutputChars <= 20_000 &&
    !!source && typeof source.path === "string" && /^\/api\/nodes\/jobs\/[0-9a-f-]{36}\/source$/.test(source.path) &&
    typeof source.token === "string" && /^[0-9a-f]{64}$/.test(source.token) &&
    Array.isArray(job.steps) && job.steps.length >= 1 && job.steps.length <= 4 &&
    job.steps.every((step: unknown) => {
      if (!step || typeof step !== "object") return false;
      const { name, argv, timeoutSeconds, network } = step as Record<string, unknown>;
      return (
        typeof name === "string" && /^[a-z]{1,20}$/.test(name) &&
        Array.isArray(argv) && argv.length >= 2 && argv.length <= 8 && PROGRAMS.has(argv[0] as string) &&
        argv.every((part) => typeof part === "string" && ARG.test(part)) &&
        typeof timeoutSeconds === "number" && timeoutSeconds > 0 && timeoutSeconds <= 600 &&
        typeof network === "boolean"
      );
    })
  );
}

/**
 * The docker arguments of one step. Read-only root, no capabilities, no privilege escalation, limits for CPU, memory
 * and processes, a writable home and /tmp in memory, the job folder as the only mount, no network but the one it is given.
 */
export function dockerArgs(step: JobStep, folder: string, container: string, user = defaultUser(), egress?: Egress, modules?: string): string[] {
  const program = step.argv[0] === "npm" ? step.argv : ["corepack", ...step.argv];
  return [
    "run", "--rm", "--name", container,
    ...egressArgs(step.network ? egress : undefined),
    "--cpus", "2", "--memory", "4g", "--pids-limit", "1024",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
    "--read-only", "--tmpfs", "/tmp:rw,exec,size=1g,mode=1777", "--tmpfs", "/home/node:rw,exec,size=2g,mode=1777",
    "--mount", `type=bind,source=${folder},target=/work`, "--workdir", "/work",
    ...(modules ? ["--mount", `type=volume,source=${modules},target=/work/node_modules`, "--mount", `type=volume,source=${toolsVolume(modules)},target=/work/${TOOL_CACHE}`] : []),
    "--user", user,
    "--env", "HOME=/home/node", "--env", "CI=true", "--env", "COREPACK_ENABLE_DOWNLOAD_PROMPT=0", "--env", "npm_config_update_notifier=false",
    IMAGE, ...program,
  ];
}

const MODULES_LABEL = "ugur.modules";
/** The second volume of a job: what pip and Go fetch while it installs (TOOL_CACHE), for the same reason as node_modules. */
const toolsVolume = (modules: string): string => `${modules}-tools`;
const modulesOwner = `${platform()}:${hostname().replace(/[^A-Za-z0-9.-]/g, "-")}:`;

/** Removes the node_modules volumes a crashed process of this machine left; nothing of a living one is touched. */
async function sweepModules(): Promise<void> {
  const listed = await run("docker", ["volume", "ls", "--filter", `label=${MODULES_LABEL}`, "--format", `{{.Name}}\t{{.Label "${MODULES_LABEL}"}}`], 15_000, 20_000);
  if (listed.code !== 0) return;
  for (const line of listed.output.split("\n")) {
    const [volume = "", owner = ""] = line.trim().split("\t");
    const pid = owner.startsWith(modulesOwner) ? Number(owner.slice(modulesOwner.length)) : 0;
    if (/^ugur-modules-[0-9a-f]{16}(-tools)?$/.test(volume) && pid > 0 && !processAlive(pid)) await run("docker", ["volume", "rm", "--force", volume], 30_000, 200);
  }
}

/**
 * node_modules of one job on a volume of its own, inside Docker's own file system. On Windows the job folder is a
 * mount from the host, and writing thousands of small files there took longer than the whole job may (pnpm install of
 * video-studio: over 10 minutes, on the volume 21 s). The volume starts empty, belongs to the job's user, is shared by
 * the job's steps and nobody else, and is removed with the job. Without it (Docker refuses) the job runs as before.
 */
export async function withModulesVolume<T>(user: string, body: (volume: string | undefined) => Promise<T>): Promise<T> {
  await sweepModules();
  const volume = `ugur-modules-${randomBytes(8).toString("hex")}`;
  const label = ["--label", `${MODULES_LABEL}=${modulesOwner}${process.pid}`];
  const created = (await run("docker", ["volume", "create", ...label, volume], 30_000, 400)).code === 0 && (await run("docker", ["volume", "create", ...label, toolsVolume(volume)], 30_000, 400)).code === 0;
  // A new volume belongs to root; one short container hands both to the job's user and does nothing else.
  const owned = created && (await run("docker", [
    "run", "--rm", "--network", "none", "--cap-drop", "ALL", "--cap-add", "CHOWN", "--security-opt", "no-new-privileges", "--read-only",
    "--mount", `type=volume,source=${volume},target=/modules`, "--mount", `type=volume,source=${toolsVolume(volume)},target=/tools`, IMAGE, "chown", user, "/modules", "/tools",
  ], 60_000, 400)).code === 0;
  try {
    return await body(owned ? volume : undefined);
  } finally {
    await run("docker", ["volume", "rm", "--force", volume, toolsVolume(volume)], 30_000, 200);
  }
}

export function defaultUser(): string {
  // Docker Desktop (Windows, macOS) maps bind mounts for any user; on Linux the job folder belongs to this user.
  if (platform() === "win32" || typeof process.getuid !== "function") return "1000:1000";
  return `${process.getuid()}:${process.getgid?.() ?? process.getuid()}`;
}

const SECRETS = [/\bsk-[A-Za-z0-9_-]{20,}/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[0-9A-Za-z_-]{35}/g, /\bxox[abprs]-[0-9A-Za-z-]{10,}/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi, /\/\/[^/\s:@]+:[^/\s@]+@/g];

export function redactOutput(text: string): string {
  return SECRETS.reduce((result, pattern) => result.replace(pattern, "[geschwärzt]"), text);
}

function run(command: string, args: string[], timeoutMs: number, keep: number, onTimeout?: () => void): Promise<{ code: number; output: string; truncated: boolean; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let output = "";
    let truncated = false;
    let timedOut = false;
    const append = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > keep * 2) {
        output = output.slice(-keep);
        truncated = true;
      }
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => {
      timedOut = true;
      onTimeout?.();
      child.kill();
    }, timeoutMs);
    child.on("error", (error) => append(Buffer.from(`\n${error.message}`)));
    child.on("close", (code) => {
      clearTimeout(timer);
      const clean = redactOutput(output);
      resolve({ code: code ?? 1, output: clean.length > keep ? clean.slice(-keep) : clean, truncated: truncated || clean.length > keep, timedOut });
    });
  });
}

/** `docker build` with the file on stdin: no build context, nothing of this machine goes in. */
export function build(image: string, dockerfile: string, timeoutMs: number): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const child = spawn("docker", ["build", "-t", image, "-"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let output = "";
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString("utf8")).slice(-4_000);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("error", (error) => append(Buffer.from(`\n${error.message}`)));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, output: redactOutput(output) });
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(dockerfile);
  });
}

let toolsImage: Promise<string | null> | undefined;

/** Builds the tools image once per process; null when it is there, otherwise why not. A failed build is tried again. */
export function ensureToolsImage(log: (line: string) => void = () => undefined): Promise<string | null> {
  toolsImage ??= (async () => {
    if ((await run("docker", ["image", "inspect", IMAGE], 15_000, 200)).code === 0) return null;
    log(`Baue das Werkzeug-Image ${IMAGE} mit Node, Python und Go (einmalig, einige Minuten) …`);
    const built = await build(IMAGE, TOOLS_DOCKERFILE, 20 * 60_000);
    return built.code === 0 ? null : `Werkzeug-Image ließ sich nicht bauen: ${built.output.slice(-600)}`;
  })().then((problem) => {
    if (problem) toolsImage = undefined;
    return problem;
  });
  return toolsImage;
}

/**
 * Runs a step with the network it may have: a fresh one to the registries, or none. What it could not reach stands at
 * the end of a failed step's output. A string is the reason there was no network.
 */
export async function withRegistries<T extends { code: number; output: string }>(step: Pick<JobStep, "network">, body: (egress?: Egress) => Promise<T>): Promise<T | string> {
  if (!step.network) return body();
  const egress = await openEgress(REGISTRY_HOSTS);
  if (typeof egress === "string") return egress;
  try {
    const result = await body(egress);
    const refused = result.code === 0 ? "" : refusedLine(egress);
    return refused ? { ...result, output: `${result.output}\n${refused}` } : result;
  } finally {
    await egress.close();
  }
}

async function fetchSource(origin: string, job: Job, folder: string): Promise<string | null> {
  const response = await fetch(`${origin}${job.source.path}`, { headers: { authorization: `Bearer ${job.source.token}` }, redirect: "error", signal: AbortSignal.timeout(120_000) });
  if (!response.ok || !response.body) return `Quelle nicht erhalten (${response.status}).`;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_ARCHIVE_BYTES) {
      await reader.cancel();
      return "Quelle größer als 200 MB.";
    }
    chunks.push(value);
  }
  const archive = join(folder, "source.tar.gz");
  await writeFile(archive, Buffer.concat(chunks));
  const target = join(folder, "work");
  await mkdir(target);
  // bsdtar and GNU tar both refuse absolute paths and ".." entries by default.
  const unpacked = await run(TAR, ["-xzf", archive, "-C", target, "--strip-components=1"], 120_000, 4_000);
  await rm(archive, { force: true });
  return unpacked.code === 0 ? null : `Archiv ließ sich nicht entpacken: ${unpacked.output.slice(-400)}`;
}

/** Runs one job end to end and always removes its folder and containers. */
export async function runJob(origin: string, job: Job, log: (line: string) => void = () => undefined): Promise<JobOutcome> {
  const started = Date.now();
  const deadline = started + job.maxSeconds * 1000;
  const folder = await mkdtemp(join(tmpdir(), "ugur-job-"));
  const steps: StepOutcome[] = [];
  const finish = (failedAt: string | null): JobOutcome => ({ id: job.id, ok: failedAt === null, failedAt, steps, durationMs: Date.now() - started });
  try {
    log(`Auftrag ${job.id.slice(0, 8)}: ${job.repo}@${job.sha.slice(0, 7)} – ${job.steps.map((step) => step.name).join(", ")}`);
    const problem = await fetchSource(origin, job, folder);
    if (problem) {
      steps.push({ name: "source", command: "Quelle laden", exitCode: 1, durationMs: Date.now() - started, output: problem, truncated: false });
      return finish("source");
    }
    const image = await ensureToolsImage(log);
    if (image) {
      steps.push({ name: "image", command: "Werkzeug-Image bauen", exitCode: 1, durationMs: Date.now() - started, output: image, truncated: false });
      return finish("image");
    }
    const user = defaultUser();
    return await withModulesVolume(user, async (modules) => {
      for (const [index, step] of job.steps.entries()) {
        const left = deadline - Date.now();
        if (left <= 0) return finish("timeout");
        const container = `ugur-job-${job.id.slice(0, 8)}-${index}`;
        const stepStarted = Date.now();
        const result = await withRegistries(step, (egress) => run("docker", dockerArgs(step, join(folder, "work"), container, user, egress, modules), Math.min(step.timeoutSeconds * 1000, Math.max(1_000, deadline - Date.now())), job.maxOutputChars, () => {
          void run("docker", ["kill", container], 10_000, 200);
        }));
        if (typeof result === "string") {
          steps.push({ name: step.name, command: step.argv.join(" "), exitCode: 1, durationMs: Date.now() - stepStarted, output: result, truncated: false });
          return finish(step.name);
        }
        steps.push({ name: step.name, command: step.argv.join(" "), exitCode: result.timedOut ? 124 : result.code, durationMs: Date.now() - stepStarted, output: result.output.slice(-job.maxOutputChars), truncated: result.truncated });
        log(`  ${step.name}: ${result.timedOut ? "Zeit abgelaufen" : `Exit ${result.code}`}`);
        if (result.timedOut) return finish("timeout");
        if (result.code !== 0) return finish(step.name);
      }
      return finish(null);
    });
  } catch (error) {
    steps.push({ name: "source", command: "Auftrag", exitCode: 1, durationMs: Date.now() - started, output: error instanceof Error ? error.message : String(error), truncated: false });
    return finish("source");
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
