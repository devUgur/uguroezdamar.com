import { randomBytes } from "node:crypto";
import { agentApi } from "../lib/agent-api.ts";
import { run } from "../lib/exec.ts";
import { deleteSecrets, secretValues, setSecret } from "../lib/infisical.ts";
import { beginRotation, blockers, CURRENT, finishRotation, PREVIOUS, type SecretPorts, type StageReport } from "../lib/key-rotation.ts";
import { type Stage, STAGES } from "../lib/stages.ts";

/**
 * `pnpm ugur api keys …` (ADR 0076): replacing PROVIDER_KEYS_SECRET, the secret every stored credential and every
 * variable of the vault is sealed with. Dev and production share it, so a rotation covers both. No value is printed.
 */
const REPO = "devUgur/uguroezdamar.com";
const SCOPES = ["providers:write", "variables:write"];
export const KEYS_USAGE = `Usage: pnpm ugur api keys <command>

  status [--stage dev|prod]   How many sealed values lie under the current secret, under the previous one, or under none
  begin --apply               Keep the current secret as ${PREVIOUS} and make a new ${CURRENT}
                              (Infisical prod and GitHub Actions). Then deliver the API on dev and production.
  rotate --apply [--stage …]  Seal every value again that still lies under the previous secret; without --apply: count
  finish --apply              Remove ${PREVIOUS}, once dev and production have nothing under it

  Order: begin → deliver both APIs → rotate on dev and prod → finish. Until finish, both secrets open everything.`;

interface Step {
  part: string;
  current: number;
  previous: number;
  moved: number;
  unreadable: number;
  next: string | null;
  error?: string;
}

const ports: SecretPorts = {
  read: (name) => secretValues("prod", [name])?.[name] ?? null,
  write: (name, value) => setSecret("prod", name, value).ok,
  remove: (name) => deleteSecrets("prod", [name]).ok,
  deploySet: (name, value) => run("gh", ["secret", "set", name, "--repo", REPO], { capture: true, input: value }).code === 0,
  deployRemove: (name) => run("gh", ["secret", "delete", name, "--repo", REPO], { capture: true }).code === 0,
  random: () => randomBytes(32).toString("hex"),
};

/** Walks every part of one stage's API. Null with a message when the API does not answer as expected. */
async function walk(stage: Stage, apply: boolean, quiet = false): Promise<{ rotating: boolean; steps: Step[] } | null> {
  const state = await agentApi<{ configured?: boolean; rotating?: boolean; parts?: string[]; error?: string }>(stage, "/api/keystore", { scopes: SCOPES });
  if (!state || state.status !== 200 || !state.body.parts) {
    if (state && !quiet) console.error(state.body.error ?? `Die Agenten-API (${stage}) antwortet mit HTTP ${state.status}. Ist der Schlüsselwechsel schon ausgeliefert?`);
    return null;
  }
  const steps: Step[] = [];
  for (const part of state.body.parts) {
    const sum: Step = { part, current: 0, previous: 0, moved: 0, unreadable: 0, next: null };
    let cursor: string | null = null;
    do {
      const answer: { status: number; body: Step } | null = await agentApi<Step>(stage, "/api/keystore/rotate", { method: "POST", scopes: SCOPES, body: { part, apply, ...(cursor ? { cursor } : {}) } });
      if (!answer || answer.status !== 200) {
        if (answer && !quiet) console.error(answer.body.error ?? `${part}: HTTP ${answer.status}`);
        return null;
      }
      sum.current += answer.body.current;
      sum.previous += answer.body.previous;
      sum.moved += answer.body.moved;
      sum.unreadable += answer.body.unreadable;
      cursor = answer.body.next;
    } while (cursor);
    steps.push(sum);
  }
  return { rotating: Boolean(state.body.rotating), steps };
}

function print(stage: Stage, result: { rotating: boolean; steps: Step[] }, applied: boolean): void {
  console.log(`\n${stage}: ${result.rotating ? "Wechsel im Gang (der vorherige Schlüssel ist gesetzt)" : "kein Wechsel im Gang"}`);
  console.log(`  ${"TEIL".padEnd(22)}${"AKTUELL".padEnd(10)}${"VORHERIG".padEnd(10)}${applied ? "ERNEUERT".padEnd(10) : ""}UNLESBAR`);
  for (const step of result.steps) console.log(`  ${step.part.padEnd(22)}${String(step.current).padEnd(10)}${String(step.previous).padEnd(10)}${applied ? String(step.moved).padEnd(10) : ""}${step.unreadable}`);
}

const total = (steps: Step[], key: "previous" | "unreadable" | "moved") => steps.reduce((sum, step) => sum + step[key], 0);

async function report(stage: Stage): Promise<StageReport> {
  const result = await walk(stage, false, true);
  return result ? { stage, reachable: true, rotating: result.rotating, previous: total(result.steps, "previous"), unreadable: total(result.steps, "unreadable") } : { stage, reachable: false, rotating: false, previous: 0, unreadable: 0 };
}

export async function apiKeys(action: string | undefined, stages: Stage[], apply: boolean): Promise<number> {
  if (action === "status" || action === "rotate") {
    const applied = action === "rotate" && apply;
    let failed = false;
    for (const stage of stages) {
      const result = await walk(stage, applied);
      if (!result) {
        failed = true;
        continue;
      }
      print(stage, result, applied);
      if (total(result.steps, "unreadable")) console.log("  ✗ Unlesbare Werte: Kein gesetzter Schlüssel öffnet sie. Den vorherigen Schlüssel nicht entfernen, bevor das geklärt ist.");
      else if (applied) console.log(`  ✓ ${total(result.steps, "moved")} Werte neu versiegelt.`);
      else if (total(result.steps, "previous")) console.log(`  – ${total(result.steps, "previous")} Werte liegen unter dem vorherigen Schlüssel: pnpm ugur api keys rotate --stage ${stage} --apply`);
      else console.log("  ✓ Alles liegt unter dem aktuellen Schlüssel.");
    }
    return failed ? 1 : 0;
  }
  if (action === "begin") {
    if (!apply) {
      console.log(`Würde den aktuellen ${CURRENT} als ${PREVIOUS} sichern und einen neuen erzeugen (Infisical prod und GitHub Actions).\nDanach liest jede API nach ihrer nächsten Auslieferung mit beiden und schreibt mit dem neuen. Mit --apply ausführen.`);
      return 0;
    }
    const outcome = beginRotation(ports);
    for (const line of outcome.done) console.log(`✓ ${line}`);
    if (!outcome.ok) return console.error(`✗ ${outcome.error}`), 1;
    console.log(`\nNächste Schritte:\n  1. Die API auf dev und Produktion ausliefern (sie liest dann mit beiden Schlüsseln).\n  2. pnpm ugur api keys rotate --stage dev --apply, dann --stage prod --apply\n  3. pnpm ugur api keys finish --apply`);
    return 0;
  }
  if (action === "finish") {
    const reports = await Promise.all((Object.keys(STAGES) as Stage[]).map(report));
    if (!apply) {
      const blocked = blockers(reports);
      console.log(blocked.length ? `Noch nicht möglich:\n${blocked.map((line) => `  ✗ ${line}`).join("\n")}` : `Würde ${PREVIOUS} entfernen (GitHub Actions und Infisical prod). Mit --apply ausführen.`);
      return blocked.length ? 1 : 0;
    }
    const outcome = finishRotation(ports, reports);
    for (const line of outcome.done) console.log(`✓ ${line}`);
    if (!outcome.ok) return console.error(outcome.error?.split("\n").map((line) => `✗ ${line}`).join("\n")), 1;
    console.log("\nDie nächste Auslieferung jeder API läuft wieder mit einem Schlüssel.");
    return 0;
  }
  console.error(KEYS_USAGE);
  return 1;
}
