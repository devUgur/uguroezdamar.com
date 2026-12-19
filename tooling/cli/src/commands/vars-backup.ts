import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { type BackupEnvelope, BackupFormatError, type BackupPayload, createKeyFile, type KeyFile, MIN_PASSPHRASE_LENGTH, openBackup, parseEnvelope, parseKeyFile } from "../../../../apps/api/src/variables/backup-format.ts";
import { agentApi } from "../lib/agent-api.ts";
import { REPO_ROOT } from "../lib/exec.ts";
import { askHidden } from "../lib/prompt.ts";
import type { Stage } from "../lib/stages.ts";
import { compare, type LiveEntry, type LiveVault, restorePlan } from "../lib/vault-restore.ts";

/**
 * `pnpm ugur vars backup …` (ADR 0075): backups of the vault. The API seals every backup to a key whose private half
 * lives in a key file on the owner's machine, under a passphrase. Opening a backup therefore happens here, and works
 * with the API switched off (`--file`). No value is ever printed, and a readable value is never written to disk.
 */
const OWNER = ["variables:write"];
export const BACKUP_USAGE = `Usage: pnpm ugur vars backup <command> [--stage dev|prod]

  init --key <datei> --apply            Create the key file if it is missing (asks for a passphrase) and tell the API
                                        of --stage to seal its backups to it. The same key file serves dev and prod.
  ls                                    The backups of --stage and the key they are sealed to
  now --apply                           Write a backup now (the API also writes one a day by itself)
  pull [<id>] --out <datei>             Copy a sealed backup to disk (default: the newest)
  verify [<id>] --key <datei>           Open a backup and compare it with the live vault by name, stage and version
      [--file <sicherung>]              --file: a copy on disk instead of one from the API; with it nothing is compared
  restore [<id>] --key <datei> [--file <sicherung>] [--apply]
                                        Set every value of the backup again; without --apply it only lists the steps.
                                        Nothing is deleted, and a value that is already equal changes nothing.

  The key file belongs outside every repository, with a copy somewhere safe. Without it and its passphrase no backup
  can be opened by anyone.`;

interface Options {
  apply: boolean;
  key?: string;
  file?: string;
  out?: string;
}

interface Entry {
  id: string;
  createdAt: number;
  trigger: string;
  fingerprint: string;
  variables: number;
  versions: number;
  groups: number;
  bytes: number;
}
interface Listing {
  recipient: { fingerprint: string; setAt: number } | null;
  backups: Entry[];
  error?: string;
}

function fail(result: { status: number; body: { error?: string } } | null): number {
  if (result) console.error(result.body.error ?? `Die Agenten-API antwortet mit HTTP ${result.status}. Sind die Sicherungen schon ausgeliefert?`);
  return 1;
}

const short = (fingerprint: string) => fingerprint.slice(0, 16);
const when = (seconds: number) => new Date(seconds * 1000).toISOString().replace("T", " ").slice(0, 16);

/** A path for a key file or a copy: never inside this repository, where a commit could pick it up. */
export function outsideRepository(path: string, root = REPO_ROOT): string | null {
  const absolute = resolve(path);
  const inside = relative(root, absolute);
  return inside && !inside.startsWith("..") && !/^[A-Za-z]:/.test(inside) ? null : absolute;
}

function readKeyFile(path: string | undefined): KeyFile | null {
  if (!path) return console.error("--key <datei> fehlt: die Schlüsseldatei der Sicherung."), null;
  if (!existsSync(path)) return console.error(`Keine Schlüsseldatei unter ${resolve(path)}.`), null;
  try {
    return parseKeyFile(readFileSync(path, "utf8"));
  } catch (error) {
    return console.error(error instanceof BackupFormatError ? error.message : "Die Schlüsseldatei ließ sich nicht lesen."), null;
  }
}

async function listing(stage: Stage): Promise<Listing | null> {
  const result = await agentApi<Listing>(stage, "/api/variables/backups", { scopes: OWNER });
  if (!result || result.status !== 200) return fail(result), null;
  return result.body;
}

/** The sealed backup: from disk with --file, else the given or the newest one from the API. */
async function envelopeOf(stage: Stage, id: string | undefined, file: string | undefined): Promise<BackupEnvelope | null> {
  try {
    if (file) {
      if (!existsSync(file)) return console.error(`Keine Datei unter ${resolve(file)}.`), null;
      return parseEnvelope(readFileSync(file, "utf8"));
    }
    const wanted = id ?? (await listing(stage))?.backups[0]?.id;
    if (!wanted) return console.error(id === undefined ? `Auf ${stage} gibt es noch keine Sicherung.` : "Sicherung nicht gefunden."), null;
    const result = await agentApi<BackupEnvelope & { error?: string }>(stage, `/api/variables/backups/${wanted}`, { scopes: OWNER });
    if (!result || result.status !== 200) return fail(result), null;
    return parseEnvelope(JSON.stringify(result.body));
  } catch (error) {
    return console.error(error instanceof BackupFormatError ? error.message : "Die Sicherung ließ sich nicht lesen."), null;
  }
}

async function opened(stage: Stage, id: string | undefined, options: Options): Promise<{ envelope: BackupEnvelope; payload: BackupPayload } | null> {
  const keyFile = readKeyFile(options.key);
  if (!keyFile) return null;
  const envelope = await envelopeOf(stage, id, options.file);
  if (!envelope) return null;
  const passphrase = await askHidden("Kennwort der Schlüsseldatei: ");
  if (passphrase === null) return console.error("Das Kennwort wird im eigenen Terminal eingegeben, nicht per Pipe."), null;
  try {
    return { envelope, payload: await openBackup(keyFile, passphrase, envelope) };
  } catch (error) {
    return console.error(error instanceof BackupFormatError ? error.message : "Die Sicherung ließ sich nicht öffnen."), null;
  }
}

function describe(envelope: BackupEnvelope): string {
  const { meta } = envelope;
  return `Sicherung vom ${meta.createdAt.replace("T", " ").slice(0, 16)} UTC (${meta.apiEnv}, Mandant ${meta.tenantId}): ${meta.variables} Variablen, ${meta.versions} Fassungen, ${meta.groups} Gruppen, ${meta.projects} Projekte`;
}

async function init(stage: Stage, options: Options): Promise<number> {
  if (!options.key) return console.error("--key <datei> fehlt: wohin die Schlüsseldatei gehört (außerhalb jedes Repositories)."), 1;
  const path = outsideRepository(options.key);
  if (!path) return console.error("Die Schlüsseldatei darf nicht in diesem Repository liegen."), 1;
  const exists = existsSync(path);
  if (!options.apply) {
    console.log(`${exists ? `Schlüsseldatei vorhanden: ${path}` : `Würde eine Schlüsseldatei anlegen: ${path}`}\nWürde der Agenten-API (${stage}) ihren öffentlichen Schlüssel nennen. Mit --apply ausführen.`);
    return 0;
  }
  let keyFile: KeyFile;
  if (exists) {
    const read = readKeyFile(path);
    if (!read) return 1;
    keyFile = read;
  } else {
    const passphrase = await askHidden(`Neues Kennwort für die Schlüsseldatei (mindestens ${MIN_PASSPHRASE_LENGTH} Zeichen): `);
    if (passphrase === null) return console.error("Das Kennwort wird im eigenen Terminal eingegeben, nicht per Pipe."), 1;
    if ((await askHidden("Kennwort wiederholen: ")) !== passphrase) return console.error("Die beiden Eingaben sind verschieden. Nichts angelegt."), 1;
    console.log("Erzeuge den Schlüssel (4096 Bit, das dauert bis zu einer Minute) …");
    try {
      keyFile = await createKeyFile(passphrase);
    } catch (error) {
      return console.error(error instanceof BackupFormatError ? error.message : "Der Schlüssel ließ sich nicht erzeugen."), 1;
    }
    // wx: never over an existing file. 0600 where the system knows file modes.
    writeFileSync(path, `${JSON.stringify(keyFile, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    console.log(`Schlüsseldatei angelegt: ${path}\nKopie an einen zweiten sicheren Ort legen. Ohne Datei und Kennwort öffnet niemand eine Sicherung.`);
  }
  const result = await agentApi<{ fingerprint?: string; error?: string }>(stage, "/api/variables/backups/recipient", { method: "PUT", scopes: OWNER, body: { publicKey: keyFile.publicKey } });
  if (!result || result.status !== 200) return fail(result);
  console.log(`Die Agenten-API (${stage}) versiegelt neue Sicherungen für den Schlüssel ${short(keyFile.fingerprint)}.`);
  return 0;
}

async function live(stage: Stage, payload: BackupPayload): Promise<{ vault: LiveVault; entries: Map<string, LiveEntry[]> } | null> {
  const projects = await agentApi<{ id: string }[] & { error?: string }>(stage, "/api/projects");
  if (!projects || projects.status !== 200) return fail(projects), null;
  const groups = await agentApi<{ groups: { id: string; name: string }[]; error?: string }>(stage, "/api/variable-groups", { scopes: OWNER });
  if (!groups || groups.status !== 200) return fail(groups), null;
  const known = new Set(projects.body.map((project) => project.id));
  const entries = new Map<string, LiveEntry[]>();
  const attached: Record<string, string[]> = {};
  for (const project of payload.projects.filter((candidate) => known.has(candidate.id))) {
    const view = await agentApi<{ own: LiveEntry[]; groups: { id: string }[]; error?: string }>(stage, `/api/projects/${project.id}/variables`, { scopes: OWNER });
    if (!view || view.status !== 200) return fail(view), null;
    entries.set(`project:${project.id}`, view.body.own);
    attached[project.id] = view.body.groups.map((group) => group.id);
  }
  for (const group of groups.body.groups) {
    const view = await agentApi<{ own: LiveEntry[]; error?: string }>(stage, `/api/variable-groups/${group.id}/variables`, { scopes: OWNER });
    if (!view || view.status !== 200) return fail(view), null;
    entries.set(`group:${group.name}`, view.body.own);
  }
  return { vault: { projects: [...known], groups: groups.body.groups, attached }, entries };
}

async function verify(stage: Stage, id: string | undefined, options: Options): Promise<number> {
  const backup = await opened(stage, id, options);
  if (!backup) return 1;
  console.log(`✓ Geöffnet. ${describe(backup.envelope)}`);
  const counted = backup.payload.variables.length;
  if (counted !== backup.envelope.meta.variables) return console.error(`✗ Die Sicherung nennt ${backup.envelope.meta.variables} Variablen und enthält ${counted}.`), 1;
  if (options.file) return 0;
  const now = await live(stage, backup.payload);
  if (!now) return 1;
  const differences = compare(backup.payload, now.entries);
  if (!differences.length) return console.log(`✓ Stimmt mit dem Tresor auf ${stage} überein (Name, Stufe, Fassung).`), 0;
  const label = { missing: "fehlt im Tresor", extra: "nicht in der Sicherung", version: "andere Fassung" } as const;
  console.log(`– ${differences.length} Abweichungen zum Tresor auf ${stage} (seit der Sicherung geändert?):`);
  for (const difference of differences.slice(0, 40)) console.log(`    ${difference.owner}  ${difference.name} (${difference.stage}): ${label[difference.kind]}`);
  if (differences.length > 40) console.log(`    … und ${differences.length - 40} weitere`);
  return 0;
}

async function restore(stage: Stage, id: string | undefined, options: Options): Promise<number> {
  const backup = await opened(stage, id, options);
  if (!backup) return 1;
  console.log(describe(backup.envelope));
  const now = await live(stage, backup.payload);
  if (!now) return 1;
  const plan = restorePlan(backup.payload, now.vault);
  for (const missing of plan.missingProjects) console.log(`– Projekt ${missing.id} (${missing.name}) gibt es auf ${stage} nicht: ${missing.variables} Variablen bleiben aus. Projekt erst anlegen, dann erneut.`);
  const sets = plan.steps.filter((step) => step.kind === "set").length;
  const newGroups = plan.steps.filter((step) => step.kind === "group");
  const attaches = plan.steps.filter((step) => step.kind === "attach");
  console.log(`${options.apply ? "Stelle wieder her" : "Würde wiederherstellen"} auf ${stage}: ${sets} Werte setzen, ${newGroups.length} Gruppen anlegen, bei ${attaches.length} Projekten die Gruppen setzen. Gelöscht wird nichts.`);
  if (!options.apply) return console.log("Mit --apply ausführen."), 0;

  const groupId = new Map<string, string>();
  for (const group of backup.payload.groups) {
    const existing = now.vault.groups.find((candidate) => candidate.name.toLowerCase() === group.name.toLowerCase());
    if (existing) groupId.set(group.id, existing.id);
  }
  const counts = { created: 0, updated: 0, unchanged: 0 };
  for (const step of plan.steps) {
    if (step.kind === "group") {
      const made = await agentApi<{ id?: string; error?: string }>(stage, "/api/variable-groups", { method: "POST", scopes: OWNER, body: { name: step.name, note: step.note } });
      if (!made || made.status !== 201 || !made.body.id) return fail(made);
      groupId.set(step.backupId, made.body.id);
    } else if (step.kind === "set") {
      const base = step.owner.kind === "project" ? `/api/projects/${step.owner.id}` : `/api/variable-groups/${groupId.get(step.owner.backupId) ?? ""}`;
      const { variable } = step;
      const result = await agentApi<{ outcome?: string; error?: string }>(stage, `${base}/variables/${variable.name}`, {
        method: "PUT",
        scopes: OWNER,
        body: { stage: variable.stage, value: variable.value, kind: variable.kind, test: variable.test, note: variable.note },
      });
      if (!result || (result.status !== 200 && result.status !== 201)) return console.error(`${variable.name} (${variable.stage}) ließ sich nicht setzen.`), fail(result);
      if (result.body.outcome === "created") counts.created += 1;
      else if (result.body.outcome === "unchanged") counts.unchanged += 1;
      else counts.updated += 1;
    } else {
      const ids = step.backupGroupIds.map((backupId) => groupId.get(backupId)).filter((value): value is string => Boolean(value));
      const result = await agentApi<{ error?: string }>(stage, `/api/projects/${step.projectId}/variable-groups`, { method: "PUT", scopes: OWNER, body: { groupIds: ids } });
      if (!result || result.status !== 200) return fail(result);
    }
  }
  console.log(`✓ Wiederhergestellt: ${counts.created} neu, ${counts.updated} geändert, ${counts.unchanged} waren schon gleich.`);
  return 0;
}

export async function varsBackup(stage: Stage, words: string[], options: Options): Promise<number> {
  const [action, id] = words;
  if (action === "init") return init(stage, options);
  if (action === "ls") {
    const list = await listing(stage);
    if (!list) return 1;
    console.log(list.recipient ? `Schlüssel auf ${stage}: ${short(list.recipient.fingerprint)} (gesetzt ${when(list.recipient.setAt)} UTC)` : `Auf ${stage} ist noch kein Schlüssel hinterlegt: pnpm ugur vars backup init --key <datei> --apply`);
    if (!list.backups.length) return console.log("Noch keine Sicherung."), 0;
    console.log(`\n${"ID".padEnd(38)}${"ZEIT (UTC)".padEnd(18)}${"ANLASS".padEnd(10)}${"VARIABLEN".padEnd(11)}${"FASSUNGEN".padEnd(11)}SCHLÜSSEL`);
    for (const backup of list.backups) {
      console.log(`${backup.id.padEnd(38)}${when(backup.createdAt).padEnd(18)}${(backup.trigger === "schedule" ? "täglich" : "Owner").padEnd(10)}${String(backup.variables).padEnd(11)}${String(backup.versions).padEnd(11)}${short(backup.fingerprint)}`);
    }
    return 0;
  }
  if (action === "now") {
    if (!options.apply) return console.log(`Würde auf ${stage} jetzt eine Sicherung schreiben. Mit --apply ausführen.`), 0;
    const result = await agentApi<Entry & { error?: string }>(stage, "/api/variables/backups", { method: "POST", scopes: OWNER });
    if (!result || result.status !== 201) return fail(result);
    console.log(`✓ Sicherung ${result.body.id} auf ${stage}: ${result.body.variables} Variablen, ${result.body.versions} Fassungen, ${result.body.groups} Gruppen, ${result.body.bytes} Bytes versiegelt.`);
    return 0;
  }
  if (action === "pull") {
    if (!options.out) return console.error("--out <datei> fehlt."), 1;
    const path = outsideRepository(options.out);
    if (!path) return console.error("Die Kopie darf nicht in diesem Repository liegen."), 1;
    if (existsSync(path)) return console.error(`${path} gibt es schon.`), 1;
    const envelope = await envelopeOf(stage, id, undefined);
    if (!envelope) return 1;
    writeFileSync(path, JSON.stringify(envelope), { flag: "wx" });
    console.log(`✓ Versiegelte Kopie: ${path}\n  ${describe(envelope)}`);
    return 0;
  }
  if (action === "verify") return verify(stage, id, options);
  if (action === "restore") return restore(stage, id, options);
  console.error(BACKUP_USAGE);
  return 1;
}
