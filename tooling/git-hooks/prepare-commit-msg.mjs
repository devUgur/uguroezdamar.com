// ADR 0062, N4: the ticket of a commit, written as a Git trailer. No dependencies, and it never blocks a commit:
// every failure ends in exit code 0 with the message as it was.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const KEY = /^[A-Z][A-Z0-9]{1,5}-[1-9]\d{0,6}$/;

/** Whether the message (without Git's comment lines) names any ticket key already. */
export function namesTicket(message) {
  const text = message.split("\n").filter((line) => !line.startsWith("#")).join("\n");
  return /(?<![\p{L}\p{N}_\-#.@])[A-Za-z][A-Za-z0-9]{1,5}-[1-9]\d{0,6}(?![\p{L}\p{N}_])/u.test(text);
}

/** The ticket for this commit: the one chosen with `pnpm ugur ticket`, else the one in the branch name. */
export function ticketFor(configured, branch) {
  const chosen = (configured ?? "").trim().toUpperCase();
  if (KEY.test(chosen)) return chosen;
  const match = /^([A-Za-z][A-Za-z0-9]{1,5}-[1-9]\d{0,6})(?:[-_.].*)?$/.exec((branch ?? "").split("/").pop() ?? "");
  return match ? match[1].toUpperCase() : null;
}

/** Sources of a message the hook leaves alone: merges, squashes and amends (-c/--amend) keep their text. */
export const SKIPPED_SOURCES = new Set(["merge", "squash", "commit"]);

function git(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

function main([file, source]) {
  if (!file || SKIPPED_SOURCES.has(source ?? "")) return;
  if (namesTicket(readFileSync(file, "utf8"))) return;
  const key = ticketFor(git(["config", "--get", "ugur.ticket"]), git(["symbolic-ref", "--quiet", "--short", "HEAD"]));
  if (!key) return;
  git(["interpret-trailers", "--in-place", "--if-exists", "doNothing", "--trailer", `Refs: ${key}`, file]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch {
    // A hook that fails must not cost the commit.
  }
}
