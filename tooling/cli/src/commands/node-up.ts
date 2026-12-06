import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { CODERS } from "../coders/registry.ts";
import { CoderVault, decryptSecret, type EncryptedKey, NODES_DIRECTORY } from "../coders/vault.ts";
import { dockerRunning, startDocker } from "../lib/machine-setup.ts";
import { askHidden } from "../lib/prompt.ts";
import type { Stage } from "../lib/stages.ts";
import { offerSignIn } from "./node-coder.ts";
import { adoptSignIns, agentRuns, forgetIdentity, readWorkplace, upCommand, workplaceLines } from "./node-identity.ts";
import { connectNode, pairNode, portalOrigin } from "./node.ts";

const section = (text: string) => console.log(`\n▸ ${text}`);

/** `pnpm ugur node status`: what this computer is to the platform and what it lacks. Reads only. */
export async function nodeStatus(stage: Stage): Promise<number> {
  const lines = workplaceLines(await readWorkplace(stage));
  for (const line of lines) console.log(`${line.ok ? "✓" : "✗"} ${line.text}`);
  const open = lines.some((line) => !line.ok);
  console.log(open ? `\nAlles Fehlende erledigt ein Befehl: ${upCommand(stage)}` : "\nDieser Rechner ist ein Arbeitsplatz und verbunden.");
  return open ? 1 : 0;
}

/** Asks the passphrase of an identity until it opens the key, three times at most; null when it never did. */
async function unlock(nodeId: string): Promise<string | null> {
  let key: EncryptedKey;
  try {
    key = JSON.parse(await readFile(join(NODES_DIRECTORY, `${nodeId}.key`), "utf8")) as EncryptedKey;
  } catch {
    console.error("Der Schlüssel dieses Rechners ist nicht lesbar.");
    return null;
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const passphrase = await askHidden("Geräte-Schlüssel-Passphrase: ");
    if (!passphrase) return null;
    try {
      decryptSecret(key, passphrase);
      return passphrase;
    } catch {
      console.error("Die Passphrase passt nicht.");
    }
  }
  return null;
}

/**
 * `pnpm ugur node up`: the one command that makes this computer a workplace and keeps it one, whatever state it is in.
 * In order: Docker (started when it does not run), the pairing (asked of the platform; a workplace removed in the
 * Office is paired again and its sign-ins are kept where the passphrase is the same), a coding CLI with the owner's
 * plan (offered when none is signed in), the connection (until Ctrl+C). Every step is skipped when it is done, so the
 * command is the same on the first day and after every restart.
 */
export async function nodeUp(stage: Stage, options: { code?: string; portal?: string } = {}): Promise<number> {
  if (!process.stdin.isTTY) {
    console.error(`\`${upCommand(stage)}\` stellt Fragen und öffnet den Browser: in einem eigenen Terminal ausführen. Nur ansehen: pnpm ugur node status`);
    return 1;
  }

  section("Docker");
  if (dockerRunning()) console.log("✓ Docker läuft");
  else {
    console.log("Docker läuft nicht. Docker Desktop wird gestartet (bis zu drei Minuten) …");
    console.log((await startDocker()) ? "✓ Docker läuft" : "✗ Docker ließ sich nicht starten. Der Rechner verbindet sich, nimmt aber kein Ticket, bis Docker läuft; der Agent meldet es dann von selbst.");
  }

  section("Arbeitsplatz");
  const { plan, confirmed } = await readWorkplace(stage);
  if (!confirmed && (plan.keep || plan.removed.length)) console.log("Die Plattform ist nicht erreichbar; ob die Kopplung noch gilt, zeigt sich beim Verbinden.");
  let nodeId = plan.keep;
  let passphrase: string | null;
  if (nodeId) {
    console.log(`✓ Gekoppelt als Arbeitsplatz ${nodeId.slice(0, 8)}`);
    if (plan.extra.length) console.log(`Dieser Rechner ist ${plan.extra.length + 1}-mal gekoppelt, benutzt wird dieser eine. Entferne im Office unter Einstellungen → Rechner den Platz, der offline bleibt.`);
    if (await agentRuns(nodeId)) {
      console.log("✓ Der Agent läuft schon in einem anderen Terminal: Der Rechner ist verbunden.");
      const signedIn = new CoderVault(nodeId, "").available();
      console.log(signedIn.length ? `✓ Abo angemeldet: ${signedIn.map((coder) => CODERS[coder].label).join(", ")}` : "✗ Kein Coding-CLI angemeldet  → pnpm ugur node coder login");
      return 0;
    }
    passphrase = await unlock(nodeId);
    if (!passphrase) return 1;
  } else {
    const kept = plan.removed.flatMap((id) => new CoderVault(id, "").available());
    if (plan.removed.length) {
      console.log("Der bisherige Arbeitsplatz dieses Rechners wurde im Office entfernt. Er wird jetzt neu gekoppelt.");
      if (kept.length) console.log(`Nimmst du dieselbe Passphrase wie bisher, bleibt die Anmeldung erhalten (${[...new Set(kept)].map((coder) => CODERS[coder].label).join(", ")}).`);
      for (const id of plan.removed) if (await agentRuns(id)) console.log("In einem anderen Terminal läuft noch der Agent des entfernten Arbeitsplatzes. Beende ihn dort mit Ctrl+C.");
    }
    const portal = options.code ? undefined : portalOrigin(stage, options.portal);
    if (!options.code && !portal) {
      console.error("--portal muss eine https-Adresse sein, oder http://localhost für ein Portal auf dieser Maschine.");
      return 1;
    }
    console.log(options.code ? "Koppeln mit dem einmaligen Code." : "Lege eine Passphrase für den Schlüssel dieses Rechners fest. Danach öffnet sich der Browser: dort den Code vergleichen und freigeben.");
    const paired = await pairNode(stage, options.code, portal ? { portal } : undefined, plan.removed);
    if (!paired) return 1;
    ({ nodeId, passphrase } = paired);
  }
  // What the removed identities held is taken over where it opens, then their files go: nothing stale stays behind.
  const adopted = await adoptSignIns(plan.removed, nodeId, passphrase);
  if (adopted.length) console.log(`✓ Anmeldung übernommen: ${adopted.map((coder) => CODERS[coder].label).join(", ")}`);
  for (const id of plan.removed) {
    if (!(await forgetIdentity(id))) console.log(`Die Dateien des entfernten Arbeitsplatzes ${id.slice(0, 8)} ließen sich nicht löschen (${NODES_DIRECTORY}). Sie stören nicht, der Befehl versucht es beim nächsten Mal wieder.`);
  }

  section("Abo");
  const signedIn = new CoderVault(nodeId, "").available();
  if (signedIn.length) console.log(`✓ Angemeldet: ${signedIn.map((coder) => CODERS[coder].label).join(", ")}`);
  else await offerSignIn(stage, nodeId, passphrase);

  section("Verbindung");
  return connectNode(stage, nodeId, passphrase);
}
