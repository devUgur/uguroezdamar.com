import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MANIFEST_PATH, parseManifest } from "../../../../apps/api/src/environments/manifest.ts";
import { expectedAccountId } from "../lib/cloudflare-account.ts";
import { type CheckStage, checkProjects, type Probe, type RepoFacts, reportFailed } from "../lib/environment-check.ts";
import { REPO_ROOT, run } from "../lib/exec.ts";
import type { Stage } from "../lib/stages.ts";

/** `owner/name` of a checkout's origin, for https and ssh remotes. */
export function repoOfRemote(url: string): string | null {
  return url.trim().match(/github\.com[:/]([A-Za-z0-9-]+\/[A-Za-z0-9._-]+?)(?:\.git)?\/?$/)?.[1] ?? null;
}

function facts(dir: string): RepoFacts {
  const file = resolve(dir, MANIFEST_PATH);
  const remote = run("git", ["-C", dir, "remote", "get-url", "origin"], { capture: true });
  return {
    dir,
    repo: remote.code === 0 ? repoOfRemote(remote.stdout) : null,
    manifest: existsSync(file) ? parseManifest(readFileSync(file, "utf8")) : null,
  };
}

/** The machine's side of the check. Values are read into memory to count and compare them and are never printed. */
const probe = (): Probe => ({
  platformAccount: expectedAccountId(),
  store(store, environment, dir) {
    const answer = run("infisical", ["export", "--projectId", store.project, "--env", environment, "--domain", store.domain, "--format", "json", "--silent"], { cwd: dir, capture: true });
    if (answer.code !== 0) return null;
    try {
      const rows = JSON.parse(answer.stdout || "[]") as Array<{ key: string; value: string }>;
      const filled = rows.filter((row) => row.value !== "");
      return { keys: filled.map((row) => row.key).sort(), cloudflareAccountIs: (id) => filled.some((row) => row.key === "CLOUDFLARE_ACCOUNT_ID" && row.value === id) };
    } catch {
      return null;
    }
  },
  wranglerAccounts(dir) {
    const answer = run("pnpm", ["exec", "wrangler", "whoami"], { cwd: dir, capture: true });
    const output = `${answer.stdout}\n${answer.stderr}`;
    return answer.code !== 0 || /not authenticated/i.test(output) ? null : output;
  },
});

const MARK = { true: "✓", false: "✗", null: "–" } as const;

/**
 * `pnpm ugur env check [dir …]`: every directory is one repository; those that name the same project are checked as
 * one project. Without a directory: this checkout.
 */
export function environmentCheck(stage: Stage, dirs: string[]): number {
  const wanted: CheckStage = stage === "prod" ? "production" : "dev";
  const repos = (dirs.length ? dirs : [REPO_ROOT]).map((dir) => resolve(dir));
  const missing = repos.filter((dir) => !existsSync(dir));
  if (missing.length) {
    console.error(`Kein Verzeichnis: ${missing.join(", ")}`);
    return 1;
  }
  const reports = checkProjects(repos.map(facts), probe(), wanted);
  for (const report of reports) {
    console.log(`\nProjekt ${report.project} (Stufe ${wanted})`);
    for (const line of report.lines) console.log(`  ${MARK[String(line.ok) as keyof typeof MARK]} ${line.text}${line.hint ? `\n      → ${line.hint}` : ""}`);
  }
  const failed = reportFailed(reports);
  console.log(failed ? "\nNicht bereit: Die Zeilen mit ✗ beheben." : "\nBereit. Zeilen mit – sind genannt, aber nicht geprüft.");
  return failed ? 1 : 0;
}
