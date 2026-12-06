import { has } from "../lib/exec.ts";
import { accessHint, infisicalConfig, listSecretNames } from "../lib/infisical.ts";
import { neonLoggedIn } from "../lib/neon.ts";
import type { Stage } from "../lib/stages.ts";
import { secretsFor } from "../secrets-manifest.ts";
import { readWorkplace, upCommand, workplaceLines } from "./node-identity.ts";

type Check = { name: string; ok: boolean; hint?: string };

function toolChecks(): Check[] {
  const [major] = process.versions.node.split(".").map(Number);
  const neon = has("neon");
  return [
    { name: "Node.js >= 24", ok: (major ?? 0) >= 24, hint: "Node 24 installieren." },
    { name: "Infisical CLI", ok: has("infisical"), hint: "winget install infisical.infisical" },
    { name: "Neon CLI", ok: neon, hint: "npm install --global neonctl" },
    { name: "Neon angemeldet (nur für `db provision` nötig)", ok: neon && neonLoggedIn(), hint: "neon login" },
    { name: "Wrangler CLI (Cloudflare, nur lesend)", ok: has("wrangler"), hint: "npm install --global wrangler" },
    { name: "Mit dem Infisical-Projekt verknüpft", ok: infisicalConfig() !== null, hint: "pnpm ugur setup" },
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
 * Two questions, kept apart. First: can this checkout be developed in (tools, logins, secrets)? Only that decides the
 * exit code. Second, unless `workplace` is false: is this computer a workplace that implements tickets itself? That
 * part asks the platform whether the pairing still counts (node-identity.ts) and names the one command for the rest.
 * `pnpm ugur setup` leaves it out, because it runs that command itself right afterwards.
 */
export async function doctor(stage: Stage, options: { workplace?: boolean } = {}): Promise<number> {
  const checks = [...toolChecks(), ...secretChecks(stage)];
  for (const check of checks) console.log(`${check.ok ? "✓" : "✗"} ${check.name}${check.ok ? "" : `  → ${check.hint}`}`);
  const failed = checks.filter((check) => !check.ok).length;
  console.log(failed ? `\n${failed} Punkt(e) fehlen. Einrichten: pnpm ugur setup` : "\nZum Entwickeln ist alles da.");
  if (options.workplace !== false) {
    console.log("\nAls Arbeitsplatz (dieser Rechner setzt Tickets selbst um):");
    const lines = workplaceLines(await readWorkplace(stage));
    for (const line of lines) console.log(`${line.ok ? "✓" : "✗"} ${line.text}`);
    if (lines.some((line) => !line.ok)) console.log(`\nAlles Fehlende am Arbeitsplatz erledigt ein Befehl: ${upCommand(stage)}`);
  }
  return failed ? 1 : 0;
}
