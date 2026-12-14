import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ADR 0065, point 5: no model and no agent reads a variable's value. The vault's tables are touched by
 * apps/api/src/variables/ alone, and that module is reached from the HTTP entry alone: no tool, no workflow step,
 * no agent runtime and no MCP server imports it.
 */
const apiSource = resolve(import.meta.dirname, "../apps/api/src");
const VAULT_TABLES = ["variables", "variable_versions", "variable_groups", "project_variable_groups", "variable_audit", "variable_tokens", "vault_backup_recipients", "vault_backups", "variable_sync_settings", "variable_sync_state"];
const TABLE_REFERENCE = new RegExp(`\\b(?:FROM|JOIN|UPDATE|INTO)\\s+(?:${VAULT_TABLES.join("|")})\\b`);

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

const sources = files(apiSource).map((path) => ({ path: relative(apiSource, path).replaceAll("\\", "/"), text: readFileSync(path, "utf8") }));

describe("the vault's boundary", () => {
  it("lets only variables/ query the vault's tables", () => {
    const outside = sources.filter(({ path, text }) => !path.startsWith("variables/") && TABLE_REFERENCE.test(text)).map(({ path }) => path);
    expect(outside).toEqual([]);
  });

  it("is imported by the HTTP entry and the factory's one door, and by nothing an agent runs", () => {
    const importers = sources.filter(({ path, text }) => !path.startsWith("variables/") && /from\s+"[^"]*\/variables\/[^"]+"/.test(text)).map(({ path }) => path);
    expect(importers).toEqual(["factory/vault.ts", "index.ts", "maintenance.ts"]);
    // The clock reaches the vault for two things: the daily backup, which leaves the API sealed (ADR 0075), and
    // passing changed variables on to a project's hoster (ADR 0077).
    const clock = sources.find((source) => source.path === "maintenance.ts")?.text ?? "";
    expect([...clock.matchAll(/import \{([^}]*)\} from "\.\/variables\/[^"]+"/g)].map((match) => (match[1] ?? "").trim())).toEqual(["backupDaily", "syncChanged"]);
  });

  it("opens values for a backup in one place, and hands them to the sealing alone", () => {
    const backup = sources.find((source) => source.path === "variables/backup.ts")?.text ?? "";
    // Readable values exist inside payloadOf; what leaves createBackup is the sealed envelope.
    expect(backup.match(/\bpayloadOf\(/g)).toHaveLength(2);
    expect(backup).toMatch(/await sealBackup\(recipient, meta, payload\)/);
    expect(backup).not.toMatch(/FILES\.put\([^)]*payload/);
    const routes = sources.find((source) => source.path === "variables/routes.ts")?.text ?? "";
    expect(routes).not.toMatch(/openBackup|payloadOf/);
  });

  it("lets the factory read a value in its teardown alone, and no agent reach the factory", () => {
    // ADR 0072: the factory is the platform's own machinery behind the owner's approval. Its door to the vault reads
    // values in one function, for deleting a Worker at the provider, and only the teardown calls it.
    const door = sources.find((source) => source.path === "factory/vault.ts")?.text ?? "";
    expect(door.match(/\b(?:deliver|revealVariable|open)\(/g)).toEqual(["deliver("]);
    const readers = sources.filter(({ path, text }) => path !== "factory/vault.ts" && /\bhostingAccess\b/.test(text)).map(({ path }) => path);
    expect(readers).toEqual(["factory/teardown.ts"]);
    // The factory is reached from the HTTP entry and from the follow-up of a dev deployment: no tool, no workflow
    // step, no agent runtime and no MCP server.
    const reach = sources.filter(({ path, text }) => !path.startsWith("factory/") && /from\s+"[^"]*\/factory\/[^"]+"/.test(text)).map(({ path }) => path);
    expect(reach).toEqual(["index.ts", "work/dev-health.ts"]);
    const followers = sources.filter(({ path, text }) => path !== "work/dev-health.ts" && /from\s+"[^"]*\/dev-health\.ts"/.test(text)).map(({ path }) => path);
    expect(followers).toEqual(["github/events/deployment.ts", "trace/sync.ts"]);
  });

  it("passes values on to Vercel alone", () => {
    // ADR 0077: the one place where values leave the API towards a hoster. Every request goes through one function,
    // and that function knows one host.
    const sync = sources.find((source) => source.path === "variables/sync.ts")?.text ?? "";
    expect(sync.match(/\bfetch\(/g)).toHaveLength(1);
    expect(sync).toMatch(/new URL\(`\$\{VERCEL_API\}\$\{path\}`\)/);
    expect(sync).toMatch(/export const VERCEL_API = "https:\/\/api\.vercel\.com";/);
    const others = sources.filter(({ path, text }) => path.startsWith("variables/") && !["variables/sync.ts", "variables/workflow.ts"].includes(path) && /\bfetch\(/.test(text)).map(({ path }) => path);
    expect(others).toEqual([]);
  });

  it("writes no value into an event or a console line", () => {
    for (const { path, text } of sources.filter((source) => source.path.startsWith("variables/"))) {
      // The module logs nothing at all, and what it emits is built from names, stages and versions.
      expect(text, path).not.toMatch(/console\.(log|info|warn|error|debug)/);
    }
    const routes = sources.find((source) => source.path === "variables/routes.ts")?.text ?? "";
    const emitted = [...routes.matchAll(/await changed\(env, caller, owner, (\{[^}]*\})/g)].map((match) => match[1] ?? "");
    expect(emitted.length).toBeGreaterThan(0);
    for (const data of emitted) expect(data).not.toMatch(/\bvalue\b/);
  });
});
