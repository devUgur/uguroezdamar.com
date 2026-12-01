import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { REPO_ROOT } from "./exec.ts";
import type { Stage } from "./stages.ts";

const CLI_SOURCE = resolve(REPO_ROOT, "tooling/cli/src");

/** When the newest file of the CLI was written (ms); 0 when it cannot be read. */
function codeChangedAt(directory: string): number {
  try {
    return readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .reduce((newest, entry) => Math.max(newest, statSync(join(entry.parentPath, entry.name)).mtimeMs), 0);
  } catch {
    return 0;
  }
}

/**
 * Whether an agent started at `startedAt` runs older code than the checkout has. A pull changes the files, not the
 * running process: it keeps its old behaviour until it is started again.
 */
export const agentOutdated = (startedAt: number, directory = CLI_SOURCE): boolean => codeChangedAt(directory) > startedAt;

export const restartHint = (stage: Stage): string => `Im Terminal des Agenten Ctrl+C, dann: pnpm ugur node start --stage ${stage}`;
