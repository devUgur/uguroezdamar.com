import { execFile } from "node:child_process";

/**
 * What Docker on this machine answered. "unknown" is no answer in time: a machine under load (image build, dev servers)
 * takes longer than usual, which says nothing about whether Docker runs.
 */
export type DockerAnswer = { state: "running"; rootless: boolean } | { state: "stopped" } | { state: "unknown" };

export interface DockerState {
  available: boolean;
  rootless: boolean;
}

const ANSWER_MS = 15_000;

/** The meaning of one `docker info`. */
export function dockerAnswer(error: { killed?: boolean } | null, stdout: string): DockerAnswer {
  if (error) return { state: error.killed ? "unknown" : "stopped" };
  try {
    const options: unknown = JSON.parse(stdout.trim());
    // Without a daemon the client alone may print null.
    if (!Array.isArray(options)) return { state: "stopped" };
    return { state: "running", rootless: options.some((option) => typeof option === "string" && option.toLowerCase().includes("rootless")) };
  } catch {
    return { state: "stopped" };
  }
}

/** Asks Docker without blocking the process: the node's connection goes on while it waits. */
export function askDocker(timeout = ANSWER_MS): Promise<DockerAnswer> {
  return new Promise((resolve) => {
    execFile("docker", ["info", "--format", "{{json .SecurityOptions}}"], { encoding: "utf8", timeout, windowsHide: true }, (error, stdout) => {
      resolve(dockerAnswer(error, stdout));
    });
  });
}

/** So many questions in a row without an answer mean a daemon that hangs, not a busy machine. */
const PATIENCE = 3;

/**
 * Docker as the node reports it. A clear answer counts at once; a missing one keeps what was known, until it is
 * missing too often. One question at a time, however many ask.
 */
export class DockerWatch {
  private readonly ask: () => Promise<DockerAnswer>;
  private known: DockerState = { available: false, rootless: false };
  private unanswered = 0;
  private pending: Promise<void> | null = null;

  // No parameter property: the CLI runs with Node's type stripping, which does not support them.
  constructor(ask: () => Promise<DockerAnswer> = askDocker) {
    this.ask = ask;
  }

  /** The last known state, without asking. */
  get current(): DockerState {
    return this.known;
  }

  async look(): Promise<DockerState> {
    this.pending ??= this.ask()
      .then((answer) => this.take(answer))
      .finally(() => { this.pending = null; });
    await this.pending;
    return this.known;
  }

  private take(answer: DockerAnswer): void {
    if (answer.state === "unknown") {
      this.unanswered += 1;
      if (this.unanswered < PATIENCE) return;
    } else {
      this.unanswered = 0;
    }
    this.known = answer.state === "running" ? { available: true, rootless: answer.rootless } : { available: false, rootless: false };
  }
}
