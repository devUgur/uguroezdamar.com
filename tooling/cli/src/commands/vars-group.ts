import { agentApi } from "../lib/agent-api.ts";
import type { Stage } from "../lib/stages.ts";
import { fail, projectId, readValue, vaultStage } from "./vars.ts";

/**
 * `pnpm ugur vars group …` (ADR 0065, point 2): shared groups of the vault. One group holds what several projects need
 * alike, for example the access to the hoster: entered once, and every project that includes the group deploys with it.
 */
const OWNER = ["variables:write"];
const USAGE = `Usage: pnpm ugur vars group <command> [--stage dev|prod]

  ls [<gruppe>]                         Groups and the projects that include them; with a name: its variables
  create <gruppe> --apply
  set <gruppe> <NAME> [<stufe>]         Value from a hidden prompt or stdin (default stage: all) [--plain] [--test]
                                        CLOUDFLARE_API_TOKEN is tried at Cloudflare first and stored only if it works
  rm <gruppe> <NAME> <stufe> --apply
  attach <gruppe> <projekt …> --apply   The projects include the group (after the groups they already have)
  detach <gruppe> <projekt …> --apply`;

const NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;

interface Group {
  id: string;
  name: string;
  variables: number;
  projects: { id: string; name: string }[];
}

interface Own {
  name: string;
  stage: string;
  kind: string;
  test: boolean;
  value?: string;
}

/** The project's groups after attaching or detaching one: the order of the others stays. Null: nothing to change. */
export function nextGroups(current: readonly string[], group: string, include: boolean): string[] | null {
  if (current.includes(group) === include) return null;
  return include ? [...current, group] : current.filter((id) => id !== group);
}

/** What is wrong with a Cloudflare token for an account, in words; null when Workers can be managed with it. */
export async function cloudflareProblem(token: string, account: string, request: typeof fetch = fetch): Promise<string | null> {
  try {
    const response = await request(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/workers/scripts`, {
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return null;
    return `Cloudflare lehnt das Token ab (HTTP ${response.status}). Nötig: Account → Workers Scripts → Edit für genau das Konto ${account.slice(0, 8)}….`;
  } catch {
    return "Cloudflare ist nicht erreichbar; das Token ist ungeprüft.";
  }
}

export async function varsGroup(stage: Stage, words: string[], options: { plain: boolean; test: boolean; apply: boolean }): Promise<number> {
  const [action, wanted, ...rest] = words;
  if (!action || !["ls", "create", "set", "rm", "attach", "detach"].includes(action) || (action !== "ls" && !wanted)) {
    console.error(USAGE);
    return 1;
  }
  const list = await agentApi<{ groups: Group[]; error?: string }>(stage, "/api/variable-groups", { scopes: OWNER });
  if (!list || list.status !== 200) return fail(list);
  const groups = list.body.groups;
  const group = groups.find((entry) => entry.name.toLowerCase() === wanted?.toLowerCase());

  if (action === "ls" && !wanted) {
    if (!groups.length) console.log(`Keine Gruppe auf ${stage}. Anlegen: pnpm ugur vars group create <gruppe> --apply`);
    for (const entry of groups) console.log(`${entry.name}: ${entry.variables} ${entry.variables === 1 ? "Variable" : "Variablen"}, ${entry.projects.length ? `in ${entry.projects.map((project) => project.id).join(", ")}` : "in keinem Projekt"}`);
    return 0;
  }

  if (action === "create") {
    if (group) return console.log(`${group.name}: gibt es schon auf ${stage}`), 0;
    if (!options.apply) return console.log(`Würde die Gruppe „${wanted}“ auf ${stage} anlegen. Mit --apply ausführen.`), 0;
    const result = await agentApi<{ name: string; error?: string }>(stage, "/api/variable-groups", { method: "POST", scopes: OWNER, body: { name: wanted } });
    if (!result || result.status !== 201) return fail(result);
    console.log(`${result.body.name}: angelegt auf ${stage}`);
    return 0;
  }

  if (!group) {
    console.error(`Keine Gruppe „${wanted}“ auf ${stage}.${groups.length ? ` Bekannt: ${groups.map((entry) => entry.name).join(", ")}` : ""}`);
    return 1;
  }
  const base = `/api/variable-groups/${group.id}/variables`;

  if (action === "attach" || action === "detach") {
    if (!rest.length) return console.error(USAGE), 1;
    const ids: string[] = [];
    for (const word of rest) {
      const id = await projectId(stage, word);
      if (!id) return 1;
      ids.push(id);
    }
    for (const id of new Set(ids)) {
      const path = `/api/projects/${id}`;
      const current = await agentApi<{ groups: { id: string }[]; error?: string }>(stage, `${path}/variables`, { scopes: OWNER });
      if (!current || current.status !== 200) return fail(current);
      const next = nextGroups(current.body.groups.map((entry) => entry.id), group.id, action === "attach");
      const done = action === "attach" ? "bindet die Gruppe ein" : "ist von der Gruppe gelöst";
      if (!next) console.log(`– ${id}: ${done}, unverändert`);
      else if (!options.apply) console.log(`${id}: würde ${group.name} ${action === "attach" ? "einbinden" : "lösen"}`);
      else {
        const result = await agentApi<{ error?: string }>(stage, `${path}/variable-groups`, { method: "PUT", scopes: OWNER, body: { groupIds: next } });
        if (!result || result.status !== 200) return fail(result);
        console.log(`✓ ${id}: ${done}`);
      }
    }
    if (!options.apply) console.log("Mit --apply ausführen.");
    return 0;
  }

  const own = await agentApi<{ own: Own[]; error?: string }>(stage, base, { scopes: OWNER });
  if (!own || own.status !== 200) return fail(own);

  if (action === "ls") {
    console.log(`${group.name} auf ${stage}: ${own.body.own.length} ${own.body.own.length === 1 ? "Variable" : "Variablen"}`);
    for (const entry of own.body.own) console.log(`  ${entry.name} (${entry.stage})${entry.kind === "plain" ? " (plain)" : ""}${entry.test ? " (test)" : ""}`);
    console.log(`In: ${group.projects.map((project) => project.id).join(", ") || "keinem Projekt"}`);
    return 0;
  }

  const [name = "", stageWord] = rest;
  const target = stageWord || action === "rm" ? vaultStage(stageWord) : "all";
  if (!NAME.test(name) || !target) return console.error(USAGE), 1;

  if (action === "rm") {
    if (!options.apply) return console.log(`Würde ${name} (${target}) aus der Gruppe ${group.name} auf ${stage} entfernen, mit allen Fassungen; betroffen: ${group.projects.map((project) => project.id).join(", ") || "kein Projekt"}. Mit --apply ausführen.`), 0;
    const result = await agentApi<{ error?: string }>(stage, `${base}/${name}?stage=${target}`, { method: "DELETE", scopes: OWNER });
    if (!result || result.status !== 200) return fail(result);
    console.log(`${group.name}: ${name} (${target}) entfernt`);
    return 0;
  }

  const value = await readValue(`${name} (${target}), Wert: `);
  if (!value) return console.error("Kein Wert: nichts geändert."), 1;
  if (name === "CLOUDFLARE_API_TOKEN") {
    const account = [target, "all"].map((on) => own.body.own.find((entry) => entry.name === "CLOUDFLARE_ACCOUNT_ID" && entry.stage === on)?.value).find(Boolean);
    const problem = account ? await cloudflareProblem(value, account) : `Erst das Konto, dann das Token: pnpm ugur vars group set ${group.name} CLOUDFLARE_ACCOUNT_ID ${target} --plain`;
    if (problem) return console.error(`${problem}\nNichts gespeichert.`), 1;
    console.log("Bei Cloudflare geprüft: Das Token darf im Konto Worker verwalten.");
  }
  const result = await agentApi<{ outcome?: string; version?: number; error?: string }>(stage, `${base}/${name}`, {
    method: "PUT",
    scopes: OWNER,
    body: { stage: target, value, ...(options.plain ? { kind: "plain" } : {}), ...(options.test ? { test: true } : {}) },
  });
  if (!result || result.status >= 300) return fail(result);
  console.log(`${group.name}: ${name} (${target}) ${result.body.outcome === "unchanged" ? "unverändert" : `gesetzt, Fassung ${result.body.version}`}`);
  return 0;
}
