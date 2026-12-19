import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { REPO_ROOT } from "../lib/exec.ts";

/**
 * The vault's client for repositories outside this one (ADR 0078): one file without dependencies. A repository
 * carries a copy; this puts it there and says whether a copy is still the current one.
 */
export const CLIENT_SOURCE = join(REPO_ROOT, "tooling", "vars-client", "ugur-vars.mjs");
/** Where a repository keeps its copy. */
export const CLIENT_PATH = "tooling/ugur-vars.mjs";

export const CLIENT_USAGE = `Usage: pnpm ugur vars client <command>

  install <ordner> [--apply]   Write or update ${CLIENT_PATH} in another repository's checkout
  check <ordner>               Whether its copy is the current one

Then, in that repository:  node ${CLIENT_PATH} run development -- <befehl>`;

const digest = (text: string) => createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");

export type CopyState = "missing" | "current" | "outdated";

/** How a repository's copy compares with the client here; line endings do not count. */
export function copyState(folder: string, source = CLIENT_SOURCE): CopyState {
  const target = join(folder, CLIENT_PATH);
  if (!existsSync(target)) return "missing";
  return digest(readFileSync(target, "utf8")) === digest(readFileSync(source, "utf8")) ? "current" : "outdated";
}

/** The checkout to write to, or a message: it must be a git checkout and not this repository. */
export function targetFolder(word: string | undefined, root = REPO_ROOT): { folder: string } | { error: string } {
  if (!word) return { error: CLIENT_USAGE };
  const folder = resolve(word);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) return { error: `Kein Ordner: ${folder}` };
  const inside = relative(root, folder);
  if (inside === "" || (!inside.startsWith("..") && !/^[A-Za-z]:/.test(inside))) return { error: `Dieses Repository nutzt \`pnpm ugur vars run\`; der Client ist für andere Repositories.` };
  if (!existsSync(join(folder, ".git"))) return { error: `${folder} ist kein Git-Checkout.` };
  return { folder };
}

export function installClient(folder: string, source = CLIENT_SOURCE): string {
  const target = join(folder, CLIENT_PATH);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, readFileSync(source, "utf8").replaceAll("\r\n", "\n"));
  return target;
}

export function varsClient(words: string[], apply: boolean): number {
  const [action, word] = words;
  if (action !== "install" && action !== "check") return console.error(CLIENT_USAGE), 1;
  const target = targetFolder(word);
  if ("error" in target) return console.error(target.error), 1;
  const state = copyState(target.folder);
  const where = join(target.folder, CLIENT_PATH);
  if (action === "check") {
    console.log(state === "current" ? `✓ ${where} ist aktuell.` : state === "missing" ? `✗ ${where} fehlt. pnpm ugur vars client install ${word} --apply` : `✗ ${where} ist veraltet oder von Hand geändert. pnpm ugur vars client install ${word} --apply`);
    return state === "current" ? 0 : 1;
  }
  if (state === "current") return console.log(`✓ ${where} ist schon aktuell.`), 0;
  if (!apply) return console.log(`Würde ${where} ${state === "missing" ? "anlegen" : "ersetzen"}. Mit --apply ausführen.`), 0;
  installClient(target.folder);
  console.log(`${where} ${state === "missing" ? "angelegt" : "ersetzt"}. Dort committen; ein Lese-Token: pnpm ugur vars token create <projekt> <stufe> <name> --local --apply`);
  return 0;
}
