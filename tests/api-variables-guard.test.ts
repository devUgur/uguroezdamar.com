import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * ADR 0065, point 5: no model and no agent reads a variable's value. The vault's tables are touched by
 * apps/api/src/variables/ alone, and that module is reached from the HTTP entry alone: no tool, no workflow step,
 * no agent runtime and no MCP server imports it.
 */
const apiSource = resolve(import.meta.dirname, "../apps/api/src");
const VAULT_TABLES = ["variables", "variable_versions", "variable_groups", "project_variable_groups", "variable_audit", "variable_tokens"];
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

  it("is imported by the HTTP entry and by nothing an agent runs", () => {
    const importers = sources.filter(({ path, text }) => !path.startsWith("variables/") && /from\s+"[^"]*\/variables\/[^"]+"/.test(text)).map(({ path }) => path);
    expect(importers).toEqual(["index.ts"]);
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
