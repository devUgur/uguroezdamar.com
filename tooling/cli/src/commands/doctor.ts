import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { has, run } from "../lib/exec.ts";
import { accessHint, infisicalConfig, listSecretNames } from "../lib/infisical.ts";
import { neonLoggedIn } from "../lib/neon.ts";
import type { Stage } from "../lib/stages.ts";
import { secretsFor } from "../secrets-manifest.ts";

type Check = { name: string; ok: boolean; hint?: string };

function toolChecks(): Check[] {
  const [major] = process.versions.node.split(".").map(Number);
  const neon = has("neon");
  return [
    { name: "Node.js >= 24", ok: (major ?? 0) >= 24, hint: "Install Node 24." },
    { name: "Infisical CLI", ok: has("infisical"), hint: "winget install infisical.infisical" },
    { name: "Neon CLI", ok: neon, hint: "npm install --global neonctl" },
    { name: "Neon signed in (only needed for `db provision`)", ok: neon && neonLoggedIn(), hint: "neon auth" },
    { name: "Linked to an Infisical project", ok: infisicalConfig() !== null, hint: "pnpm ugur setup" },
  ];
}

/** What a machine needs to run jobs for the platform (`pnpm ugur node join`); informative, so it never fails the run. */
function machineChecks(): Check[] {
  const nodesDirectory = join(homedir(), ".ugur", "nodes");
  const paired = existsSync(nodesDirectory) && readdirSync(nodesDirectory).some((file) => /^[0-9a-f-]{36}\.json$/i.test(file));
  return [
    { name: "Wrangler CLI (Cloudflare, read-only)", ok: has("wrangler"), hint: "npm install --global wrangler" },
    { name: "Docker daemon running (jobs run in containers)", ok: run("docker", ["info"], { capture: true }).code === 0, hint: "Start Docker Desktop, then retry." },
    { name: "This machine is paired as a node", ok: paired, hint: "pnpm ugur node join --stage dev" },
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
      name: `secret ${spec.key} (${stage})`,
      ok: names.filled.includes(spec.key),
      hint: spec.managedBy
        ? `${spec.managedBy} --apply`
        : spec.random
          ? `pnpm ugur secrets generate --stage ${stage} --apply`
          : `pnpm ugur secrets set ${spec.key} — ${spec.purpose}`,
    }));
}

export function doctor(stage: Stage): number {
  const checks = [...toolChecks(), ...secretChecks(stage)];
  const machine = machineChecks();
  for (const check of [...checks, ...machine]) {
    console.log(`${check.ok ? "✓" : "✗"} ${check.name}${check.ok ? "" : `  → ${check.hint}`}`);
  }
  const failed = checks.filter((check) => !check.ok).length;
  const machineOpen = machine.filter((check) => !check.ok).length;
  console.log(failed ? `\n${failed} check(s) failed.` : "\nAll good.");
  if (machineOpen) console.log(`${machineOpen} machine check(s) open (only needed to run as a node).`);
  return failed ? 1 : 0;
}
