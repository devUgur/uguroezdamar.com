import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { platform, tmpdir } from "node:os";
import { join } from "node:path";
import { localModels } from "../coders/local.ts";
import { CODER_TIERS, type CoderAdapter, type CoderFailure, type CoderId, type CoderTier } from "../coders/port.ts";
import { coderById } from "../coders/registry.ts";
import type { CoderSession } from "../coders/vault.ts";
import { openEgress, refusedLine, REGISTRY_HOSTS, type Egress } from "../egress/egress.ts";
import { type CoderItem, type CoderLine, shapeOf } from "./coder-stream.ts";
import { build, dockerArgs, ensureToolsImage, IMAGE, redactOutput, type StepOutcome, TOOL_CACHE, withModulesVolume, withRegistries } from "./node-job.ts";

/**
 * The developer on the owner's machine (local-developer-plan.md, L3; ADR 0052). A coding CLI works on a fresh checkout
 * in a container: its own image, no host paths but the job folder, no capabilities, no GitHub access, and
 * a network that reaches only the CLI's own hosts and the package registries (egress/). It signs in with the owner's
 * plan through a sign-in of this node, opened for this one container. Afterwards the node collects the
 * changed files and checks them itself with the repository's own "check" script; the platform commits them. The CLI
 * never commits or pushes. Which CLI it is, is the adapter's business (coders/).
 */
/**
 * One image per CLI and version: the plans of one CLI differ in variables only. Named after the tools image too, so a
 * new one rebuilds every coder image on top of it.
 */
export const coderImage = (adapter: CoderAdapter): string => `ugur-coder:${adapter.cli}-${adapter.version}-${IMAGE.replace(/[^a-z0-9]+/g, "")}`;

const dockerfile = (adapter: CoderAdapter): string => `FROM ${IMAGE}
RUN npm install -g ${adapter.package}@${adapter.version} && npm cache clean --force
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
  coder: CoderId;
  /** How demanding the ticket is; an older platform names none. */
  tier?: CoderTier;
  /** The owner's model for this tier; the adapter decides whether it takes it, otherwise the tier's own applies. */
  model?: string;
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
  /** Set when the plan's quota is used up or the sign-in is dead, so the platform takes another CLI. */
  reason?: CoderFailure;
}

/**
 * A question in a conversation (ADR 0055): the same checkout and the same container as an implementation, but the CLI
 * only reads and answers. Nothing it changes is returned; the folder is deleted like every job's.
 */
export interface AskJob extends Omit<ImplementJob, "kind"> {
  kind: "ask";
}

export interface AskOutcome {
  id: string;
  ok: boolean;
  text: string;
  /** Files the CLI changed against the rule; only their number leaves this machine. */
  discarded: number;
  durationMs: number;
  reason?: CoderFailure;
}

export function validImplementJob(value: unknown): value is ImplementJob {
  return validCoderJob(value, "implement");
}

export function validAskJob(value: unknown): value is AskJob {
  return validCoderJob(value, "ask");
}

/** The node's own check of the contract for both kinds of coder job; it does not trust the platform blindly. */
function validCoderJob(value: unknown, kind: "implement" | "ask"): boolean {
  if (!value || typeof value !== "object") return false;
  const job = value as Record<string, unknown>;
  const source = job.source as Record<string, unknown> | undefined;
  return (
    job.version === 1 && job.kind === kind && coderById(job.coder) !== null &&
    (job.tier === undefined || CODER_TIERS.includes(job.tier as CoderTier)) &&
    (job.model === undefined || (typeof job.model === "string" && /^[a-z0-9][a-z0-9.-]{0,59}$/.test(job.model))) &&
    typeof job.id === "string" && /^[0-9a-f-]{36}$/.test(job.id) &&
    typeof job.repo === "string" && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(job.repo) &&
    typeof job.sha === "string" && /^[0-9a-f]{40}$/.test(job.sha) &&
    typeof job.prompt === "string" && job.prompt.length > 0 && job.prompt.length <= 60_000 &&
    typeof job.maxSeconds === "number" && job.maxSeconds > 0 && job.maxSeconds <= 3_600 &&
    !!source && typeof source.path === "string" && /^\/api\/nodes\/jobs\/[0-9a-f-]{36}\/source$/.test(source.path) &&
    typeof source.token === "string" && /^[0-9a-f]{64}$/.test(source.token)
  );
}

function exec(command: string, args: string[], options: { cwd?: string; input?: string; timeoutMs?: number; keep?: number; onTimeout?: () => void } = {}): Promise<{ code: number; output: string; stdout: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: options.cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const keep = options.keep ?? 20_000;
    let output = "";
    let timedOut = false;
    const append = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > keep * 2) output = output.slice(-keep);
    };
    const out: Buffer[] = [];
    let size = 0;
    child.stdout.on("data", (chunk: Buffer) => {
      append(chunk);
      size += chunk.byteLength;
      // Unchanged and complete, for callers that parse it; a listing beyond 4 MB is refused by its own limits anyway.
      if (size <= 4_000_000) out.push(chunk);
    });
    child.stderr.on("data", append);
    child.on("error", (error) => append(Buffer.from(`\n${error.message}`)));
    const timer = options.timeoutMs ? setTimeout(() => { timedOut = true; options.onTimeout?.(); child.kill(); }, options.timeoutMs) : undefined;
    if (options.input !== undefined) child.stdin.end(options.input);
    else child.stdin.end();
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, output: redactOutput(output.length > keep ? output.slice(-keep) : output), stdout: Buffer.concat(out).toString("utf8"), timedOut });
    });
  });
}

/**
 * Git on the CLI's work, in a container without network. The tree is a stranger's after the run: on the host, a git
 * configuration or a filter in it could start programs there. The repository itself lies outside the folder the CLI sees.
 */
export function gitArgs(work: string, repository: string, image: string, user: string, args: string[]): string[] {
  const base = dockerArgs({ name: "git", argv: ["npm", "--version"], timeoutSeconds: 1, network: false }, work, "unnamed", user);
  const imageAt = base.indexOf(IMAGE);
  const nameAt = base.indexOf("--name");
  return [
    ...base.slice(0, nameAt), ...base.slice(nameAt + 2, imageAt),
    "--mount", `type=bind,source=${repository},target=/git`,
    "--env", "GIT_DIR=/git", "--env", "GIT_WORK_TREE=/work", "--env", "GIT_CONFIG_GLOBAL=/dev/null", "--env", "GIT_CONFIG_NOSYSTEM=1",
    image, "git", "-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false", "-c", "core.fileMode=false", "-c", "core.quotePath=false", "-c", "user.name=ugur-node", "-c", "user.email=node@localhost", ...args,
  ];
}

type Git = (args: string[]) => ReturnType<typeof exec>;

/** Builds a coder image once; later jobs reuse it. */
export async function ensureCoderImage(adapter: CoderAdapter, log: (line: string) => void): Promise<string | null> {
  const tools = await ensureToolsImage(log);
  if (tools) return tools;
  const image = coderImage(adapter);
  if ((await exec("docker", ["image", "inspect", image], { timeoutMs: 15_000 })).code === 0) return null;
  log(`Baue das Coder-Image ${image} (einmalig, einige Minuten) …`);
  const built = await build(image, dockerfile(adapter), 15 * 60_000);
  return built.code === 0 ? null : `Coder-Image ließ sich nicht bauen: ${built.output.slice(-600)}`;
}

/** The docker arguments of a coder container: like a check step, but with a network of its own and the sign-in. */
export function coderArgs(folder: string, container: string, user: string, adapter: CoderAdapter, session: Pick<CoderSession, "env" | "mounts">, command: string[], egress?: Egress): string[] {
  const base = dockerArgs({ name: "implement", argv: ["npm", "--version"], timeoutSeconds: 1, network: true }, folder, container, user, egress);
  // Swap the image and command of the check step for the coder's; everything before the image stays as it is.
  const imageAt = base.indexOf(IMAGE);
  return [
    ...base.slice(0, imageAt),
    "--memory", "6g",
    ...session.mounts,
    // By name only: the value comes from the environment of the docker client, never from the command line.
    ...Object.keys(session.env).flatMap((name) => ["--env", name]),
    ...Object.entries(adapter.env).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
    "--interactive",
    coderImage(adapter),
    ...command,
  ];
}

export function nodeUser(): string {
  return platform() === "win32" || typeof process.getuid !== "function" ? "1000:1000" : `${process.getuid()}:${process.getgid?.() ?? process.getuid()}`;
}

/**
 * A CLI that writes nothing for this long is not working: every model turn and every tool call is a line of its
 * transcript (12.12.2026: two runs of 25 minutes without one model call). Longer than any check or install it runs.
 */
export const SILENCE_SECONDS = 10 * 60;

/**
 * Calls `onSilent` once when `touch` was not called for `seconds`. `stop` ends the watch. A plain timer that is pushed
 * back on every sign of life, on its own so it can be tested without a container.
 */
export function silenceWatch(seconds: number, onSilent: () => void): { touch: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let done = false;
  const arm = () => {
    if (done) return;
    clearTimeout(timer);
    timer = setTimeout(() => { done = true; onSilent(); }, seconds * 1000);
  };
  arm();
  return { touch: arm, stop: () => { done = true; clearTimeout(timer); } };
}

/** Why a run was ended from outside, in the words the platform and the next round read. */
export function cutOffReason(label: string, cut: "time" | "silence", maxSeconds: number): string {
  return cut === "silence"
    ? `${label} hat ${Math.round(SILENCE_SECONDS / 60)} Minuten nichts ausgegeben und wurde beendet.`
    : `${label} hat die Zeitgrenze von ${Math.round(maxSeconds / 60)} Minuten erreicht.`;
}

/**
 * The summary of a run that was cut off but had changed files: the work is handed over instead of thrown away, and
 * says so first, so the check, QA and the next round know it is unfinished (efficiency plan E6b).
 */
export function cutOffSummary(reason: string, files: number, said: string): string {
  return `${reason} Der Stand bis dahin ist übergeben (${files} Datei${files === 1 ? "" : "en"}), er ist nicht fertig: Die nächste Runde setzt darauf auf.\n${said}`.trim();
}

interface CoderRun {
  code: number;
  output: string;
  timedOut: boolean;
  /** Ended because the CLI wrote nothing for SILENCE_SECONDS. */
  silent?: boolean;
  result: { text: string; ok: boolean } | null;
  /** The reader ended the run: the sign-in was refused and the CLI would only have retried. */
  failure?: CoderFailure;
}

/**
 * Removes the run's own sign-in from what the CLI wrote, by value. The patterns in redactOutput know the shapes of
 * Claude's, OpenAI's and GitHub's tokens; a key of another provider has no shape to go by.
 */
export function withoutSecrets<T>(value: T, secrets: readonly string[]): T {
  const known = secrets.filter((secret) => secret.length >= 8);
  if (!known.length) return value;
  const clean = (text: string) => known.reduce((result, secret) => result.replaceAll(secret, "[geschwärzt]"), text);
  return typeof value === "string" ? (clean(value) as T) : (JSON.parse(clean(JSON.stringify(value))) as T);
}

/**
 * Why a plan with a model on this machine cannot run now; null when it can, and for every other plan. Asked before the
 * container starts: against a server that is not there, the CLI retries for minutes and says nothing.
 */
export async function localProblem(adapter: CoderAdapter, session: Pick<CoderSession, "env">): Promise<string | null> {
  const { credential } = adapter;
  if (credential.kind !== "local") return null;
  const model = session.env[credential.variable] ?? "";
  const models = await localModels(credential.service, 3_000);
  if (!models) return `${credential.service.name} antwortet auf diesem Rechner nicht (Port ${credential.service.port}).`;
  return models.includes(model) ? null : `${credential.service.name} hat das gewählte Modell „${model}“ nicht mehr (pnpm ugur node coder login ${adapter.id}).`;
}

interface CoderInput {
  folder: string;
  container: string;
  adapter: CoderAdapter;
  session: CoderSession;
  tier: CoderTier;
  /** The owner's model for this tier, when the adapter takes it. */
  model?: string;
  prompt: string;
  maxSeconds: number;
  onLine?: (line: CoderLine) => void;
  /** Every chunk of stdout as it came, for `node coder test --record`. */
  onRaw?: (chunk: string) => void;
  /** Another command of the same CLI in place of its run (`claude auth status`); the prompt is still sent on stdin. */
  command?: string[];
  /** Hosts besides the adapter's own: the paired API for the platform's models (jobSession). */
  hosts?: string[];
  log: (line: string) => void;
}

/** One run of a CLI in a network of its own. Without that network the CLI does not start. */
async function runCoder(input: CoderInput): Promise<CoderRun> {
  const { credential } = input.adapter;
  // A plan whose model runs on this machine reaches no provider: its model calls go to that server's port, through the proxy.
  const egress = await openEgress([...input.adapter.hosts, ...(input.hosts ?? []), ...REGISTRY_HOSTS], credential.kind === "local" ? credential.service.port : undefined);
  if (typeof egress === "string") return { code: 1, output: egress, timedOut: false, result: null };
  try {
    return await runCoderIn(egress, input);
  } finally {
    const refused = refusedLine(egress);
    if (refused) input.log(`  ${refused}`);
    await egress.close();
  }
}

/** The CLI in its container, with the prompt on stdin. The container is gone when this returns. */
async function runCoderIn(egress: Egress, input: CoderInput): Promise<CoderRun> {
  const reader = input.adapter.reader();
  let result: CoderRun["result"] = null;
  let failure: CoderFailure | undefined;
  const forward = (lines: CoderLine[]) => {
    for (const line of withoutSecrets(lines, input.session.secrets)) {
      // After the reader's verdict nothing the dying CLI still writes counts.
      if (failure) return;
      if (line.result) result = line.result;
      if (line.failure) {
        failure = line.failure;
        void exec("docker", ["kill", input.container], { timeoutMs: 30_000 });
      }
      input.onLine?.(line);
    }
  };
  const run = await new Promise<Omit<CoderRun, "result">>((resolve) => {
    const child = spawn("docker", coderArgs(input.folder, input.container, nodeUser(), input.adapter, input.session, input.command ?? input.adapter.command(input.tier, input.model && input.adapter.accepts(input.model) ? input.model : undefined), egress), { env: { ...process.env, ...input.session.env }, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    // stdout is the transcript; only stderr (and a non-JSON stdout) is kept as raw output for a failure message.
    let output = "";
    let timedOut = false;
    let silent = false;
    const silence = silenceWatch(SILENCE_SECONDS, () => { silent = true; child.kill(); void exec("docker", ["kill", input.container], { timeoutMs: 30_000 }); });
    child.stdout.on("data", (chunk: Buffer) => {
      silence.touch();
      const text = chunk.toString("utf8");
      input.onRaw?.(text);
      forward(reader.push(text));
      if (!text.trimStart().startsWith("{")) output = (output + text).slice(-20_000);
    });
    child.stderr.on("data", (chunk: Buffer) => { silence.touch(); output = (output + chunk.toString("utf8")).slice(-20_000); });
    child.stdin.on("error", () => undefined);
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, input.maxSeconds * 1000);
    child.on("error", (error) => { output = (output + error.message).slice(-20_000); });
    child.on("close", (code) => { clearTimeout(timer); silence.stop(); forward(reader.end()); resolve({ code: code ?? 1, output, timedOut, ...(silent ? { silent } : {}) }); });
    child.stdin.end(input.prompt);
  });
  // The client may end before its container: what the sign-in's folder holds is read only once nothing writes it.
  await exec("docker", ["rm", "--force", input.container], { timeoutMs: 30_000 });
  return { ...run, output: withoutSecrets(run.output, input.session.secrets), result, ...(failure ? { failure } : {}) };
}

async function fetchInto(origin: string, job: Pick<ImplementJob, "source">, folder: string): Promise<string | null> {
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

/** A file of the CLI's tree as a plain file; null for anything else: a link would read a file of this machine. */
async function plainFile(path: string, max: number): Promise<Buffer | null> {
  try {
    const info = await lstat(path);
    return info.isFile() && info.size <= max ? await readFile(path) : null;
  } catch {
    return null;
  }
}

/** The changed files against the checkout, as the platform's commit tool takes them. */
async function changedFiles(work: string, git: Git, secrets: string[]): Promise<ImplementOutcome["files"] | string> {
  // What the CLI installed while it worked (Go modules, Python packages) is no change of the repository.
  const added = await git(["add", "-A", "--", ".", `:(exclude)${TOOL_CACHE}`]);
  if (added.code !== 0) return `git add gescheitert: ${added.output.slice(-300)}`;
  const status = await git(["diff", "--cached", "--name-status", "--no-renames", "-z"]);
  if (status.code !== 0) return `git diff gescheitert: ${status.output.slice(-300)}`;
  const parts = status.stdout.split("\0").filter(Boolean);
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
    const bytes = await plainFile(join(work, path), MAX_TOTAL_BYTES);
    if (!bytes) return `Keine normale Datei oder zu groß: ${path}`;
    if (bytes.includes(0)) return `Binärdatei geändert: ${path}`;
    total += bytes.byteLength;
    if (total > MAX_TOTAL_BYTES) return "Änderungen größer als 600 KB.";
    const content = bytes.toString("utf8");
    if (secrets.some((secret) => content.includes(secret))) return `Die Anmeldung der CLI steht in ${path}. Nichts übernommen.`;
    files.push({ path, content });
  }
  if (files.length > MAX_FILES) return `Zu viele geänderte Dateien (${files.length}).`;
  return files;
}

/** The node's own check of the changed tree: the same rule as the platform's (lockfile, then the "check" script). */
async function verifyTree(work: string, folder: string, jobId: string, user: string, log: (line: string) => void): Promise<ImplementOutcome["verify"]> {
  let scripts: Record<string, unknown> = {};
  try {
    scripts = (JSON.parse((await plainFile(join(work, "package.json"), 1_000_000))?.toString("utf8") ?? "{}") as { scripts?: Record<string, unknown> }).scripts ?? {};
  } catch {
    return { state: "no_check", steps: [] };
  }
  if (typeof scripts.check !== "string") return { state: "no_check", steps: [] };
  const program = existsSync(join(work, "pnpm-lock.yaml")) ? "pnpm" : existsSync(join(work, "yarn.lock")) ? "yarn" : "npm";
  const install = program === "pnpm" ? ["pnpm", "install", "--frozen-lockfile"] : program === "yarn" ? ["yarn", "install", "--immutable"] : existsSync(join(work, "package-lock.json")) ? ["npm", "ci"] : ["npm", "install", "--no-audit", "--no-fund"];
  const steps: StepOutcome[] = [];
  // node_modules on a volume of the check, not in the tree: faster on Windows, and nothing of it reaches the commit.
  const failed = await withModulesVolume(user, async (modules) => {
    for (const [index, step] of [
      { name: "install", argv: install, timeoutSeconds: 300, network: true },
      { name: "check", argv: [program, "run", "check"], timeoutSeconds: 420, network: false },
    ].entries()) {
      const container = `ugur-impl-${jobId.slice(0, 8)}-v${index}`;
      const started = Date.now();
      const run = await withRegistries(step, (egress) => exec("docker", dockerArgs(step, work, container, user, egress, modules), { timeoutMs: step.timeoutSeconds * 1000, keep: 16_000, onTimeout: () => void exec("docker", ["kill", container]) }));
      if (typeof run === "string") {
        steps.push({ name: step.name, command: step.argv.join(" "), exitCode: 1, durationMs: Date.now() - started, output: run, truncated: false });
        return true;
      }
      steps.push({ name: step.name, command: step.argv.join(" "), exitCode: run.timedOut ? 124 : run.code, durationMs: Date.now() - started, output: run.output, truncated: false });
      log(`  Prüfung ${step.name}: Exit ${run.code}`);
      if (run.code !== 0 || run.timedOut) return true;
    }
    return false;
  });
  // node_modules from the check (or the empty mount point of its volume) and its tool cache must not end up in the commit.
  await rm(join(work, "node_modules"), { recursive: true, force: true });
  await rm(join(work, TOOL_CACHE), { recursive: true, force: true });
  return { state: failed ? "failed" : "passed", steps };
}

/** One short prompt on exactly the path a job uses: does the plan answer? */
export async function checkCoder(adapter: CoderAdapter, session: CoderSession, log: (line: string) => void, record?: (line: string) => void): Promise<{ ok: boolean; output: string }> {
  const image = await ensureCoderImage(adapter, log);
  if (image) return { ok: false, output: image };
  const missing = await localProblem(adapter, session);
  if (missing) return { ok: false, output: missing };
  // A model on this machine may first have to be loaded into memory, and it reads the CLI's long instructions slowly.
  const maxSeconds = adapter.credential.kind === "local" ? 600 : 120;
  const folder = await mkdtemp(join(tmpdir(), "ugur-coder-test-"));
  try {
    const recorder = record ? shapeRecorder(record) : undefined;
    const run = await runCoder({ folder, container: `ugur-coder-test-${process.pid}-${Date.now()}`, adapter, session, tier: "small", prompt: "Antworte nur mit OK. Benutze keine Werkzeuge.", maxSeconds, log, onRaw: recorder?.push });
    recorder?.end();
    if (record && adapter.status) {
      let printed = "";
      const status = await runCoder({ folder, container: `ugur-coder-status-${process.pid}-${Date.now()}`, adapter, session, tier: "small", prompt: "", maxSeconds: 60, log, command: adapter.status, onRaw: (chunk) => { printed = (printed + chunk).slice(-20_000); } });
      let shape: string;
      try {
        shape = shapeOf(JSON.parse(printed));
      } catch {
        shape = `kein JSON (${printed.length} Zeichen)`;
      }
      record(`${adapter.status.join(" ")} → Exit ${status.code}: ${shape}`);
    }
    const said = redactOutput(run.result?.text || run.output).slice(-400);
    if (run.timedOut) return { ok: false, output: `Keine Antwort in ${maxSeconds} Sekunden. ${said}` };
    return { ok: run.code === 0 && run.result?.ok === true, output: said };
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * The shapes of a CLI's stream for `--record`: each kind of line once (type and subtype), limit events every time,
 * since their values are what the recording is for. Values pass `shapeOf`, so no text of the run is shown.
 */
function shapeRecorder(record: (line: string) => void): { push: (chunk: string) => void; end: () => void } {
  const seen = new Set<string>();
  let buffer = "";
  const line = (raw: string) => {
    const text = raw.trim();
    if (!text.startsWith("{")) return;
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    const kind = `${String(message.type)}/${String(message.subtype ?? "")}`;
    if (message.type !== "rate_limit_event" && seen.has(kind)) return;
    seen.add(kind);
    record(shapeOf(message));
  };
  return {
    push: (chunk) => {
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop() ?? "";
      lines.forEach(line);
    },
    end: () => line(buffer),
  };
}

/** Lets a CLI sign in inside its container; it writes its login into `folder`. The owner sees its output. */
export async function loginInContainer(adapter: CoderAdapter, folder: string, log: (line: string) => void): Promise<boolean> {
  const { credential } = adapter;
  if (credential.kind !== "file") return false;
  const image = await ensureCoderImage(adapter, log);
  if (image) { log(image); return false; }
  // Signing in needs the CLI's own hosts only.
  const egress = await openEgress(adapter.hosts);
  if (typeof egress === "string") { log(egress); return false; }
  const work = await mkdtemp(join(tmpdir(), "ugur-coder-login-"));
  const container = `ugur-coder-login-${process.pid}`;
  const session = { env: { [credential.variable]: credential.directory }, mounts: ["--mount", `type=bind,source=${folder},target=${credential.directory}`] };
  try {
    const code = await new Promise<number>((resolve) => {
      const child = spawn("docker", coderArgs(work, container, nodeUser(), adapter, session, credential.login, egress), { env: { ...process.env, ...session.env }, stdio: ["ignore", "inherit", "inherit"] });
      const timer = setTimeout(() => child.kill(), 16 * 60_000);
      child.on("error", () => resolve(1));
      child.on("close", (exit) => { clearTimeout(timer); resolve(exit ?? 1); });
    });
    if (code !== 0 && refusedLine(egress)) log(refusedLine(egress));
    return code === 0;
  } finally {
    await exec("docker", ["rm", "--force", container], { timeoutMs: 30_000 });
    await egress.close();
    await rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** What the coder did, as it happens: transcript items to store and text deltas to show (ADR 0049). */
export interface CoderTranscript {
  items(items: CoderItem[]): void;
  delta(text: string): void;
}

/**
 * The platform's models for one job (dauerbetrieb-plan.md, D2): Claude Code talks to the API this node is paired with,
 * under the job's own path and with its one-time token. The address is the node's own origin, never one from the job;
 * a container cannot reach a platform on this machine's localhost, so only an HTTPS origin counts.
 */
export function jobSession(origin: string, job: Pick<ImplementJob, "id" | "source">): { session: CoderSession; host: string } | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !/^[0-9a-f-]{36}$/i.test(job.id)) return null;
  const token = job.source.token;
  return {
    session: { env: { ANTHROPIC_BASE_URL: `${url.origin}/api/nodes/jobs/${job.id}/model`, ANTHROPIC_AUTH_TOKEN: token }, mounts: [], secrets: [token], close: async () => undefined },
    host: url.hostname,
  };
}

/** Opens the sign-in of a job's CLI; null when this node has none (coders/vault.ts). */
export type OpenSession = (adapter: CoderAdapter) => Promise<CoderSession | null>;

/** Runs one implementation job end to end and always removes its folder. */
export async function runImplement(origin: string, job: ImplementJob, open: OpenSession, log: (line: string) => void = () => undefined, phase: (name: "source" | "coding" | "verify") => void = () => undefined, transcript?: CoderTranscript): Promise<ImplementOutcome> {
  const started = Date.now();
  const folder = await mkdtemp(join(tmpdir(), "ugur-impl-"));
  const user = nodeUser();
  const fail = (summary: string, reason?: CoderFailure): ImplementOutcome => ({ id: job.id, ok: false, summary, files: [], verify: { state: "no_check", steps: [] }, durationMs: Date.now() - started, ...(reason ? { reason } : {}) });
  try {
    const adapter = coderById(job.coder);
    if (!adapter) return fail("Dieses CLI kennt der Node nicht.");
    log(`Umsetzung ${job.id.slice(0, 8)}: ${job.repo}@${job.sha.slice(0, 7)} mit ${adapter.label}`);
    const image = await ensureCoderImage(adapter, log);
    if (image) return fail(image);
    phase("source");
    const source = await fetchInto(origin, job, folder);
    if (source) return fail(source);
    const work = join(folder, "work");
    const repository = join(folder, "git");
    await mkdir(repository);
    const git: Git = (args) => exec("docker", gitArgs(work, repository, coderImage(adapter), user, args), { timeoutMs: 180_000 });
    // A baseline commit, so the diff afterwards shows exactly what the CLI changed.
    for (const args of [["init", "-q"], ["add", "-A"], ["commit", "-q", "--no-verify", "--allow-empty", "-m", "baseline"]]) {
      const step = await git(args);
      if (step.code !== 0) return fail(`Ausgangsstand ließ sich nicht festhalten: ${step.output.slice(-300)}`);
    }

    phase("coding");
    const viaPlatform = adapter.credential.kind === "job" ? jobSession(origin, job) : null;
    if (adapter.credential.kind === "job" && !viaPlatform) return fail("Die Plattform-Modelle brauchen eine Plattform unter HTTPS; dieser Rechner ist mit einer lokalen gekoppelt.", "auth");
    const session = viaPlatform?.session ?? (await open(adapter));
    if (!session) return fail(`Auf diesem Node ist ${adapter.label} nicht angemeldet (pnpm ugur node coder login ${adapter.id}).`, "auth");
    const missing = await localProblem(adapter, session);
    if (missing) return fail(missing, "auth");
    const coding = await runCoder({
      folder: work, container: `ugur-impl-${job.id.slice(0, 8)}`, adapter, session, tier: job.tier ?? "standard", model: job.model, prompt: job.prompt, maxSeconds: job.maxSeconds, log, hosts: viaPlatform ? [viaPlatform.host] : [],
      onLine: (line) => {
        if (line.items.length) transcript?.items(line.items);
        if (line.delta) transcript?.delta(line.delta);
      },
    }).finally(() => session.close());
    const cut = coding.silent ? "silence" : coding.timedOut ? "time" : null;
    log(`  ${adapter.label}: ${cut === "silence" ? "keine Ausgabe mehr" : cut ? "Zeit abgelaufen" : `Exit ${coding.code}`}`);
    const said = coding.result?.text || coding.output;
    let summary = redactOutput(said).slice(-12_000);
    if (!cut && (coding.code !== 0 || coding.result?.ok === false)) return fail(`${adapter.label} endete mit Exit ${coding.code}.\n${summary}`, coding.failure ?? adapter.failure(`${coding.output}\n${said}`));

    // Collected before the check, so its artifacts (node_modules, a generated lockfile) never reach the commit.
    const files = await changedFiles(work, git, session.secrets);
    if (cut) {
      // Cut off from outside: what the CLI changed until then is work, not waste (12.12.2026: 46 steps and 3.4 million
      // tokens thrown away at the time limit). It goes on like any result; the check says what it is worth.
      const reason = cutOffReason(adapter.label, cut, job.maxSeconds);
      if (typeof files === "string" || !files.length) return fail(`${reason}\n${summary}`);
      summary = cutOffSummary(reason, files.length, summary);
    }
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

/**
 * Answers one question end to end and always removes its folder. The CLI works in the same container as for a ticket,
 * on a fresh checkout; its answer is its last message. What it changed in the tree is counted and thrown away with the
 * folder: an answer never carries files.
 */
export async function runAsk(origin: string, job: AskJob, open: OpenSession, log: (line: string) => void = () => undefined, phase: (name: "source" | "coding") => void = () => undefined, transcript?: CoderTranscript): Promise<AskOutcome> {
  const started = Date.now();
  const folder = await mkdtemp(join(tmpdir(), "ugur-ask-"));
  const user = nodeUser();
  const fail = (text: string, reason?: CoderFailure): AskOutcome => ({ id: job.id, ok: false, text, discarded: 0, durationMs: Date.now() - started, ...(reason ? { reason } : {}) });
  try {
    const adapter = coderById(job.coder);
    if (!adapter) return fail("Dieses CLI kennt der Node nicht.");
    log(`Frage ${job.id.slice(0, 8)}: ${job.repo}@${job.sha.slice(0, 7)} mit ${adapter.label}`);
    const image = await ensureCoderImage(adapter, log);
    if (image) return fail(image);
    phase("source");
    const source = await fetchInto(origin, job, folder);
    if (source) return fail(source);
    const work = join(folder, "work");
    const repository = join(folder, "git");
    await mkdir(repository);
    const git: Git = (args) => exec("docker", gitArgs(work, repository, coderImage(adapter), user, args), { timeoutMs: 180_000 });
    // A baseline, only to say afterwards how many files the CLI touched although it was told not to.
    let baseline = true;
    for (const args of [["init", "-q"], ["add", "-A"], ["commit", "-q", "--no-verify", "--allow-empty", "-m", "baseline"]]) {
      if ((await git(args)).code !== 0) {
        baseline = false;
        break;
      }
    }

    phase("coding");
    const session = await open(adapter);
    if (!session) return fail(`Auf diesem Node ist ${adapter.label} nicht angemeldet (pnpm ugur node coder login ${adapter.id}).`, "auth");
    const missing = await localProblem(adapter, session);
    if (missing) return fail(missing, "auth");
    const coding = await runCoder({
      folder: work, container: `ugur-ask-${job.id.slice(0, 8)}`, adapter, session, tier: job.tier ?? "standard", model: job.model, prompt: job.prompt, maxSeconds: job.maxSeconds, log,
      onLine: (line) => {
        if (line.items.length) transcript?.items(line.items);
        if (line.delta) transcript?.delta(line.delta);
      },
    }).finally(() => session.close());
    log(`  ${adapter.label}: ${coding.timedOut ? "Zeit abgelaufen" : `Exit ${coding.code}`}`);
    const said = coding.result?.text || coding.output;
    const text = redactOutput(said).slice(-24_000);
    if (coding.silent || coding.timedOut) return fail(cutOffReason(adapter.label, coding.silent ? "silence" : "time", job.maxSeconds));
    if (coding.code !== 0 || coding.result?.ok === false) return fail(text.slice(-2_000), coding.failure ?? adapter.failure(`${coding.output}\n${said}`));
    // The sign-in never leaves this machine, not even quoted in an answer.
    if (session.secrets.some((secret) => said.includes(secret))) return fail("Die Anmeldung der CLI steht in der Antwort. Nichts übernommen.");
    return { id: job.id, ok: true, text, discarded: baseline ? await changedCount(git) : 0, durationMs: Date.now() - started };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  } finally {
    await rm(folder, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** How many files differ from the checkout; their content is never read. */
async function changedCount(git: Git): Promise<number> {
  if ((await git(["add", "-A"])).code !== 0) return 0;
  const status = await git(["diff", "--cached", "--name-only", "--no-renames", "-z"]);
  if (status.code !== 0) return 0;
  return status.stdout.split("\0").filter((path) => path && !path.startsWith("node_modules/") && !path.includes("/node_modules/")).length;
}
