#!/usr/bin/env node
// ugur-vars: reads the variables of one project and one stage from the platform's vault with a read token and starts
// a command with them (ADR 0078). One file, no dependencies, Node 20 or newer: a repository outside the platform
// carries a copy (`pnpm ugur vars client install <ordner>` in uguroezdamar.com writes and updates it).
//
// The values exist in the started process and nowhere else: no file, no output. The token comes from the environment
// (UGUR_VARS_TOKEN_<STUFE>, UGUR_VARS_TOKEN) or from the user's own token file outside every repository.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CLIENT_VERSION = 2;
export const DEFAULT_API = "https://api.uguroezdamar.com";
export const STAGES = ["development", "preview", "production"];
const ALIASES = { dev: "development", prod: "production" };
const TOKEN = /^ugvar_[0-9a-f]{64}$/;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class VarsError extends Error {}

/** development | preview | production, from the word a person types; null when it is none. */
export function stageOf(word) {
  const stage = ALIASES[word] ?? word;
  return STAGES.includes(stage) ? stage : null;
}

/** The API's origin. A token only travels encrypted, or to this machine. */
export function apiOf(url = process.env.UGUR_API_URL || DEFAULT_API) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new VarsError(`Keine gültige Adresse der API: ${url}`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) throw new VarsError("Die API muss über https erreichbar sein.");
  return parsed.origin;
}

/** The project a repository belongs to: `project` in its .github/platform.json, looked up from the folder upwards. */
export function projectOf(cwd = process.cwd()) {
  if (process.env.UGUR_PROJECT) return process.env.UGUR_PROJECT;
  for (let folder = resolve(cwd); ; folder = dirname(folder)) {
    const file = join(folder, ".github", "platform.json");
    if (existsSync(file)) {
      try {
        const project = JSON.parse(readFileSync(file, "utf8")).project;
        return typeof project === "string" && project ? project : null;
      } catch {
        return null;
      }
    }
    if (dirname(folder) === folder) return null;
  }
}

/** The user's own tokens, outside every repository. UGUR_VARS_TOKEN_FILE moves it. */
export const tokenFile = () => process.env.UGUR_VARS_TOKEN_FILE || join(homedir(), ".ugur", "vars-tokens.json");

function readTokenFile(path) {
  if (!existsSync(path)) return { version: 1, tokens: {} };
  try {
    const data = JSON.parse(readFileSync(path, "utf8"));
    return data && typeof data.tokens === "object" && data.tokens ? { version: 1, tokens: data.tokens } : { version: 1, tokens: {} };
  } catch {
    throw new VarsError(`Die Token-Datei ${path} ist nicht lesbar.`);
  }
}

const slot = (api, project, stage) => `${api} ${project} ${stage}`;

/** Keeps a token for one API, project and stage in the user's token file; null removes it. */
export function storeToken({ api, project, stage, token, expiresAt = null, path = tokenFile() }) {
  if (token !== null && !TOKEN.test(token)) throw new VarsError("Das ist kein Lese-Token (ugvar_…).");
  const data = readTokenFile(path);
  if (token === null) delete data.tokens[slot(api, project, stage)];
  else data.tokens[slot(api, project, stage)] = { token, expiresAt };
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  // An existing file keeps its mode on write; the owner alone reads it. No effect on Windows, where the profile folder guards it.
  chmodSync(path, 0o600);
  return path;
}

/** The token for a stage: the environment first (CI), then the user's token file. */
export function tokenFor({ api, project, stage, env = process.env, path = tokenFile() }) {
  const fromEnv = env[`UGUR_VARS_TOKEN_${stage.toUpperCase()}`] || env.UGUR_VARS_TOKEN;
  if (fromEnv) return { token: fromEnv.trim(), source: "Umgebung" };
  if (!project) return null;
  const entry = readTokenFile(path).tokens[slot(api, project, stage)];
  return entry?.token ? { token: entry.token, source: "Token-Datei", expiresAt: entry.expiresAt ?? null } : null;
}

async function ask(api, token, query) {
  if (!TOKEN.test(token)) throw new VarsError("Das hinterlegte Token ist kein Lese-Token (ugvar_…).");
  let response;
  try {
    response = await fetch(`${api}/api/variables/export${query}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new VarsError(`Die API unter ${api} ist nicht erreichbar.`);
  }
  const body = await response.json().catch(() => null);
  if (response.status === 401) throw new VarsError("Das Lese-Token ist ungültig, widerrufen oder abgelaufen.");
  if (!response.ok || !body) throw new VarsError(`Die API lehnt ab (HTTP ${response.status}${typeof body?.error === "string" ? `: ${body.error}` : ""}).`);
  return body;
}

function need({ stage, project, api, env, path }) {
  const origin = apiOf(api);
  const found = tokenFor({ api: origin, project, stage, env, path });
  if (!found) throw new VarsError(`Kein Lese-Token für ${project ?? "dieses Projekt"} (${stage}). In CI: UGUR_VARS_TOKEN_${stage.toUpperCase()} setzen. Lokal: \`node ${basename()} login ${stage}\`.`);
  return { origin, token: found.token };
}

const basename = () => (process.argv[1] ? process.argv[1].split(/[\\/]/).pop() : "ugur-vars.mjs");

// A token is for one stage. One that answers for another stage would start a dev command with production values.
function sameStage(body, stage) {
  if (body.stage !== stage) throw new VarsError(`Das Token gilt für ${body.stage}, verlangt ist ${stage}.`);
  const left = daysLeft(body.expiresAt);
  // Said on the error stream, so a command's own output stays what it is.
  if (left !== null && left <= WARN_DAYS) console.error(`Hinweis: Das Lese-Token für ${body.project} (${stage}) läuft in ${left} ${left === 1 ? "Tag" : "Tagen"} ab. Erneuern: pnpm ugur vars token renew.`);
  return body;
}

const WARN_DAYS = 14;
/** Whole days until a token runs out; null where the API does not say. */
export function daysLeft(expiresAt, now = Date.now()) {
  return typeof expiresAt === "number" ? Math.max(0, Math.floor((expiresAt * 1000 - now) / 86_400_000)) : null;
}

/** The variables of a stage, by name. For use from a project's own tooling; nothing is printed or written. */
export async function readVariables({ stage, project = projectOf(), api, env = process.env, path = tokenFile() }) {
  const { origin, token } = need({ stage, project, api, env, path });
  const body = sameStage(await ask(origin, token, ""), stage);
  return { project: body.project, stage: body.stage, variables: body.variables ?? {} };
}

/** The names a stage would deliver, without a value leaving the vault. */
export async function readNames({ stage, project = projectOf(), api, env = process.env, path = tokenFile() }) {
  const { origin, token } = need({ stage, project, api, env, path });
  const body = sameStage(await ask(origin, token, "?names=1"), stage);
  return { project: body.project, stage: body.stage, names: body.names ?? [] };
}

const quote = (arg) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `"${arg.replaceAll('"', '\\"')}"`);

/** Starts the command with the stage's variables in its environment, and without the token. Returns its exit code. */
export async function runWith(options, command, args) {
  const { variables } = await readVariables(options);
  const env = { ...(options.env ?? process.env) };
  for (const key of Object.keys(env)) if (key.startsWith("UGUR_VARS_TOKEN")) delete env[key];
  for (const [name, value] of Object.entries(variables)) if (NAME.test(name) && typeof value === "string") env[name] = value;
  const windows = process.platform === "win32";
  // On Windows through the shell, so that .cmd shims (pnpm, npm) resolve.
  const result = spawnSync(windows ? [command, ...args].map(quote).join(" ") : command, windows ? [] : args, { env, stdio: "inherit", shell: windows, cwd: options.cwd });
  if (result.error) throw new VarsError(`Der Befehl ${command} ließ sich nicht starten.`);
  return result.status ?? 1;
}

const USAGE = `ugur-vars ${CLIENT_VERSION}: Variablen eines Projekts aus dem Tresor der Plattform

  run <stufe> -- <befehl>   Befehl mit den Variablen der Stufe starten (nur für diesen Prozess)
  names <stufe>             Welche Namen die Stufe liefert, ohne Werte
  login <stufe>             Lese-Token von der Standardeingabe in der eigenen Token-Datei ablegen
  logout <stufe>            Es dort wieder entfernen

  stufe: development (dev) | preview | production (prod)
  --project <id>            Projekt; sonst "project" aus .github/platform.json oder UGUR_PROJECT
  --api <url>               API der Plattform; sonst UGUR_API_URL oder ${DEFAULT_API}

  Token: UGUR_VARS_TOKEN_<STUFE> oder UGUR_VARS_TOKEN aus der Umgebung, sonst die Token-Datei (${"~/.ugur/vars-tokens.json"}).`;

async function readStdin() {
  let text = "";
  for await (const chunk of process.stdin) text += chunk;
  return text.trim();
}

export async function main(argv) {
  const cut = argv.indexOf("--");
  const own = cut === -1 ? argv : argv.slice(0, cut);
  const rest = cut === -1 ? [] : argv.slice(cut + 1);
  const flags = {};
  const words = [];
  for (let index = 0; index < own.length; index += 1) {
    const word = own[index];
    if (word === "--project" || word === "--api") flags[word.slice(2)] = own[++index];
    else words.push(word);
  }
  const [action, stageWord] = words;
  if (!action || action === "help" || action === "--help" || action === "-h") return console.log(USAGE), action ? 0 : 1;
  if (action === "version") return console.log(String(CLIENT_VERSION)), 0;
  const stage = stageOf(stageWord);
  if (!["run", "names", "login", "logout"].includes(action) || !stage) return console.error(USAGE), 1;
  const options = { stage, project: flags.project ?? projectOf(), api: flags.api };
  try {
    if (action === "login" || action === "logout") {
      if (!options.project) throw new VarsError('Welches Projekt? --project <id> oder "project" in .github/platform.json.');
      const token = action === "login" ? await readStdin() : null;
      const path = storeToken({ api: apiOf(options.api), project: options.project, stage, token });
      console.log(action === "login" ? `Lese-Token für ${options.project} (${stage}) abgelegt in ${path}.` : `Lese-Token für ${options.project} (${stage}) entfernt.`);
      return 0;
    }
    if (action === "names") {
      const { project, names } = await readNames(options);
      console.log(`${project}, ${stage}: ${names.length} Variablen`);
      for (const name of names) console.log(`  ${name}`);
      return 0;
    }
    if (!rest.length) return console.error("Welcher Befehl? ugur-vars run <stufe> -- <befehl>"), 1;
    return await runWith(options, rest[0], rest.slice(1));
  } catch (error) {
    if (!(error instanceof VarsError)) throw error;
    console.error(`✗ ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
