import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { followOnce } from "../tooling/cli/src/lib/follow-dev.ts";

/** Two checkouts of one repository: `theirs` pushes, `mine` runs the local apps and follows. */
let root: string;
let mine: string;
let theirs: string;

const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "core.autocrlf=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const push = (file: string, text: string) => {
  writeFileSync(join(theirs, file), text);
  git(theirs, "add", "-A");
  git(theirs, "commit", "-qm", file);
  git(theirs, "push", "-q", "origin", "dev");
};
const read = (file: string) => readFileSync(join(mine, file), "utf8");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "follow-"));
  mine = join(root, "mine");
  theirs = join(root, "theirs");
  const origin = join(root, "origin.git");
  git(root, "init", "-q", "--bare", "-b", "dev", origin);
  git(root, "clone", "-q", origin, theirs);
  git(theirs, "checkout", "-qB", "dev");
  push("a.txt", "one");
  git(root, "clone", "-q", "-b", "dev", origin, mine);
  git(mine, "config", "core.autocrlf", "false");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("following dev", () => {
  it("brings a checkout to what others pushed and says when dependencies changed", async () => {
    expect(await followOnce(mine)).toEqual({ kind: "current" });
    push("a.txt", "two");
    expect(await followOnce(mine)).toMatchObject({ kind: "updated", lockfile: false });
    expect(read("a.txt")).toBe("two");
    push("pnpm-lock.yaml", "x");
    expect(await followOnce(mine)).toMatchObject({ kind: "updated", lockfile: true });
  });

  it("keeps uncommitted work: in other files it stays beside the update, in the same file it blocks it", async () => {
    writeFileSync(join(mine, "b.txt"), "mine");
    push("a.txt", "two");
    expect(await followOnce(mine)).toMatchObject({ kind: "updated" });
    expect(read("b.txt")).toBe("mine");
    writeFileSync(join(mine, "a.txt"), "half done");
    push("a.txt", "three");
    expect(await followOnce(mine)).toMatchObject({ kind: "kept" });
    expect(read("a.txt")).toBe("half done");
  });

  it("leaves own commits and other branches alone", async () => {
    git(mine, "commit", "-qm", "own", "--allow-empty");
    expect(await followOnce(mine)).toEqual({ kind: "current" });
    push("a.txt", "two");
    expect(await followOnce(mine)).toMatchObject({ kind: "kept" });
    git(mine, "checkout", "-qb", "other");
    expect(await followOnce(mine)).toEqual({ kind: "elsewhere" });
  });
});
