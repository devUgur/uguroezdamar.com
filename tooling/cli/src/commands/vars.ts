import { daysLeft, storeToken } from "../../../vars-client/ugur-vars.mjs";
import { agentApi, agentApiTarget } from "../lib/agent-api.ts";
import { run } from "../lib/exec.ts";
import { askHidden } from "../lib/prompt.ts";
import type { Stage } from "../lib/stages.ts";
import { varsBackup } from "./vars-backup.ts";
import { varsClient } from "./vars-client.ts";
import { varsGroup } from "./vars-group.ts";

/**
 * `pnpm ugur vars …` (ADR 0065): the variables of the projects the agents work on, kept in the vault of the agent API.
 * Not this platform's own secrets: those stay in Infisical (`pnpm ugur secrets`). A value is typed into a hidden
 * prompt or piped in, never an argument, and nothing here prints one or writes a file. `--stage dev|prod` picks the
 * API; the stage of a variable (all, development, preview, production) is a word of the command.
 */
const OWNER = ["variables:write"];
const USAGE = `Usage: pnpm ugur vars <command> [--stage dev|prod]

  ls <projekt>                          Names per stage and where each value comes from
  set <projekt> <NAME> [<stufe>]        Value from a hidden prompt or stdin (default stage: all)
      [--plain] [--test]                --plain: configuration, readable in the Office; --test: a test value only
  rm <projekt> <NAME> <stufe> --apply   Remove a variable of the project with its versions
  diff <projekt> <stufe> <stufe>        Compare two stages by name and by value (no value is shown)
  check <projekt>                       Names missing on a stage, and test values on production; exit 1 when it finds one
  run <projekt> <stufe> -- <befehl>     Run a command with the stage's variables, for that process only
  import <projekt> <stufe> --apply      NAME=value lines from stdin (e.g. infisical export | …)
  token ls <projekt>                    Read tokens for CI
  token create <projekt> <stufe> <name> --repo <owner>/<repo> [--days 90] --apply
                                        Creates a token and stores it as the Actions secret UGUR_VARS_TOKEN_<STUFE>
                                        of that repository; it is never shown here (the Office shows one once)
  token create <projekt> <stufe> <name> --local [--days 90] --apply
                                        Creates a token and keeps it in your own token file (~/.ugur/vars-tokens.json),
                                        for the client in another repository on this machine (ADR 0078)
  token renew <projekt> <id> --repo <owner>/<repo> | --local [--days 90] [--grace 24] --apply
                                        A successor with the same stage, purpose and scope, put where the old one was;
                                        the old one keeps working for --grace hours (0: ends now) (ADR 0080)
  token … [--purpose ci|deploy|agent|local] [--only "CLOUDFLARE_*,SITE_URL"]
                                        On create: what the access is for, and the names it may read (default: all)
  token revoke <projekt> <id> --apply
  group ls|create|set|rm|attach|detach  Shared groups: one value for several projects (pnpm ugur vars group)
  client install|check <ordner>         The client for repositories outside this one (pnpm ugur vars client)
  sync <projekt> [<stufe>] [--apply]    Pass the variables on to the Vercel project of each app (ADR 0077); without
                                        --apply it lists what it would set and remove. Needs VERCEL_TOKEN in the vault
  sync <projekt> auto on|off [<stufe> …]  Let the platform pass changes on by itself (default: all three stages)
  backup init|ls|now|pull|verify|restore  Backups of the whole vault, sealed (pnpm ugur vars backup for details)

  <stufe>: all | development | preview | production (dev and prod are understood)`;

const VAULT_STAGES = ["all", "development", "preview", "production"] as const;
type VaultStage = (typeof VAULT_STAGES)[number];
const ALIASES: Record<string, VaultStage> = { dev: "development", prod: "production", alle: "all" };
const NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;

export function vaultStage(value: string | undefined): VaultStage | null {
  const stage = ALIASES[(value ?? "").toLowerCase()] ?? (value ?? "").toLowerCase();
  return (VAULT_STAGES as readonly string[]).includes(stage) ? (stage as VaultStage) : null;
}

interface Origin {
  from: "project" | "group";
  stage: VaultStage;
  groupName?: string;
}

/** Where a value comes from, in a few characters: "eigen", "alle", "Gruppe Sentry". */
export function originLabel(origin: Origin | null, target: string): string {
  if (!origin) return "–";
  if (origin.from === "group") return `Gruppe ${origin.groupName ?? "?"}`;
  return origin.stage === target ? "eigen" : "alle";
}

/**
 * NAME=value lines as `infisical export` and shell files write them: comments and blank lines are skipped, `export `
 * and one pair of surrounding quotes are dropped. Lines that are no assignment come back as their line number.
 */
export function parseAssignments(text: string): { values: Map<string, string>; invalid: number[] } {
  const values = new Map<string, string>();
  const invalid: number[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const match = line.replace(/^export\s+/, "").match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    const name = match?.[1]?.toUpperCase() ?? "";
    if (!match || !NAME.test(name)) return void invalid.push(index + 1);
    const value = match[2] ?? "";
    const quoted = value.match(/^"(.*)"$/) ?? value.match(/^'(.*)'$/);
    const unquoted = quoted ? (value.startsWith('"') ? (quoted[1] ?? "").replaceAll("\\n", "\n").replaceAll('\\"', '"') : (quoted[1] ?? "")) : value;
    if (unquoted) values.set(name, unquoted);
    else invalid.push(index + 1);
  });
  return { values, invalid };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** A value from a hidden prompt, or from stdin when it is piped in. */
export async function readValue(question: string): Promise<string | null> {
  return process.stdin.isTTY ? askHidden(question) : (await readStdin()).replace(/\r?\n$/, "");
}

export function fail(result: { status: number; body: { error?: string } } | null): number {
  if (result) console.error(result.body.error ?? `Die Agenten-API antwortet mit HTTP ${result.status}. Ist der Tresor schon ausgeliefert?`);
  return 1;
}

/** The project's id from its id or its key (RC, ugr); null with a message when the API knows neither. */
export async function projectId(stage: Stage, wanted: string | undefined): Promise<string | null> {
  if (!wanted) {
    console.error(USAGE);
    return null;
  }
  const list = await agentApi<{ id: string; key: string | null; name: string }[] & { error?: string }>(stage, "/api/projects");
  if (!list || list.status !== 200) return fail(list), null;
  const found = list.body.find((project) => project.id === wanted.toLowerCase() || project.key?.toLowerCase() === wanted.toLowerCase());
  if (!found) console.error(`Kein Projekt „${wanted}“ auf ${stage}. Bekannt: ${list.body.map((project) => project.key ?? project.id).join(", ")}`);
  return found?.id ?? null;
}

interface Options {
  plain: boolean;
  test: boolean;
  apply: boolean;
  days?: string;
  repo?: string;
  key?: string;
  file?: string;
  out?: string;
  local?: boolean;
  purpose?: string;
  only?: string;
  grace?: string;
}

export async function vars(stage: Stage, words: string[], passthrough: string[], options: Options): Promise<number> {
  const [action, ...rest] = words;
  if (action === "token") return tokens(stage, rest, options);
  if (action === "backup") return varsBackup(stage, rest, options);
  if (action === "group") return varsGroup(stage, rest, options);
  if (action === "client") return varsClient(rest, options.apply);
  if (!action || !["ls", "check", "set", "rm", "diff", "run", "import", "sync"].includes(action)) {
    console.error(USAGE);
    return 1;
  }
  const id = await projectId(stage, rest[0]);
  if (!id) return 1;
  const base = `/api/projects/${id}/variables`;

  if (action === "sync") return sync(stage, id, rest.slice(1), options.apply);

  if (action === "ls") {
    const result = await agentApi<{ matrix: { name: string; stages: Record<string, { origin: Origin; kind: string; test: boolean } | null> }[]; groups: { name: string }[]; error?: string }>(stage, base, { scopes: OWNER });
    if (!result || result.status !== 200) return fail(result);
    const { matrix, groups } = result.body;
    console.log(`${id} auf ${stage}: ${matrix.length} ${matrix.length === 1 ? "Variable" : "Variablen"}${groups.length ? `, Gruppen: ${groups.map((group) => group.name).join(", ")}` : ""}\n`);
    const width = Math.max(4, ...matrix.map((row) => row.name.length));
    const targets = VAULT_STAGES.slice(1);
    console.log(`${"NAME".padEnd(width)}  ${targets.map((target) => target.padEnd(18)).join("")}`);
    for (const row of matrix) {
      const first = Object.values(row.stages).find(Boolean);
      const marks = `${first?.kind === "plain" ? " (plain)" : ""}${Object.values(row.stages).some((cell) => cell?.test) ? " (test)" : ""}`;
      console.log(`${row.name.padEnd(width)}  ${targets.map((target) => originLabel(row.stages[target]?.origin ?? null, target).slice(0, 17).padEnd(18)).join("")}${marks}`.trimEnd());
    }
    return 0;
  }

  if (action === "check") {
    const result = await agentApi<{ matrix: MatrixRow[]; error?: string }>(stage, base, { scopes: OWNER });
    if (!result || result.status !== 200) return fail(result);
    const { lines, ok } = stageGaps(result.body.matrix);
    console.log(`${id} auf ${stage}: ${result.body.matrix.length} ${result.body.matrix.length === 1 ? "Variable" : "Variablen"}`);
    for (const line of lines) console.log(line);
    return ok ? 0 : 1;
  }

  if (action === "set") {
    const [, name = "", stageWord] = rest;
    const target = stageWord ? vaultStage(stageWord) : "all";
    if (!NAME.test(name) || !target) {
      console.error("Usage: pnpm ugur vars set <projekt> <NAME> [all|development|preview|production] [--plain] [--test]");
      return 1;
    }
    const typed = await readValue(`${name} (${target}), Wert: `);
    if (!typed) {
      console.error("Kein Wert: nichts geändert.");
      return 1;
    }
    const result = await agentApi<{ outcome?: string; version?: number; error?: string }>(stage, `${base}/${name}`, {
      method: "PUT",
      scopes: OWNER,
      body: { stage: target, value: typed, ...(options.plain ? { kind: "plain" } : {}), ...(options.test ? { test: true } : {}) },
    });
    if (!result || result.status >= 300) return fail(result);
    console.log(`${id}: ${name} (${target}) ${result.body.outcome === "unchanged" ? "unverändert" : `gesetzt, Fassung ${result.body.version}`}`);
    return 0;
  }

  if (action === "rm") {
    const [, name = "", stageWord] = rest;
    const target = vaultStage(stageWord);
    if (!NAME.test(name) || !target) {
      console.error("Usage: pnpm ugur vars rm <projekt> <NAME> <stufe> --apply");
      return 1;
    }
    if (!options.apply) {
      console.log(`Würde ${name} (${target}) aus ${id} auf ${stage} entfernen, mit allen Fassungen. Mit --apply ausführen.`);
      return 0;
    }
    const result = await agentApi<{ error?: string }>(stage, `${base}/${name}?stage=${target}`, { method: "DELETE", scopes: OWNER });
    if (!result || result.status !== 200) return fail(result);
    console.log(`${id}: ${name} (${target}) entfernt`);
    return 0;
  }

  if (action === "diff") {
    const [a, b] = [vaultStage(rest[1]), vaultStage(rest[2])];
    if (!a || !b || a === "all" || b === "all") {
      console.error("Usage: pnpm ugur vars diff <projekt> <stufe> <stufe>   (development | preview | production)");
      return 1;
    }
    const result = await agentApi<{ rows: { name: string; a: Origin | null; b: Origin | null; same: boolean | null }[]; error?: string }>(stage, `${base}/diff?a=${a}&b=${b}`, { scopes: OWNER });
    if (!result || result.status !== 200) return fail(result);
    const width = Math.max(4, ...result.body.rows.map((row) => row.name.length));
    console.log(`${"NAME".padEnd(width)}  ${a.padEnd(18)}${b.padEnd(18)}`);
    for (const row of result.body.rows) {
      const verdict = row.same === null ? "fehlt auf einer Stufe" : row.same ? "gleich" : "verschieden";
      console.log(`${row.name.padEnd(width)}  ${originLabel(row.a, a).slice(0, 17).padEnd(18)}${originLabel(row.b, b).slice(0, 17).padEnd(18)}${verdict}`);
    }
    const differing = result.body.rows.filter((row) => row.same !== true).length;
    console.log(`\n${result.body.rows.length - differing} gleich, ${differing} verschieden oder fehlend`);
    return 0;
  }

  const target = vaultStage(rest[1]);
  if (!target || target === "all") {
    console.error(`Usage: pnpm ugur vars ${action} <projekt> development|preview|production ${action === "run" ? "-- <befehl>" : "--apply"}`);
    return 1;
  }

  if (action === "run") {
    const [command, ...args] = passthrough;
    if (!command) {
      console.error("Usage: pnpm ugur vars run <projekt> <stufe> -- <befehl>");
      return 1;
    }
    const result = await agentApi<{ variables: { name: string; value: string }[]; error?: string }>(stage, `${base}/resolve`, { method: "POST", scopes: OWNER, body: { stage: target } });
    if (!result || result.status !== 200) return fail(result);
    // The values exist in this process and its child only: no file, no line of output.
    return run(command, args, { env: Object.fromEntries(result.body.variables.map((entry) => [entry.name, entry.value])) }).code;
  }

  // import: the stage's own values of the project, one PUT per name.
  if (process.stdin.isTTY) {
    console.error("import liest NAME=wert-Zeilen von stdin, zum Beispiel: infisical export --format=dotenv | pnpm ugur vars import <projekt> <stufe> --apply");
    return 1;
  }
  const { values, invalid } = parseAssignments(await readStdin());
  if (invalid.length) console.error(`Übersprungen (keine Zuweisung, kein gültiger Name oder leer): Zeile ${invalid.join(", ")}`);
  if (!values.size) {
    console.error("Keine Variable gelesen.");
    return 1;
  }
  if (!options.apply) {
    console.log(`Würde ${values.size} ${values.size === 1 ? "Variable" : "Variablen"} für ${target} in ${id} auf ${stage} setzen: ${[...values.keys()].join(", ")}\nMit --apply ausführen.`);
    return 0;
  }
  let failed = 0;
  for (const [name, value] of values) {
    const result = await agentApi<{ outcome?: string; error?: string }>(stage, `${base}/${name}`, { method: "PUT", scopes: OWNER, body: { stage: target, value, ...(options.plain ? { kind: "plain" } : {}), ...(options.test ? { test: true } : {}) } });
    if (!result || result.status >= 300) {
      failed += 1;
      console.error(`${name}: ${result?.body.error ?? "nicht erreichbar"}`);
    } else console.log(`${name}: ${result.body.outcome === "unchanged" ? "unverändert" : result.body.outcome === "created" ? "neu" : "geändert"}`);
  }
  return failed ? 1 : 0;
}

interface TokenEntry {
  id: string;
  name: string;
  stage: string;
  expiresAt: number;
  lastUsedAt: number | null;
  purpose?: string;
  names?: string[] | null;
  replaces?: string | null;
}

/** One line of `vars token ls`: what the access is for, what it reads, and whether it runs out soon. */
export function tokenLine(token: TokenEntry, now = Date.now()): string {
  const left = daysLeft(token.expiresAt, now) ?? 0;
  const state = token.expiresAt * 1000 < now ? "abgelaufen" : left <= 14 ? `läuft in ${left} ${left === 1 ? "Tag" : "Tagen"} ab` : `gültig bis ${day(token.expiresAt)}`;
  const used = token.lastUsedAt ? `zuletzt ${day(token.lastUsedAt)}` : "nie benutzt";
  return `${token.id}  ${token.stage.padEnd(12)} ${(token.purpose ?? "ci").padEnd(7)} ${token.name}  (${state}, ${used}${token.names ? `, nur ${token.names.join(", ")}` : ""}${token.replaces ? ", Nachfolger" : ""})`;
}

const day = (at: number) => new Date(at * 1000).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });

async function tokens(stage: Stage, words: string[], options: Options): Promise<number> {
  const [action, wanted, ...rest] = words;
  if (!action || !["ls", "create", "renew", "revoke"].includes(action)) {
    console.error(USAGE);
    return 1;
  }
  const id = await projectId(stage, wanted);
  if (!id) return 1;
  const base = `/api/projects/${id}/variable-tokens`;

  if (action === "ls") {
    const result = await agentApi<{ tokens: TokenEntry[]; error?: string }>(stage, base, { scopes: OWNER });
    if (!result || result.status !== 200) return fail(result);
    if (!result.body.tokens.length) console.log(`${id}: kein Lese-Token.`);
    for (const token of result.body.tokens) console.log(tokenLine(token));
    return 0;
  }
  if (action === "create") {
    const [stageWord, ...nameWords] = rest;
    const target = vaultStage(stageWord);
    const name = nameWords.join(" ").trim();
    const repo = options.repo ?? "";
    if (options.local && target && target !== "all" && name && !repo) return localToken(stage, id, wanted ?? id, target, name, options);
    if (!target || target === "all" || !name || !/^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/.test(repo)) {
      console.error("Usage: pnpm ugur vars token create <projekt> development|preview|production <name> --repo <owner>/<repo> | --local [--days 90] --apply");
      console.error("Ohne Repository: im Office anlegen (Projektakte, Variablen, Lese-Tokens); dort wird es einmal gezeigt.");
      return 1;
    }
    const secret = `UGUR_VARS_TOKEN_${target.toUpperCase()}`;
    if (!options.apply) {
      console.log(`Würde ein Lese-Token „${name}“ für ${id}, ${target} auf ${stage} anlegen und als Secret ${secret} in ${repo} ablegen. Mit --apply ausführen.`);
      return 0;
    }
    const result = await agentApi<{ token?: string; entry?: TokenEntry; error?: string }>(stage, base, { method: "POST", scopes: OWNER, body: { name, stage: target, ...created(options, "ci") } });
    if (!result || result.status !== 201 || !result.body.token || !result.body.entry) return fail(result);
    // The token goes from the API to GitHub through stdin: no argument, no output, no file.
    const stored = run("gh", ["secret", "set", secret, "--repo", repo], { capture: true, input: result.body.token });
    if (stored.code !== 0) {
      await agentApi(stage, `${base}/${result.body.entry.id}`, { method: "DELETE", scopes: OWNER });
      console.error(`GitHub hat das Secret nicht angenommen (gh secret set, Code ${stored.code}). Das Token ist widerrufen.`);
      return 1;
    }
    console.log(`Lese-Token „${name}“ für ${id}, ${target}: als ${secret} in ${repo} abgelegt, gültig bis ${day(result.body.entry.expiresAt)}.`);
    return 0;
  }
  if (action === "renew") return renew(stage, id, wanted ?? id, rest[0] ?? "", options);
  const tokenId = rest[0] ?? "";
  if (!/^[0-9a-f-]{36}$/.test(tokenId)) {
    console.error("Usage: pnpm ugur vars token revoke <projekt> <id> --apply   (ids in vars token ls)");
    return 1;
  }
  if (!options.apply) {
    console.log(`Würde das Lese-Token ${tokenId} von ${id} auf ${stage} widerrufen. Mit --apply ausführen.`);
    return 0;
  }
  const result = await agentApi<{ error?: string }>(stage, `${base}/${tokenId}`, { method: "DELETE", scopes: OWNER });
  if (!result || result.status !== 200) return fail(result);
  console.log(`${id}: Token widerrufen`);
  return 0;
}

export interface SyncPlan {
  app: string;
  vercelProject: string;
  stage: string;
  set: string[];
  remove: string[];
  unchanged: string[];
  foreign: string[];
}

/** One plan as lines for the terminal: names and counts. */
export function syncLines(plan: SyncPlan, applied: boolean): string[] {
  const lines = [`${plan.app} → Vercel ${plan.vercelProject} (${plan.stage})`];
  if (plan.set.length) lines.push(`  ${applied ? "gesetzt" : "würde setzen"}: ${plan.set.join(", ")}`);
  if (plan.remove.length) lines.push(`  ${applied ? "entfernt" : "würde entfernen"}: ${plan.remove.join(", ")}`);
  if (!plan.set.length && !plan.remove.length) lines.push("  ✓ gleich, nichts zu tun");
  if (plan.unchanged.length && (plan.set.length || plan.remove.length)) lines.push(`  unverändert: ${plan.unchanged.length}`);
  if (plan.foreign.length) lines.push(`  – nicht von der Plattform gesetzt, bleibt: ${plan.foreign.join(", ")}`);
  return lines;
}

async function sync(stage: Stage, id: string, words: string[], apply: boolean): Promise<number> {
  const path = `/api/projects/${id}/variable-sync`;
  if (words[0] === "auto") {
    const on = words[1] === "on" ? true : words[1] === "off" ? false : null;
    const stages = words.slice(2).map(vaultStage);
    if (on === null || stages.some((entry) => !entry || entry === "all")) {
      console.error("Usage: pnpm ugur vars sync <projekt> auto on|off [development|preview|production …]");
      return 1;
    }
    const result = await agentApi<{ settings?: { auto: boolean; stages: string[] }; error?: string }>(stage, path, { method: "PUT", scopes: OWNER, body: { auto: on, ...(stages.length ? { stages } : {}) } });
    if (!result || result.status !== 200 || !result.body.settings) return fail(result);
    console.log(`${id} auf ${stage}: Abgleich ${result.body.settings.auto ? "automatisch" : "nur auf Wunsch"}, Stufen: ${result.body.settings.stages.join(", ") || "keine"}`);
    return 0;
  }
  const target = words[0] === undefined ? undefined : vaultStage(words[0]);
  if (target === null || target === "all") {
    console.error("Stufe: development | preview | production (ohne Angabe: die für das Projekt eingestellten)");
    return 1;
  }
  const result = await agentApi<{ applied?: boolean; plans?: SyncPlan[]; blocked?: string; error?: string }>(stage, path, { method: "POST", scopes: OWNER, body: { ...(target ? { stage: target } : {}), apply } });
  if (!result) return 1;
  if (result.body.blocked) return console.error(`✗ ${result.body.blocked}`), 1;
  if (result.status !== 200 || !result.body.plans) return fail(result);
  for (const plan of result.body.plans) for (const line of syncLines(plan, Boolean(result.body.applied))) console.log(line);
  if (!apply && result.body.plans.some((plan) => plan.set.length || plan.remove.length)) console.log("\nTrockenlauf. Mit --apply schreiben; ein laufendes Deployment behält seine alten Werte bis zum nächsten.");
  else if (apply) console.log("\nEin laufendes Deployment behält seine alten Werte; das nächste nimmt die neuen.");
  return 0;
}

/** A read token for this machine: from the API straight into the user's token file, never shown. */
async function localToken(stage: Stage, id: string, project: string, target: string, name: string, options: Options): Promise<number> {
  const api = agentApiTarget(stage);
  if (!api) return 1;
  if (!options.apply) {
    console.log(`Würde ein Lese-Token „${name}“ für ${id}, ${target} auf ${stage} anlegen und in deiner Token-Datei ablegen. Mit --apply ausführen.`);
    return 0;
  }
  const base = `/api/projects/${id}/variable-tokens`;
  const result = await agentApi<{ token?: string; entry?: TokenEntry; error?: string }>(stage, base, { method: "POST", scopes: OWNER, body: { name, stage: target, ...created(options, "local") } });
  if (!result || result.status !== 201 || !result.body.token || !result.body.entry) return fail(result);
  try {
    // Kept under the word the repository's manifest uses for the project and under its id: the client looks up either.
    let path = "";
    for (const key of new Set([project, id])) path = storeToken({ api: new URL(api.url).origin, project: key, stage: target, token: result.body.token, expiresAt: result.body.entry.expiresAt });
    console.log(`Lese-Token „${name}“ für ${id}, ${target}: abgelegt in ${path}, gültig bis ${day(result.body.entry.expiresAt)}.`);
    return 0;
  } catch {
    await agentApi(stage, `${base}/${result.body.entry.id}`, { method: "DELETE", scopes: OWNER });
    console.error("Die Token-Datei ließ sich nicht schreiben. Das Token ist widerrufen.");
    return 1;
  }
}

/** What `token create` sends beyond name and stage. */
function created(options: Options, purpose: string): Record<string, unknown> {
  return { ...(options.days ? { days: Number(options.days) } : {}), purpose: options.purpose ?? purpose, ...(options.only ? { names: options.only } : {}) };
}

/** Puts a token where its holder reads it: an Actions secret, or the user's token file. False when that failed. */
function place(api: string, project: string, id: string, entry: TokenEntry, token: string, options: Options): string | null {
  if (options.local) {
    try {
      let path = "";
      for (const key of new Set([project, id])) path = storeToken({ api, project: key, stage: entry.stage, token, expiresAt: entry.expiresAt });
      return path;
    } catch {
      return null;
    }
  }
  const secret = `UGUR_VARS_TOKEN_${entry.stage.toUpperCase()}`;
  // The token goes to GitHub through stdin: no argument, no output, no file.
  return run("gh", ["secret", "set", secret, "--repo", options.repo ?? ""], { capture: true, input: token }).code === 0 ? `${secret} in ${options.repo}` : null;
}

async function renew(stage: Stage, id: string, project: string, tokenId: string, options: Options): Promise<number> {
  const repo = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/.test(options.repo ?? "");
  if (!/^[0-9a-f-]{36}$/.test(tokenId) || repo === Boolean(options.local)) {
    console.error("Usage: pnpm ugur vars token renew <projekt> <id> --repo <owner>/<repo> | --local [--days 90] [--grace 24] --apply   (ids in vars token ls)");
    return 1;
  }
  const api = agentApiTarget(stage);
  if (!api) return 1;
  const where = options.local ? "deiner Token-Datei" : `${options.repo} als Actions-Secret`;
  if (!options.apply) {
    console.log(`Würde für das Lese-Token ${tokenId} von ${id} auf ${stage} einen Nachfolger ausstellen und in ${where} ablegen; das alte gilt noch ${options.grace ?? "24"} Stunden. Mit --apply ausführen.`);
    return 0;
  }
  const base = `/api/projects/${id}/variable-tokens`;
  const body = { ...(options.days ? { days: Number(options.days) } : {}), ...(options.grace ? { graceHours: Number(options.grace) } : {}) };
  const result = await agentApi<{ token?: string; entry?: TokenEntry; previousUntil?: number; error?: string }>(stage, `${base}/${tokenId}/renew`, { method: "POST", scopes: OWNER, body });
  if (!result || result.status !== 201 || !result.body.token || !result.body.entry) return fail(result);
  const placed = place(new URL(api.url).origin, project, id, result.body.entry, result.body.token, options);
  if (!placed) {
    // The successor reached nobody; it is taken back. The earlier token keeps the time the renewal left it.
    await agentApi(stage, `${base}/${result.body.entry.id}`, { method: "DELETE", scopes: OWNER });
    console.error(`Der Nachfolger ließ sich nicht ablegen und ist widerrufen. Das alte Token gilt noch bis ${day(result.body.previousUntil ?? 0)}; erneut versuchen.`);
    return 1;
  }
  console.log(`Nachfolger für „${result.body.entry.name}“ (${id}, ${result.body.entry.stage}): abgelegt in ${placed}, gültig bis ${day(result.body.entry.expiresAt)}. Das alte gilt noch bis ${new Date((result.body.previousUntil ?? 0) * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}.`);
  return 0;
}

export interface MatrixRow {
  name: string;
  stages: Record<string, { test: boolean } | null>;
}

/**
 * What is missing between the stages of a project. A name set for `all` is on every stage; one set per stage is
 * only where it was set, and the one forgotten on production is found at the release. Names only.
 */
export function stageGaps(matrix: MatrixRow[]): { lines: string[]; ok: boolean } {
  const lines: string[] = [];
  const failures: string[] = [];
  for (const row of [...matrix].sort((a, b) => a.name.localeCompare(b.name))) {
    const [development, preview, production] = [row.stages.development, row.stages.preview, row.stages.production];
    const before = failures.length;
    if (development && !production) failures.push(`✗ ${row.name}: auf development, fehlt auf production`);
    if (production && !development) failures.push(`✗ ${row.name}: auf production, fehlt auf development`);
    if (production?.test) failures.push(`✗ ${row.name}: production trägt einen Testwert`);
    lines.push(...failures.slice(before));
    if (development && production && !preview) lines.push(`– ${row.name}: fehlt auf preview (Vorschauen laufen ohne)`);
    if (!development && !production && preview) lines.push(`– ${row.name}: nur auf preview`);
  }
  const ok = failures.length === 0;
  if (ok) lines.push("✓ development und production führen dieselben Namen, production ohne Testwert");
  else lines.push("Beheben: pnpm ugur vars set <projekt> <NAME> <stufe>, oder für alle Stufen gleich: … <NAME> all");
  return { lines, ok };
}
