import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { join } from "node:path";
import { CoderStream, type CoderItem } from "./coder-stream.ts";
import { dockerArgs, IMAGE, redactOutput, type StepOutcome } from "./node-job.ts";

/**
 * The developer on the owner's machine (local-developer-plan.md, L3). Claude Code works on a fresh checkout in a
 * container: its own image, no host paths but the job folder, no capabilities, no GitHub access. It authenticates
 * with the owner's long-lived subscription token (`claude setup-token`), passed only to this container. Afterwards
 * the node collects the changed files and checks them itself with the repository's own "check" script; the platform
 * commits them. The CLI never commits or pushes.
 */
export const CODER_IMAGE = "ugur-coder:claude-2.1.332";
const CODER_DOCKERFILE = `FROM ${IMAGE}
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code@2.1.332 && npm cache clean --force
`;
const WINDOWS_TAR = "C:/Windows/System32/tar.exe";
const TAR = platform() === "win32" && existsSync(WINDOWS_TAR) ? WINDOWS_TAR : "tar";
const MAX_FILES = 40;
const MAX_TOTAL_BYTES = 600 * 1024;

export interface ImplementJob {
  version: 1;
  kind: "implement";
  id: string;
  repo: string;
  sha: string;
  coder: "claude";
  prompt: string;
  maxSeconds: number;
  source: { path: string; token: string };
}

export interface ImplementOutcome {
  id: string;
  ok: boolean;
  summary: string;
  files: { path: string; content?: string; delete?: boolean }[];
  verify: { state: "passed" | "failed" | "no_check"; steps: StepOutcome[] };
  durationMs: number;
}

export function validImplementJob(value: unknown): value is ImplementJob {
  if (!value || typeof value !== "object") return false;
  const job = value as Record<string, unknown>;
  const source = job.source as Record<string, unknown> | undefined;
  return (
    job.version === 1 && job.kind === "implement" && job.coder === "claude" &&
    typeof job.id === "string" && /^[0-9a-f-]{36}$/.test(job.id) &&
    typeof job.repo === "string" && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(job.repo) &&
    typeof job.sha === "string" && /^[0-9a-f]{40}$/.test(job.sha) &&
    typeof job.prompt === "string" && job.prompt.length > 0 && job.prompt.length <= 60_000 &&
    typeof job.maxSeconds === "number" && job.maxSeconds > 0 && job.maxSeconds <= 3_600 &&
    !!source && typeof source.path === "string" && /^\/api\/nodes\/jobs\/[0-9a-f-]{36}\/source$/.test(source.path) &&
    typeof source.token === "string" && /^[0-9a-f]{64}$/.test(source.token)
  );
}

function exec(command: string, args: string[], options: { cwd?: string; input?: string; timeoutMs?: number; keep?: number; onTimeout?: () => void } = {}): Promise<{ code: number; output: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const keep = options.keep ?? 20_000;
    let output = "";
    let timedOut = false;
    const append = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > keep * 2) output = output.slice(-keep);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (error) => append(Buffer.from(`\n${error.message}`)));
    const timer = options.timeoutMs ? setTimeout(() => { timedOut = true; options.onTimeout?.(); child.kill(); }, options.timeoutMs) : undefined;
    if (options.input !== undefined) child.stdin.end(options.input);
    else child.stdin.end();
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, output: redactOutput(output.length > keep ? output.slice(-keep) : output), timedOut });
    });
  });
}

/** Git on the host, only on the job's own folder: no hooks, no global config, a fixed identity. */
function git(folder: string, args: string[]) {
  return exec("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false", "-c", "user.name=ugur-node", "-c", "user.email=node@localhost", ...args], { cwd: folder, timeoutMs: 60_000 });
}

/** Builds the coder image once; later jobs reuse it. */
export async function ensureCoderImage(log: (line: string) => void): Promise<string | null> {
  if ((await exec("docker", ["image", "inspect", CODER_IMAGE], { timeoutMs: 15_000 })).code === 0) return null;
  log(`Baue das Coder-Image ${CODER_IMAGE} (einmalig) …`);
  const built = await exec("docker", ["build", "-t", CODER_IMAGE, "-"], { input: CODER_DOCKERFILE, timeoutMs: 15 * 60_000, keep: 4_000 });
  return built.code === 0 ? null : `Coder-Image ließ sich nicht bauen: ${built.output.slice(-600)}`;
}

/** The docker arguments of the coding run: like a check step, but with network (model API, registries) and the token. */
export function coderArgs(folder: string, container: string, user: string): string[] {
  const base = dockerArgs({ name: "implement", argv: ["npm", "--version"], timeoutSeconds: 1, network: true }, folder, container, user);
  // Swap the image and command of the check step for the coder's; everything before the image stays as it is.
  const imageAt = base.indexOf(IMAGE);
  return [
    ...base.slice(0, imageAt),
    "--memory", "6g",
    "--env", "CLAUDE_CODE_OAUTH_TOKEN",
    "--env", "DISABLE_AUTOUPDATER=1",
    "--env", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1",
    "--interactive",
    CODER_IMAGE,
    // stream-json: every step arrives as one line while the CLI works, so the office can show it live (ADR 0049).
    "claude", "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--dangerously-skip-permissions", "--max-turns", "80", "--no-session-persistence",
  ];
}

async function fetchInto(origin: string, job: ImplementJob, folder: string): Promise<string | null> {
  const response = await fetch(`${origin}${job.source.path}`, { headers: { authorization: `Bearer ${job.source.token}` }, redirect: "error", signal: AbortSignal.timeout(120_000) });
  if (!response.ok) return `Quelle nicht erhalten (${response.status}).`;
  const archive = join(folder, "source.tar.gz");
  await writeFile(archive, Buffer.from(await response.arrayBuffer()));
  const work = join(folder, "work");
  await mkdir(work);
  const unpacked = await exec(TAR, ["-xzf", archive, "-C", work, "--strip-components=1"], { timeoutMs: 120_000 });
  await rm(archive, { force: true });
  return unpacked.code === 0 ? null : `Archiv ließ sich nicht entpacken: ${unpacked.output.slice(-400)}`;
}

/** The changed files against the checkout, as the platform's commit tool takes them. */
async function changedFiles(work: string): Promise<ImplementOutcome["files"] | string> {
  await git(work, ["add", "-A"]);
  const status = await git(work, ["diff", "--cached", "--name-status", "--no-renames", "-z"]);
  if (status.code !== 0) return `git diff gescheitert: ${status.output.slice(-300)}`;
  const parts = status.output.split("\0").filter(Boolean);
  const files: ImplementOutcome["files"] = [];
  let total = 0;
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const kind = parts[index] ?? "";
    const path = parts[index + 1] ?? "";
    if (path.startsWith("node_modules/") || path.includes("/node_modules/")) continue;
    if (kind === "D") {
      files.push({ path, delete: true });
      continue;
    }
    const bytes = await readFile(join(work, path));
    if (bytes.includes(0)) return `Binärdatei geändert: ${path}`;
    total += bytes.byteLength;
    if (total > MAX_TOTAL_BYTES) return "Änderungen größer als 600 KB.";
    files.push({ path, content: bytes.toString("utf8") });
  }
  if (files.length > MAX_FILES) return `Zu viele geänderte Dateien (${files.length}).`;
  return files;
}

/** The node's own check of the changed tree: the same rule as the platform's (lockfile, then the "check" script). */
async function verifyTree(work: string, folder: string, jobId: string, user: string, log: (line: string) => void): Promise<ImplementOutcome["verify"]> {
  let scripts: Record<string, unknown> = {};
  try {
    scripts = (JSON.parse(await readFile(join(work, "package.json"), "utf8")) as { scripts?: Record<string, unknown> }).scripts ?? {};
  } catch {
    return { state: "no_check", steps: [] };
  }
  if (typeof scripts.check !== "string") return { state: "no_check", steps: [] };
  const program = existsSync(join(work, "pnpm-lock.yaml")) ? "pnpm" : existsSync(join(work, "yarn.lock")) ? "yarn" : "npm";
  const install = program === "pnpm" ? ["pnpm", "install", "--frozen-lockfile"] : program === "yarn" ? ["yarn", "install", "--immutable"] : existsSync(join(work, "package-lock.json")) ? ["npm", "ci"] : ["npm", "install", "--no-audit", "--no-fund"];
  const steps: StepOutcome[] = [];
  for (const [index, step] of [
    { name: "install", argv: install, timeoutSeconds: 300, network: true },
    { name: "check", argv: [program, "run", "check"], timeoutSeconds: 420, network: false },
  ].entries()) {
    const container = `ugur-impl-${jobId.slice(0, 8)}-v${index}`;
    const started = Date.now();
    const run = await exec("docker", dockerArgs(step, work, container, user), { timeoutMs: step.timeoutSeconds * 1000, keep: 16_000, onTimeout: () => void exec("docker", ["kill", container]) });
    steps.push({ name: step.name, command: step.argv.join(" "), exitCode: run.timedOut ? 124 : run.code, durationMs: Date.now() - started, output: run.output, truncated: false });
    log(`  Prüfung ${step.name}: Exit ${run.code}`);
    if (run.code !== 0 || run.timedOut) return { state: "failed", steps };
  }
  // node_modules from the check must not end up in the commit.
  await rm(join(work, "node_modules"), { recursive: true, force: true });
  return { state: "passed", steps };
}

/** One short prompt in the coder container with the given token: does the subscription answer? */
export async function checkCoderToken(token: string, log: (line: string) => void): Promise<{ ok: boolean; output: string }> {
  const image = await ensureCoderImage(log);
  if (image) return { ok: false, output: image };
  const folder = await mkdtemp(join(tmpdir(), "ugur-coder-test-"));
  const user = platform() === "win32" || typeof process.getuid !== "function" ? "1000:1000" : `${process.getuid()}:${process.getgid?.() ?? process.getuid()}`;
  try {
    const args = coderArgs(folder, `ugur-coder-test-${Date.now()}`, user).map((arg) => (arg === "80" ? "1" : arg));
    const result = await new Promise<{ code: number; output: string }>((resolve) => {
      const child = spawn("docker", args, { env: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: token }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
      child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString("utf8"); });
      const timer = setTimeout(() => child.kill(), 120_000);
      child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, output }); });
      child.stdin.end("Antworte nur mit OK.");
    });
    return { ok: result.code === 0, output: redactOutput(result.output).slice(-400) };
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** What the coder did, as it happens: transcript items to store and text deltas to show (ADR 0049). */
export interface CoderTranscript {
  items(items: CoderItem[]): void;
  delta(text: string): void;
}

/** Runs one implementation job end to end and always removes its folder. */
export async function runImplement(origin: string, job: ImplementJob, token: string, log: (line: string) => void = () => undefined, phase: (name: "source" | "coding" | "verify") => void = () => undefined, transcript?: CoderTranscript): Promise<ImplementOutcome> {
  const started = Date.now();
  const folder = await mkdtemp(join(tmpdir(), "ugur-impl-"));
  const user = platform() === "win32" || typeof process.getuid !== "function" ? "1000:1000" : `${process.getuid()}:${process.getgid?.() ?? process.getuid()}`;
  const fail = (summary: string): ImplementOutcome => ({ id: job.id, ok: false, summary, files: [], verify: { state: "no_check", steps: [] }, durationMs: Date.now() - started });
  try {
    log(`Umsetzung ${job.id.slice(0, 8)}: ${job.repo}@${job.sha.slice(0, 7)} mit Claude Code`);
    const image = await ensureCoderImage(log);
    if (image) return fail(image);
    phase("source");
    const source = await fetchInto(origin, job, folder);
    if (source) return fail(source);
    const work = join(folder, "work");
    // A baseline commit, so the diff afterwards shows exactly what the CLI changed.
    await git(work, ["init", "-q"]);
    await git(work, ["add", "-A"]);
    const baseline = await git(work, ["commit", "-q", "--no-verify", "-m", "baseline"]);
    if (baseline.code !== 0) return fail(`Ausgangsstand ließ sich nicht festhalten: ${baseline.output.slice(-300)}`);

    const container = `ugur-impl-${job.id.slice(0, 8)}`;
    phase("coding");
    const stream = new CoderStream();
    let final: string | null = null;
    const forward = (lines: ReturnType<CoderStream["push"]>) => {
      for (const line of lines) {
        if (line.result) final = line.result.text;
        if (line.items.length) transcript?.items(line.items);
        if (line.delta) transcript?.delta(line.delta);
      }
    };
    const coding = await new Promise<{ code: number; output: string; timedOut: boolean }>((resolve) => {
      const child = spawn("docker", coderArgs(work, container, user), { env: { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: token }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
      // stdout is the transcript; only stderr (and a non-JSON stdout) is kept as raw output for a failure message.
      let output = "";
      let timedOut = false;
      child.stdout.on("data", (chunk: Buffer) => {
        const text = chunk.toString("utf8");
        forward(stream.push(text));
        if (!text.trimStart().startsWith("{")) output = (output + text).slice(-20_000);
      });
      child.stderr.on("data", (chunk: Buffer) => { output = (output + chunk.toString("utf8")).slice(-20_000); });
      const timer = setTimeout(() => { timedOut = true; void exec("docker", ["kill", container]); child.kill(); }, job.maxSeconds * 1000);
      child.on("close", (code) => { clearTimeout(timer); forward(stream.end()); resolve({ code: code ?? 1, output, timedOut }); });
      child.stdin.end(job.prompt);
    });
    log(`  Claude Code: ${coding.timedOut ? "Zeit abgelaufen" : `Exit ${coding.code}`}`);
    const summary = redactOutput(final ?? coding.output).slice(-12_000);
    if (coding.timedOut) return fail(`Claude Code hat die Zeitgrenze von ${Math.round(job.maxSeconds / 60)} Minuten erreicht.\n${summary}`);
    if (coding.code !== 0) return fail(`Claude Code endete mit Exit ${coding.code}.\n${summary}`);

    // Collected before the check, so its artifacts (node_modules, a generated lockfile) never reach the commit.
    const files = await changedFiles(work);
    if (typeof files === "string") return fail(files);
    phase("verify");
    const verify = await verifyTree(work, folder, job.id, user, log);
    log(`  ${files.length} Datei(en) geändert, Prüfung: ${verify.state}`);
    return { id: job.id, ok: true, summary, files, verify, durationMs: Date.now() - started };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
