import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CODER_IDS, type CoderId } from "../coders/port.ts";
import { CODERS } from "../coders/registry.ts";
import { CoderVault, NODES_DIRECTORY, removeProtected } from "../coders/vault.ts";
import { processAlive } from "../lib/process-alive.ts";
import { dockerRunning, pairedNodeIds } from "../lib/machine-setup.ts";
import type { Stage } from "../lib/stages.ts";

/**
 * What this computer is to the platform: which of the identities in `~/.ugur/nodes` still count, and what it lacks to
 * be a workplace. The platform is asked, because removing a workplace in the Office only revokes it there: the key
 * stays on this machine and would otherwise pass for a pairing. Everything here reads; `node up` acts on it.
 */
export const API_ORIGINS: Record<Stage, string> = { dev: "https://api-dev.uguroezdamar.com", prod: "https://api.uguroezdamar.com" };

export type NodeState = "active" | "removed";

/** What the platform says about these identities; null when it cannot be asked (no network, an API from before the question). */
export async function nodeStates(stage: Stage, ids: readonly string[]): Promise<Record<string, NodeState> | null> {
  if (!ids.length) return {};
  try {
    const response = await fetch(`${API_ORIGINS[stage]}/api/nodes/state`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ nodeIds: ids }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const { states } = (await response.json()) as { states?: Record<string, unknown> };
    if (!states || typeof states !== "object") return null;
    return Object.fromEntries(ids.map((id) => [id, states[id] === "removed" ? "removed" : "active"]));
  } catch {
    return null;
  }
}

export interface LocalIdentity {
  id: string;
  /** How many coding CLIs are signed in for it. */
  signIns: number;
}

export interface IdentityPlan {
  /** The identity this computer works with; null when it has to be paired. */
  keep: string | null;
  /** Removed in the Office: their files go, their sign-ins are taken over where they open. */
  removed: string[];
  /** Still valid on the platform but not used here: one computer is one workplace. */
  extra: string[];
}

/**
 * One computer, one workplace. Of several valid identities the one with sign-ins is kept, so nothing has to be signed
 * in again. Without an answer from the platform every identity counts, as before the question existed.
 */
export function identityPlan(local: readonly LocalIdentity[], states: Record<string, NodeState> | null): IdentityPlan {
  const removed = local.filter((node) => states?.[node.id] === "removed").map((node) => node.id);
  const valid = local.filter((node) => !removed.includes(node.id)).sort((left, right) => right.signIns - left.signIns);
  return { keep: valid[0]?.id ?? null, removed, extra: valid.slice(1).map((node) => node.id) };
}

/** Whether the agent of an identity runs right now on this machine (its lock names a living process). */
export async function agentRuns(nodeId: string, directory = NODES_DIRECTORY): Promise<boolean> {
  const holder = Number(await readFile(join(directory, `${nodeId}.lock`), "utf8").catch(() => ""));
  return holder !== process.pid && processAlive(holder);
}

export interface Workplace {
  docker: boolean;
  plan: IdentityPlan;
  /** The platform answered; false: the pairing is what the files say. */
  confirmed: boolean;
  signedIn: CoderId[];
  running: boolean;
}

export async function readWorkplace(stage: Stage, directory = NODES_DIRECTORY): Promise<Workplace> {
  const local = pairedNodeIds(stage, directory).map((id) => ({ id, signIns: new CoderVault(id, "", directory).available().length }));
  const states = await nodeStates(stage, local.map((node) => node.id));
  const plan = identityPlan(local, states);
  return {
    docker: dockerRunning(),
    plan,
    confirmed: states !== null,
    signedIn: plan.keep ? new CoderVault(plan.keep, "", directory).available() : [],
    running: plan.keep ? await agentRuns(plan.keep, directory) : false,
  };
}

const short = (id: string) => id.slice(0, 8);

/** The one command that provides whatever is missing. */
export const upCommand = (stage: Stage) => `pnpm ugur node up${stage === "dev" ? "" : ` --stage ${stage}`}`;

/** The state of this workplace, one line per requirement, in the order `node up` provides them. */
export function workplaceLines(workplace: Workplace): { ok: boolean; text: string }[] {
  const { docker, plan, confirmed, signedIn, running } = workplace;
  const lines = [{ ok: docker, text: docker ? "Docker läuft" : "Docker läuft nicht (Tickets laufen in Containern)" }];
  if (plan.keep) lines.push({ ok: true, text: `Gekoppelt als Arbeitsplatz ${short(plan.keep)}${confirmed ? "" : " (Plattform nicht erreichbar, nicht bestätigt)"}` });
  else lines.push({ ok: false, text: plan.removed.length ? "Der Arbeitsplatz dieses Rechners wurde im Office entfernt; er wird neu gekoppelt" : "Noch nicht gekoppelt" });
  if (plan.extra.length) lines.push({ ok: false, text: `Dieser Rechner ist ${plan.extra.length + 1}-mal gekoppelt. Benutzt wird ${short(plan.keep ?? "")}; entferne im Office unter Einstellungen → Rechner den Platz, der offline bleibt` });
  lines.push({ ok: signedIn.length > 0, text: signedIn.length ? `Abo angemeldet: ${signedIn.map((coder) => CODERS[coder].label).join(", ")}` : "Kein Coding-CLI mit deinem Abo angemeldet" });
  lines.push({ ok: running, text: running ? "Verbunden: Der Agent läuft" : "Nicht verbunden: Der Agent läuft nicht" });
  return lines;
}

/** The identity commands about this computer's node work with; null (with the reason said) when there is none. */
export async function currentNode(stage: Stage): Promise<string | null> {
  const { plan } = await readWorkplace(stage);
  if (!plan.keep) console.error(`${plan.removed.length ? "Der Arbeitsplatz dieses Rechners wurde im Office entfernt." : `Dieser Rechner ist für ${stage} nicht gekoppelt.`} Koppeln und verbinden: ${upCommand(stage)}`);
  return plan.keep;
}

/** Removes an identity from this machine: profile, key, lock and the sign-ins made for it. False when a file stayed. */
export async function forgetIdentity(nodeId: string, directory = NODES_DIRECTORY): Promise<boolean> {
  let gone = true;
  // The profile last: while it is there the identity is found again and the rest is tried again.
  for (const ending of [...CODER_IDS.map((coder) => `${coder}.json`), "lock", "key", "json"]) gone = (await removeProtected(join(directory, `${nodeId}.${ending}`))) && gone;
  return gone;
}

/**
 * Sign-ins of identities that no longer count, taken over for the one that does. They are encrypted with the old
 * passphrase and open only when the new one is the same; otherwise they stay closed and the CLI is signed in again.
 */
export async function adoptSignIns(from: readonly string[], to: string, passphrase: string, directory = NODES_DIRECTORY): Promise<CoderId[]> {
  const target = new CoderVault(to, passphrase, directory);
  const adopted: CoderId[] = [];
  for (const id of from) {
    const source = new CoderVault(id, passphrase, directory);
    for (const coder of source.available()) {
      if (target.available().includes(coder)) continue;
      const credential = await source.read(coder);
      if (!credential || !(await target.write(coder, credential).catch(() => false))) continue;
      // The account's name travels with its sign-in.
      const account = source.accounts().find((entry) => entry.coder === coder);
      if (account) await target.setAccount(coder, account).catch(() => undefined);
      adopted.push(coder);
    }
  }
  return adopted;
}
