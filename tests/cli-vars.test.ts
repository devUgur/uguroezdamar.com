import { describe, expect, it } from "vitest";
import { originLabel, parseAssignments, syncLines, tokenLine, vaultStage } from "../tooling/cli/src/commands/vars.ts";

/** `pnpm ugur vars` (ADR 0065): what the CLI reads from stdin and how it names stages and origins. */
describe("pnpm ugur vars", () => {
  it("understands the stages and their short names", () => {
    expect(["all", "dev", "development", "Preview", "prod"].map(vaultStage)).toEqual(["all", "development", "development", "preview", "production"]);
    expect(vaultStage("staging")).toBeNull();
    expect(vaultStage(undefined)).toBeNull();
  });

  it("reads assignments as shells and Infisical write them, and reports the rest by line", () => {
    const { values, invalid } = parseAssignments(
      ["# Kommentar", "", "API_KEY=abc123", 'export QUOTED="mit leer zeichen"', "SINGLE='a=b'", 'MULTI="zeile1\\nzeile2"', "lower_case=wert", "kein Zuweisung", "9STARTS=x", "EMPTY="].join("\r\n"),
    );
    expect(Object.fromEntries(values)).toEqual({ API_KEY: "abc123", QUOTED: "mit leer zeichen", SINGLE: "a=b", MULTI: "zeile1\nzeile2", LOWER_CASE: "wert" });
    expect(invalid).toEqual([8, 9, 10]);
  });

  it("names where a value comes from", () => {
    expect(originLabel(null, "production")).toBe("–");
    expect(originLabel({ from: "project", stage: "production" }, "production")).toBe("eigen");
    expect(originLabel({ from: "project", stage: "all" }, "production")).toBe("alle");
    expect(originLabel({ from: "group", stage: "all", groupName: "Sentry" }, "production")).toBe("Gruppe Sentry");
  });

  it("lists what a sync to Vercel does, by name", () => {
    const plan = { app: "site", vercelProject: "my-site", stage: "production", set: ["A", "B"], remove: ["OLD"], unchanged: ["C"], foreign: ["HAND"] };
    expect(syncLines(plan, false)).toEqual(["site → Vercel my-site (production)", "  würde setzen: A, B", "  würde entfernen: OLD", "  unverändert: 1", "  – nicht von der Plattform gesetzt, bleibt: HAND"]);
    expect(syncLines({ ...plan, set: [], remove: [], foreign: [] }, true)).toEqual(["site → Vercel my-site (production)", "  ✓ gleich, nichts zu tun"]);
  });

  it("lists a machine access with its purpose, its scope and a warning before it runs out (ADR 0080)", () => {
    const now = Date.UTC(2026, 11, 15, 12);
    const at = (days: number) => Math.floor(now / 1000) + days * 86_400;
    const token = { id: "t1", name: "Auslieferung", stage: "production", expiresAt: at(5), lastUsedAt: null, purpose: "deploy", names: ["CLOUDFLARE_*"], replaces: "t0" };
    expect(tokenLine(token, now)).toBe("t1  production   deploy  Auslieferung  (läuft in 5 Tagen ab, nie benutzt, nur CLOUDFLARE_*, Nachfolger)");
    expect(tokenLine({ ...token, expiresAt: at(-1), names: null, replaces: null }, now)).toContain("(abgelaufen, nie benutzt)");
    expect(tokenLine({ id: "t2", name: "CI", stage: "development", expiresAt: at(80), lastUsedAt: null }, now)).toMatch(/^t2 {2}development {2}ci {6}CI {2}\(gültig bis \d/);
  });
});
