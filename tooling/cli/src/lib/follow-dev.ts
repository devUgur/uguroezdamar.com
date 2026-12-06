import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

/** How often the checkout looks for new commits. */
const INTERVAL_MS = 20_000;

export type FollowResult =
  | { kind: "current" | "elsewhere" }
  | { kind: "updated"; from: string; to: string; lockfile: boolean }
  /** Own commits or own changes in the same files: nothing is touched. */
  | { kind: "kept"; remote: string };

async function git(cwd: string, ...args: string[]): Promise<string> {
  // Never asks for a password: without access the checkout simply stays as it is.
  const { stdout } = await execute("git", args, { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, windowsHide: true });
  return stdout.trim();
}

/**
 * Brings a checkout of dev to what others pushed, only ever forward: git itself refuses when there are commits of one's
 * own or uncommitted changes in the same files, and then everything stays untouched.
 */
export async function followOnce(cwd: string): Promise<FollowResult> {
  if ((await git(cwd, "rev-parse", "--abbrev-ref", "HEAD")) !== "dev") return { kind: "elsewhere" };
  await git(cwd, "fetch", "--quiet", "origin", "dev");
  const [from, to] = await Promise.all([git(cwd, "rev-parse", "HEAD"), git(cwd, "rev-parse", "FETCH_HEAD")]);
  if (from === to || (await git(cwd, "merge-base", from, to)) === to) return { kind: "current" };
  try {
    await git(cwd, "merge", "--ff-only", "--quiet", to);
  } catch {
    return { kind: "kept", remote: to };
  }
  const changed = await git(cwd, "diff", "--name-only", from, to);
  return { kind: "updated", from, to, lockfile: changed.split("\n").includes("pnpm-lock.yaml") };
}

/** Waits, but not longer than the local apps run. */
function pause(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, INTERVAL_MS);
    signal.addEventListener("abort", done);
  });
}

/**
 * While the local apps run, every push to dev appears in them by itself: the dev servers see the changed files.
 * UGUR_FOLLOW=off leaves the checkout alone.
 */
export async function followDev(cwd: string, signal: AbortSignal): Promise<void> {
  if (process.env.UGUR_FOLLOW === "off") return;
  let told = "";
  while (!signal.aborted) {
    try {
      const result = await followOnce(cwd);
      if (result.kind === "updated") {
        console.log(`[dev] New on dev: ${result.from.slice(0, 7)} → ${result.to.slice(0, 7)}`);
        if (result.lockfile) {
          console.log("[dev] Dependencies changed, installing …");
          await execute("pnpm", ["install", "--frozen-lockfile"], { cwd, shell: process.platform === "win32", windowsHide: true });
        }
      }
      if (result.kind === "kept" && told !== result.remote) {
        told = result.remote;
        console.warn(`[dev] dev has moved on (${result.remote.slice(0, 7)}), but this checkout has changes of its own there. It stays as it is.`);
      }
    } catch (error) {
      // Offline or no access: the next round tries again, and nobody needs to read it every time.
      const message = error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error);
      if (told !== message) console.warn(`[dev] Cannot follow dev: ${message}`);
      told = message;
    }
    await pause(signal);
  }
}
