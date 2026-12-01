import { CoderVault } from "../coders/vault.ts";
import { has, run } from "../lib/exec.ts";
import { accessHint, infisicalConfig, listSecretNames } from "../lib/infisical.ts";
import { pairedNodeIds } from "../lib/machine-setup.ts";
import { neonLoggedIn } from "../lib/neon.ts";
import type { Stage } from "../lib/stages.ts";
import { secretsFor } from "../secrets-manifest.ts";

type Check = { name: string; ok: boolean; hint?: string };

function toolChecks(): Check[] {
  const [major] = process.versions.node.split(".").map(Number);
  const neon = has("neon");
  return [
    { name: "Node.js >= 24", ok: (major ?? 0) >= 24, hint: "Node 24 installieren." },
    { name: "Infisical CLI", ok: has("infisical"), hint: "winget install infisical.infisical" },
    { name: "Neon CLI", ok: neon, hint: "npm install --global neonctl" },
    { name: "Neon angemeldet (nur für `db provision` nötig)", ok: neon && neonLoggedIn(), hint: "neon login" },
    { name: "Mit dem Infisical-Projekt verknüpft", ok: infisicalConfig() !== null, hint: "pnpm ugur setup" },
  ];
}

/**
 * What a computer needs to be a workplace: to implement tickets itself, with the owner's plan. Three things in this
 * order, each with the command that provides it. Informative: developing in this checkout works without any of them.
 */
export function workplaceChecks(stage: Stage, state: { docker: boolean; nodeIds: readonly string[]; signedIn: number }): Check[] {
  const paired = state.nodeIds.length > 0;
  return [
    { name: "Docker läuft (Tickets laufen in Containern)", ok: state.docker, hint: "Docker Desktop starten." },
    { name: "Dieser Rechner ist als Arbeitsplatz gekoppelt", ok: paired, hint: `pnpm ugur node join --stage ${stage}` },
    { name: "Ein Coding-CLI ist mit deinem Abo angemeldet", ok: paired && state.signedIn > 0, hint: paired ? `pnpm ugur node coder login --stage ${stage}` : "nach dem Koppeln" },
  ];
}

function machineChecks(stage: Stage): Check[] {
  const nodeIds = pairedNodeIds(stage);
  return [
    { name: "Wrangler CLI (Cloudflare, nur lesend)", ok: has("wrangler"), hint: "npm install --global wrangler" },
    ...workplaceChecks(stage, {
      docker: run("docker", ["info"], { capture: true }).code === 0,
      nodeIds,
      // Counted by file, nothing is opened.
      signedIn: nodeIds.reduce((sum, id) => sum + new CoderVault(id, "").available().length, 0),
    }),
  ];
}

function secretChecks(stage: Stage): Check[] {
  if (!infisicalConfig()) return [];
  const names = listSecretNames(stage);
  if (!names) {
    return [{ name: `Infisical (${stage})`, ok: false, hint: accessHint() }];
  }
  return secretsFor(stage)
    .filter((spec) => !spec.optional)
    .map((spec) => ({
      name: `Secret ${spec.key} (${stage})`,
      ok: names.filled.includes(spec.key),
      hint: spec.managedBy
        ? `${spec.managedBy} --apply`
        : spec.random
          ? `pnpm ugur secrets generate --stage ${stage} --apply`
          : `pnpm ugur secrets set ${spec.key} — ${spec.purpose}`,
    }));
}

/**
 * Checks what developing in this checkout needs and, unless `workplace` is false, what this computer needs to implement
 * tickets itself. `pnpm ugur setup` leaves the second part out: it handles those points itself right afterwards.
 */
export function doctor(stage: Stage, options: { workplace?: boolean } = {}): number {
  const checks = [...toolChecks(), ...secretChecks(stage)];
  const machine = options.workplace === false ? [] : machineChecks(stage);
  for (const check of checks) console.log(`${check.ok ? "✓" : "✗"} ${check.name}${check.ok ? "" : `  → ${check.hint}`}`);
  const failed = checks.filter((check) => !check.ok).length;
  console.log(failed ? `\n${failed} Punkt(e) fehlen.` : "\nZum Entwickeln ist alles da.");
  if (machine.length) {
    console.log("\nAls Arbeitsplatz (dieser Rechner setzt Tickets selbst um):");
    for (const check of machine) console.log(`${check.ok ? "✓" : "✗"} ${check.name}${check.ok ? "" : `  → ${check.hint}`}`);
  }
  return failed ? 1 : 0;
}
