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
