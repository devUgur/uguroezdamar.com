import { describe, expect, it } from "vitest";
import { originLabel, parseAssignments, stageGaps, syncLines, tokenLine, vaultStage } from "../tooling/cli/src/commands/vars.ts";
import { cloudflareProblem, nextGroups } from "../tooling/cli/src/commands/vars-group.ts";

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

  it("attaches a shared group without touching the order of the others", () => {
    expect(nextGroups(["sentry", "stripe"], "cloudflare", true)).toEqual(["sentry", "stripe", "cloudflare"]);
    expect(nextGroups(["sentry", "cloudflare", "stripe"], "cloudflare", false)).toEqual(["sentry", "stripe"]);
    expect(nextGroups(["cloudflare"], "cloudflare", true)).toBeNull();
    expect(nextGroups([], "cloudflare", false)).toBeNull();
  });

  it("tries a Cloudflare token before it is stored, and names no part of it", async () => {
    const asked: string[] = [];
    const answer = (status: number) => (async (url: string) => (asked.push(url), new Response("{}", { status }))) as unknown as typeof fetch;
    expect(await cloudflareProblem("geheim", "4a35dadb00", answer(200))).toBeNull();
    expect(asked).toEqual(["https://api.cloudflare.com/client/v4/accounts/4a35dadb00/workers/scripts"]);
    const refused = await cloudflareProblem("geheim", "4a35dadb00", answer(403));
    expect(refused).toContain("HTTP 403");
    expect(refused).not.toContain("geheim");
    expect(await cloudflareProblem("geheim", "4a35dadb00", (async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch)).toContain("nicht erreichbar");
  });

  it("finds names a stage lacks and test values on production", () => {
    const on = { test: false };
    const every = { development: on, preview: on, production: on };
    expect(stageGaps([{ name: "A", stages: every }])).toEqual({ ok: true, lines: ["✓ development und production führen dieselben Namen, production ohne Testwert"] });
    const found = stageGaps([
      { name: "ONLY_DEV", stages: { development: on, preview: on, production: null } },
      { name: "ONLY_PROD", stages: { development: null, preview: null, production: on } },
      { name: "TEST", stages: { ...every, production: { test: true } } },
      { name: "NO_PREVIEW", stages: { development: on, preview: null, production: on } },
      { name: "JUST_PREVIEW", stages: { development: null, preview: on, production: null } },
    ]);
    expect(found.ok).toBe(false);
    expect(found.lines).toEqual([
      "– JUST_PREVIEW: nur auf preview",
      "– NO_PREVIEW: fehlt auf preview (Vorschauen laufen ohne)",
      "✗ ONLY_DEV: auf development, fehlt auf production",
      "✗ ONLY_PROD: auf production, fehlt auf development",
      "✗ TEST: production trägt einen Testwert",
      "Beheben: pnpm ugur vars set <projekt> <NAME> <stufe>, oder für alle Stufen gleich: … <NAME> all",
    ]);
    // A gap on preview alone is a note, not a failure.
    expect(stageGaps([{ name: "NO_PREVIEW", stages: { development: on, preview: null, production: on } }]).ok).toBe(true);
  });
});
