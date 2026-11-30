import type { StepResult } from "../workstation/port.ts";

/**
 * The seam to one registered local node (ADR 0042). Presence comes over its WebSocket; since L1 a node can also run
 * a check job (local-developer-plan.md): the platform names the steps, the node runs them in a fresh container and
 * sends the result back over the same socket.
 */
export interface NodeSessionPort {
  fetch(request: Request): Promise<Response>;
  revoke(): Promise<void>;
  /** Sends the job to the connected node and waits for its result; null when no authenticated socket is open. */
  run(job: NodeJob): Promise<NodeJobResult | null>;
  /** Hands an implementation job to the node without waiting (it runs for minutes); false when the node is not connected. */
  dispatch(job: ImplementJob): Promise<boolean>;
}

export function nodeSessionName(nodeId: string): string {
  return `node:${nodeId}`;
}

/** Package managers a node may start; every step's argv begins with one of them, never with a shell. */
export const NODE_PROGRAMS = ["pnpm", "npm", "yarn"] as const;
export type NodeProgram = (typeof NODE_PROGRAMS)[number];

/** One step as the platform decided it: from the allowlist in workstation/commands.ts, never from a model. */
export interface NodeStep {
  name: string;
  argv: string[];
  timeoutSeconds: number;
  /** Only installing may reach the network (package registries); every other step runs without one. */
  network: boolean;
}

/** Version 1 of the job contract. The node refuses anything else. */
export interface NodeJob {
  version: 1;
  id: string;
  repo: string;
  /** Exact commit; the node checks out nothing else. */
  sha: string;
  steps: NodeStep[];
  /** Wall time of the whole job; the node kills its container after it. */
  maxSeconds: number;
  maxOutputChars: number;
  /**
   * Where the node fetches the source archive: a path on the API it is connected to (the node adds its own origin,
   * so a job can never send it elsewhere), with this job's one-time token. Never GitHub itself.
   */
  source: { path: string; token: string };
}

export interface NodeJobResult {
  id: string;
  ok: boolean;
  /** "source", a step name, or "timeout". */
  failedAt: string | null;
  steps: StepResult[];
  durationMs: number;
}

/** Validates a step list against the contract; used by the platform before sending and by the node before running. */
export function validSteps(steps: unknown): steps is NodeStep[] {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 4) return false;
  return steps.every((step) => {
    if (!step || typeof step !== "object") return false;
    const { name, argv, timeoutSeconds, network } = step as Record<string, unknown>;
    return (
      typeof name === "string" && /^[a-z]{1,20}$/.test(name) &&
      Array.isArray(argv) && argv.length >= 2 && argv.length <= 8 &&
      NODE_PROGRAMS.includes(argv[0] as NodeProgram) &&
      argv.every((part) => typeof part === "string" && /^[A-Za-z0-9@._:=/-]{1,60}$/.test(part)) &&
      typeof timeoutSeconds === "number" && timeoutSeconds > 0 && timeoutSeconds <= 600 &&
      typeof network === "boolean"
    );
  });
}

/** Coding CLIs a node may run as the developer (local-developer-plan.md, L3). Codex follows as a second adapter. */
export const NODE_CODERS = ["claude"] as const;
export type NodeCoder = (typeof NODE_CODERS)[number];

/**
 * An implementation job (L3): the coding CLI works on a fresh checkout of `sha` in a container, the node returns the
 * changed files and its own check of them. The node never pushes; the platform commits through the GitHub App.
 */
export interface ImplementJob {
  version: 1;
  kind: "implement";
  id: string;
  repo: string;
  sha: string;
  coder: NodeCoder;
  /** Ticket, criteria, handoffs and rules, as the cloud developer would get them. */
  prompt: string;
  maxSeconds: number;
  source: { path: string; token: string };
}

export interface ChangedFile {
  path: string;
  content?: string;
  delete?: boolean;
}

export interface ImplementResult {
  id: string;
  ok: boolean;
  /** What the CLI said at the end, including its "Übergabe:". */
  summary: string;
  files: ChangedFile[];
  /** The node's check of the changed tree: install and the "check" script, or no_check without one. */
  verify: { state: "passed" | "failed" | "no_check"; steps: StepResult[] };
  durationMs: number;
}

export function validImplementJob(value: unknown): value is ImplementJob {
  if (!value || typeof value !== "object") return false;
  const job = value as Record<string, unknown>;
  const source = job.source as Record<string, unknown> | undefined;
  return (
    job.version === 1 && job.kind === "implement" &&
    typeof job.id === "string" && /^[0-9a-f-]{36}$/.test(job.id) &&
    typeof job.repo === "string" && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(job.repo) &&
    typeof job.sha === "string" && /^[0-9a-f]{40}$/.test(job.sha) &&
    NODE_CODERS.includes(job.coder as NodeCoder) &&
    typeof job.prompt === "string" && job.prompt.length > 0 && job.prompt.length <= 60_000 &&
    typeof job.maxSeconds === "number" && job.maxSeconds > 0 && job.maxSeconds <= 3_600 &&
    !!source && typeof source.path === "string" && /^\/api\/nodes\/jobs\/[0-9a-f-]{36}\/source$/.test(source.path) &&
    typeof source.token === "string" && /^[0-9a-f]{64}$/.test(source.token)
  );
}
