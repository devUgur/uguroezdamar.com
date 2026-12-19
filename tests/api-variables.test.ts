import { afterEach, describe, expect, it, vi } from "vitest";
import { DATA_TABLES } from "../apps/api/src/data/catalog.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0065, structure plan S5: the vault. Variables per project and stage, shared groups, versions, a log, read tokens. */

const OWNER = { "x-portal-scopes": "variables:write" };
const SECRET = "a".repeat(48);
/** A value no other row of the database may ever hold. */
const MARKER = "wert-der-nirgends-stehen-darf-7f3a";

function harness(extra: Record<string, unknown> = {}) {
  return apiHarness({ PROVIDER_KEYS_SECRET: SECRET, ...extra });
}

type Harness = ReturnType<typeof harness>;

const base = "/api/projects/uguroezdamar";
const put = (h: Harness, name: string, body: Record<string, unknown>, at = base) => h.request(`${at}/variables/${name}`, { method: "PUT", headers: OWNER, body });
const reveal = (h: Harness, name: string, stage: string, version?: number) => h.request(`${base}/variables/${name}/reveal`, { method: "POST", headers: OWNER, body: { stage, ...(version ? { version } : {}) } });

interface Cell {
  origin: { from: string; stage: string; groupName?: string };
  kind: string;
  test: boolean;
}
interface View {
  own: { name: string; stage: string; kind: string; version: number; value?: string }[];
  groups: { id: string; name: string; variables: number }[];
  matrix: { name: string; stages: Record<string, Cell | null> }[];
}

async function view(h: Harness): Promise<View> {
  return (await h.request(`${base}/variables`, { headers: OWNER })).body as View;
}

async function group(h: Harness, name: string): Promise<string> {
  return ((await h.request("/api/variable-groups", { method: "POST", headers: OWNER, body: { name } })).body as { id: string }).id;
}

afterEach(() => vi.restoreAllMocks());

describe("the vault (ADR 0065)", () => {
  it("sets a variable per stage, shows it hidden and reveals it on request", async () => {
    const h = harness();
    expect((await put(h, "STRIPE_KEY", { stage: "production", value: "sk_live_1" })).status).toBe(201);
    expect((await put(h, "STRIPE_KEY", { stage: "all", value: "sk_test_1", test: true })).status).toBe(201);
    expect((await put(h, "SITE_URL", { stage: "all", value: "https://example.test", kind: "plain" })).status).toBe(201);

    const shown = await view(h);
    expect(JSON.stringify(shown)).not.toContain("sk_live_1");
    expect(JSON.stringify(shown)).not.toContain("sk_test_1");
    // A plain one is configuration: the owner reads it in the list.
    expect(shown.own.find((entry) => entry.name === "SITE_URL")?.value).toBe("https://example.test");
    const stripe = shown.matrix.find((row) => row.name === "STRIPE_KEY")?.stages;
    expect(stripe?.production).toMatchObject({ origin: { from: "project", stage: "production" }, test: false });
    expect(stripe?.development).toMatchObject({ origin: { from: "project", stage: "all" }, test: true });

    expect((await reveal(h, "STRIPE_KEY", "production")).body).toMatchObject({ value: "sk_live_1", version: 1, kind: "secret" });
    // "dev" and "prod" are understood as the stages they mean.
    expect((await reveal(h, "STRIPE_KEY", "prod")).body).toMatchObject({ value: "sk_live_1" });
    expect((await reveal(h, "STRIPE_KEY", "preview")).status).toBe(404);
  });

  it("is the owner's alone: no scope, no names", async () => {
    const h = harness();
    await put(h, "TOKEN_A", { stage: "all", value: "x1" });
    for (const path of [`${base}/variables`, `${base}/variables/audit`, `${base}/variables/diff?a=development&b=production`, `${base}/variable-tokens`, "/api/variable-groups"]) {
      expect((await h.request(path)).status, path).toBe(403);
    }
    expect((await h.request(`${base}/variables/TOKEN_A`, { method: "PUT", body: { stage: "all", value: "x2" } })).status).toBe(403);
    expect((await h.request(`${base}/variables/TOKEN_A/reveal`, { method: "POST", headers: { "x-portal-scopes": "providers:write" }, body: { stage: "all" } })).status).toBe(403);
    expect((await h.request(`${base}/variables/resolve`, { method: "POST", body: { stage: "development" } })).status).toBe(403);
  });

  it("refuses bad names, stages, sizes and unknown projects", async () => {
    const h = harness();
    expect((await put(h, "lower", { stage: "all", value: "x" })).status).toBe(404);
    expect((await put(h, "OK", { stage: "staging", value: "x" })).status).toBe(400);
    expect((await put(h, "OK", { stage: "all", value: "" })).status).toBe(400);
    expect((await put(h, "OK", { stage: "all", value: "x".repeat(32 * 1024 + 1) })).status).toBe(400);
    expect((await put(h, "OK", { stage: "all", value: "x", kind: "public" })).status).toBe(400);
    expect((await put(h, "OK", { stage: "all", value: "x" }, "/api/projects/gibt-es-nicht")).status).toBe(404);
    expect((await put(h, "OK", { stage: "all", value: "x".repeat(32 * 1024) })).status).toBe(201);
  });

  it("says so when the key store is missing", async () => {
    const h = harness({ PROVIDER_KEYS_SECRET: undefined });
    expect((await put(h, "OK", { stage: "all", value: "x" })).status).toBe(503);
  });

  it("keeps the last ten versions, compares them without showing a value and restores one", async () => {
    const h = harness();
    for (let index = 1; index <= 12; index += 1) await put(h, "ROTATED", { stage: "development", value: `wert-${index}` });
    // The same value again writes no version.
    expect((await put(h, "ROTATED", { stage: "development", value: "wert-12" })).body).toMatchObject({ outcome: "unchanged", version: 12 });
    // Only its description: no new version either.
    expect((await put(h, "ROTATED", { stage: "development", value: "wert-12", test: true })).body).toMatchObject({ outcome: "described", version: 12 });

    const { versions } = (await h.request(`${base}/variables/ROTATED/versions?stage=development`, { headers: OWNER })).body as { versions: { version: number; current: boolean; sameAsCurrent: boolean }[] };
    expect(versions.map((entry) => entry.version)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
    expect(versions.filter((entry) => entry.sameAsCurrent).map((entry) => entry.version)).toEqual([12]);
    expect(JSON.stringify(versions)).not.toContain("wert-");

    expect((await reveal(h, "ROTATED", "development", 5)).body).toMatchObject({ value: "wert-5", version: 5 });
    expect((await reveal(h, "ROTATED", "development", 2)).status).toBe(404);
    const restored = await h.request(`${base}/variables/ROTATED/restore`, { method: "POST", headers: OWNER, body: { stage: "development", version: 5 } });
    expect(restored.body).toMatchObject({ outcome: "updated", version: 13 });
    expect((await reveal(h, "ROTATED", "development")).body).toMatchObject({ value: "wert-5", version: 13 });
  });

  it("resolves groups in their order, then the project, the stage's own value last", async () => {
    const h = harness();
    const sentry = await group(h, "Sentry");
    const stripe = await group(h, "Stripe Test");
    const inGroup = (id: string, name: string, body: Record<string, unknown>) => h.request(`/api/variable-groups/${id}/variables/${name}`, { method: "PUT", headers: OWNER, body });
    await inGroup(sentry, "SENTRY_DSN", { stage: "all", value: "dsn-aus-sentry" });
    await inGroup(sentry, "SHARED", { stage: "all", value: "aus-sentry" });
    await inGroup(stripe, "SHARED", { stage: "all", value: "aus-stripe" });
    await inGroup(stripe, "SHARED", { stage: "preview", value: "aus-stripe-preview" });
    await put(h, "OWN", { stage: "all", value: "projekt-alle" });
    await put(h, "OWN", { stage: "production", value: "projekt-prod" });

    expect((await h.request(`${base}/variable-groups`, { method: "PUT", headers: OWNER, body: { groupIds: [sentry, stripe] } })).body).toMatchObject({ attached: ["Sentry", "Stripe Test"], detached: [] });
    const resolve = async (stage: string) => {
      const answer = (await h.request(`${base}/variables/resolve`, { method: "POST", headers: OWNER, body: { stage } })).body as { variables: { name: string; value: string; origin: { from: string; groupName?: string } }[] };
      return Object.fromEntries(answer.variables.map((entry) => [entry.name, entry.value]));
    };
    expect(await resolve("development")).toEqual({ OWN: "projekt-alle", SENTRY_DSN: "dsn-aus-sentry", SHARED: "aus-stripe" });
    expect(await resolve("preview")).toEqual({ OWN: "projekt-alle", SENTRY_DSN: "dsn-aus-sentry", SHARED: "aus-stripe-preview" });
    expect(await resolve("production")).toEqual({ OWN: "projekt-prod", SENTRY_DSN: "dsn-aus-sentry", SHARED: "aus-stripe" });

    // The other order: the later group wins. And the project wins over every group.
    await h.request(`${base}/variable-groups`, { method: "PUT", headers: OWNER, body: { groupIds: [stripe, sentry] } });
    expect((await resolve("development")).SHARED).toBe("aus-sentry");
    await put(h, "SHARED", { stage: "all", value: "aus-dem-projekt" });
    expect((await resolve("preview")).SHARED).toBe("aus-dem-projekt");

    const shown = await view(h);
    expect(shown.groups.map((entry) => [entry.name, entry.variables])).toEqual([["Stripe Test", 2], ["Sentry", 2]]);
    expect(shown.matrix.find((row) => row.name === "SENTRY_DSN")?.stages.production).toMatchObject({ origin: { from: "group", groupName: "Sentry" } });

    // A group in use cannot vanish; detached, it can.
    expect((await h.request(`/api/variable-groups/${sentry}`, { method: "DELETE", headers: OWNER })).status).toBe(409);
    await h.request(`${base}/variable-groups`, { method: "PUT", headers: OWNER, body: { groupIds: [stripe] } });
    expect((await h.request(`/api/variable-groups/${sentry}`, { method: "DELETE", headers: OWNER })).status).toBe(200);
    expect(await resolve("development")).not.toHaveProperty("SENTRY_DSN");
  });

  it("compares two stages by value without sending one", async () => {
    const h = harness();
    await put(h, "SAME", { stage: "all", value: "gleich" });
    await put(h, "DIFFERENT", { stage: "development", value: "eins" });
    await put(h, "DIFFERENT", { stage: "production", value: "zwei" });
    await put(h, "EQUAL_TWICE", { stage: "development", value: "doppelt" });
    await put(h, "EQUAL_TWICE", { stage: "production", value: "doppelt" });
    await put(h, "ONLY_DEV", { stage: "development", value: "nur-dev" });
    const answer = (await h.request(`${base}/variables/diff?a=dev&b=prod`, { headers: OWNER })).body as { rows: { name: string; a: unknown; b: unknown; same: boolean | null }[] };
    expect(answer.rows.map((row) => [row.name, row.same])).toEqual([["DIFFERENT", false], ["EQUAL_TWICE", true], ["ONLY_DEV", null], ["SAME", true]]);
    expect(answer.rows.find((row) => row.name === "ONLY_DEV")?.b).toBeNull();
    expect(JSON.stringify(answer)).not.toMatch(/gleich|eins|zwei|doppelt|nur-dev/);
  });

  it("binds a value to its name and stage: a moved row does not decrypt", async () => {
    const h = harness();
    await put(h, "FIRST", { stage: "production", value: "geheim-eins" });
    await put(h, "SECOND", { stage: "production", value: "geheim-zwei" });
    const first = await h.db.one<{ ciphertext: string; iv: string }>("SELECT ciphertext, iv FROM variables WHERE name = 'FIRST'");
    await h.db.prepare("UPDATE variables SET ciphertext = ?, iv = ? WHERE name = 'SECOND'").bind(first?.ciphertext, first?.iv).run();
    const moved = await reveal(h, "SECOND", "production");
    expect(moved.status).toBe(500);
    expect(JSON.stringify(moved.body)).not.toContain("geheim");
    // And another secret reads nothing at all.
    const other = { ...h.env, PROVIDER_KEYS_SECRET: "b".repeat(48) };
    const { open, vaultKey } = await import("../apps/api/src/variables/crypto.ts");
    await expect(open(await vaultKey(other, "owner"), { tenantId: "owner", ownerKind: "project", ownerId: "uguroezdamar", name: "FIRST", stage: "production" }, first ?? { ciphertext: "", iv: "" })).rejects.toThrow();
  });
});

describe("read tokens for CI", () => {
  const create = (h: Harness, body: Record<string, unknown>, at = base) => h.request(`${at}/variable-tokens`, { method: "POST", headers: OWNER, body });
  const read = (h: Harness, token: string) => h.request("/api/variables/export", { auth: false, headers: { authorization: `Bearer ${token}` } });

  it("names what a stage delivers without opening a value (ADR 0078)", async () => {
    const h = harness();
    await put(h, "B_KEY", { stage: "development", value: "geheim-b" });
    await put(h, "A_KEY", { stage: "all", value: "geheim-a" });
    await put(h, "P_KEY", { stage: "production", value: "geheim-p" });
    const { token } = (await create(h, { name: "lokal", stage: "development" })).body as { token: string };
    const before = (await h.db.rows("SELECT id FROM variable_audit")).length;
    const answer = await h.request("/api/variables/export?names=1", { auth: false, headers: { authorization: `Bearer ${token}` } });
    expect(answer.body).toEqual({ project: "uguroezdamar", stage: "development", expiresAt: expect.any(Number), names: ["A_KEY", "B_KEY"] });
    expect(JSON.stringify(answer.body)).not.toContain("geheim");
    // Nothing was delivered, so the log has no delivery.
    expect((await h.db.rows("SELECT id FROM variable_audit")).length).toBe(before);
    expect((await h.request("/api/variables/export?names=1", { auth: false })).status).toBe(401);
  });

  it("delivers exactly one project and one stage, and is shown once", async () => {
    const h = harness();
    await h.db.exec("INSERT INTO projects (id, tenant_id, name, status) VALUES ('rc', 'owner', 'Repoan', 'active')");
    await put(h, "API_KEY", { stage: "development", value: "dev-wert" });
    await put(h, "API_KEY", { stage: "production", value: "prod-wert" });
    await put(h, "API_KEY", { stage: "production", value: "fremd" }, "/api/projects/rc");

    const created = (await create(h, { name: "GitHub Actions", stage: "dev" })).body as { token: string; entry: { id: string; stage: string } };
    expect(created.token).toMatch(/^ugvar_[0-9a-f]{64}$/);
    expect(created.entry.stage).toBe("development");
    // Only its hash is stored, and the list never shows it again.
    expect(JSON.stringify(await h.db.rows("SELECT * FROM variable_tokens"))).not.toContain(created.token);
    const listed = await h.request(`${base}/variable-tokens`, { headers: OWNER });
    expect(JSON.stringify(listed.body)).not.toContain(created.token);

    expect((await read(h, created.token)).body).toEqual({ project: "uguroezdamar", stage: "development", expiresAt: expect.any(Number), variables: { API_KEY: "dev-wert" } });
    // It opens nothing else of the API.
    expect((await h.request(`${base}/variables`, { auth: false, headers: { authorization: `Bearer ${created.token}`, ...OWNER } })).status).toBe(401);
    const used = (await h.request(`${base}/variable-tokens`, { headers: OWNER })).body as { tokens: { lastUsedAt: number | null }[] };
    expect(used.tokens[0]?.lastUsedAt).toBeTypeOf("number");

    expect((await h.request(`${base}/variable-tokens/${created.entry.id}`, { method: "DELETE", headers: OWNER })).status).toBe(200);
    expect((await read(h, created.token)).status).toBe(401);
  });

  it("refuses an unknown, an expired and a malformed token, and a token for all stages", async () => {
    const h = harness();
    expect((await read(h, `ugvar_${"0".repeat(64)}`)).status).toBe(401);
    expect((await read(h, "service-token")).status).toBe(401);
    expect((await create(h, { name: "x", stage: "all" })).status).toBe(400);
    expect((await create(h, { name: "x", stage: "production", days: 400 })).status).toBe(400);
    const created = (await create(h, { name: "kurz", stage: "production", days: 1 })).body as { token: string };
    expect((await read(h, created.token)).status).toBe(200);
    await h.db.exec("UPDATE variable_tokens SET expires_at = 1");
    expect((await read(h, created.token)).status).toBe(401);
  });
});

describe("no value outside the vault", () => {
  it("keeps values out of events, the log, the data view and the console", async () => {
    const h = harness();
    const lines: string[] = [];
    for (const method of ["log", "info", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => void lines.push(parts.map(String).join(" ")));

    const sentry = await group(h, "Sentry");
    await h.request(`/api/variable-groups/${sentry}/variables/GROUP_SECRET`, { method: "PUT", headers: OWNER, body: { stage: "all", value: `${MARKER}-gruppe` } });
    await put(h, "MARKED", { stage: "all", value: `${MARKER}-1`, note: "Schlüssel des Zahlungsanbieters" });
    await put(h, "MARKED", { stage: "all", value: `${MARKER}-2` });
    await put(h, "MARKED_PLAIN", { stage: "production", value: `${MARKER}-plain`, kind: "plain" });
    await h.request(`${base}/variable-groups`, { method: "PUT", headers: OWNER, body: { groupIds: [sentry] } });
    await reveal(h, "MARKED", "all");
    await h.request(`${base}/variables/MARKED/restore`, { method: "POST", headers: OWNER, body: { stage: "all", version: 1 } });
    await h.request(`${base}/variables/resolve`, { method: "POST", headers: OWNER, body: { stage: "production" } });
    const { token } = (await h.request(`${base}/variable-tokens`, { method: "POST", headers: OWNER, body: { name: "CI", stage: "production" } })).body as { token: string };
    await h.request("/api/variables/export", { auth: false, headers: { authorization: `Bearer ${token}` } });
    await h.request(`${base}/variables/MARKED_PLAIN?stage=production`, { method: "DELETE", headers: OWNER });

    // Every table, every column, as stored.
    for (const { name } of DATA_TABLES) {
      const rows = await h.db.rows(`SELECT * FROM ${name}`);
      expect(JSON.stringify(rows), name).not.toContain(MARKER);
    }
    expect(lines.join("\n")).not.toContain(MARKER);
    // The owner's look into the database shows the rows, with the sealed columns masked.
    const data = await h.request("/api/data/tables/variables", { headers: { "x-portal-scopes": "data:read" } });
    expect(JSON.stringify(data.body)).toContain("MARKED");
    const sealed = await h.db.one<{ ciphertext: string }>("SELECT ciphertext FROM variables WHERE name = 'MARKED'");
    expect(JSON.stringify(data.body)).not.toContain(sealed?.ciphertext);

    const events = await h.db.rows<{ data: string }>("SELECT data FROM events WHERE type = 'project_variables_changed'");
    expect(events.length).toBeGreaterThanOrEqual(5);
    const log = (await h.request(`${base}/variables/audit`, { headers: OWNER })).body as { entries: { action: string; name: string | null; actor: string; detail: string | null }[] };
    expect(log.entries.map((entry) => entry.action)).toEqual(["delete", "deliver", "token_created", "deliver", "restore", "reveal", "group_attached", "set", "set", "set"]);
    expect(log.entries.find((entry) => entry.action === "deliver" && entry.actor === "token:CI")?.detail).toBe("3 Variablen");
  });
});

describe("machine access (ADR 0080)", () => {
  const create = (h: Harness, body: Record<string, unknown>) => h.request(`${base}/variable-tokens`, { method: "POST", headers: OWNER, body });
  const read = (h: Harness, token: string, query = "") => h.request(`/api/variables/export${query}`, { auth: false, headers: { authorization: `Bearer ${token}` } });
  const fill = async (h: Harness) => {
    await put(h, "CLOUDFLARE_API_TOKEN", { stage: "production", value: "cf-geheim" });
    await put(h, "CLOUDFLARE_ACCOUNT_ID", { stage: "production", value: "cf-konto", kind: "plain" });
    await put(h, "DATABASE_URL", { stage: "production", value: "db-geheim" });
    await put(h, "SITE_URL", { stage: "all", value: "https://example.test", kind: "plain" });
  };

  it("says what it is for and reads only the names it was given", async () => {
    const h = harness();
    await fill(h);
    const made = (await create(h, { name: "Auslieferung", stage: "production", purpose: "deploy", names: ["CLOUDFLARE_*", "SITE_URL"] })).body as { token: string; entry: Record<string, unknown> };
    expect(made.entry).toMatchObject({ purpose: "deploy", names: ["CLOUDFLARE_*", "SITE_URL"], replaces: null });
    const answer = await read(h, made.token);
    expect((answer.body as { variables: Record<string, string> }).variables).toEqual({ CLOUDFLARE_ACCOUNT_ID: "cf-konto", CLOUDFLARE_API_TOKEN: "cf-geheim", SITE_URL: "https://example.test" });
    expect(JSON.stringify(answer.body)).not.toContain("db-geheim");
    expect((await read(h, made.token, "?names=1")).body).toMatchObject({ names: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "SITE_URL"] });
    // The log counts what was delivered, not what the stage holds.
    const audit = await h.db.rows<{ detail: string }>("SELECT detail FROM variable_audit WHERE action = 'deliver' AND actor = 'token:Auslieferung'");
    expect(audit).toEqual([{ detail: "3 Variablen" }]);
    const listed = ((await h.request(`${base}/variable-tokens`, { headers: OWNER })).body as { tokens: Record<string, unknown>[] }).tokens;
    expect(listed).toMatchObject([{ name: "Auslieferung", purpose: "deploy", names: ["CLOUDFLARE_*", "SITE_URL"] }]);
    // Without a purpose or a scope it is what a read token always was.
    expect(((await create(h, { name: "CI", stage: "production" })).body as { entry: Record<string, unknown> }).entry).toMatchObject({ purpose: "ci", names: null });
  });

  it("refuses a purpose or a scope it does not know", async () => {
    const h = harness();
    for (const body of [{ purpose: "admin" }, { names: [] }, { names: ["*"] }, { names: ["A-B"] }, { names: ["A*B"] }, { names: "A, b c" }, { names: 7 }]) {
      expect((await create(h, { name: "x", stage: "production", ...body })).status, JSON.stringify(body)).toBe(400);
    }
    expect(((await create(h, { name: "x", stage: "production", names: "B_KEY, A_*" })).body as { entry: { names: string[] } }).entry.names).toEqual(["A_*", "B_KEY"]);
  });

  it("reads nothing where the stored scope cannot be read", async () => {
    const h = harness();
    await fill(h);
    const made = (await create(h, { name: "kaputt", stage: "production", names: ["SITE_URL"] })).body as { token: string; entry: { id: string } };
    await h.db.exec(`UPDATE variable_tokens SET names = 'kein json' WHERE id = '${made.entry.id}'`);
    expect((await read(h, made.token)).body).toMatchObject({ variables: {} });
  });

  it("is renewed with an overlap: the successor works at once, the earlier one for a while", async () => {
    const h = harness();
    await fill(h);
    const first = (await create(h, { name: "Agent", stage: "production", purpose: "agent", names: ["SITE_URL"], days: 30 })).body as { token: string; entry: { id: string; expiresAt: number } };
    const renewed = await h.request(`${base}/variable-tokens/${first.entry.id}/renew`, { method: "POST", headers: OWNER, body: { days: 60, graceHours: 2 } });
    expect(renewed.status).toBe(201);
    const next = renewed.body as { token: string; entry: Record<string, unknown> & { id: string; expiresAt: number }; previousUntil: number };
    expect(next.token).not.toBe(first.token);
    expect(next.entry).toMatchObject({ name: "Agent", stage: "production", purpose: "agent", names: ["SITE_URL"], replaces: first.entry.id });
    const now = Math.floor(Date.now() / 1000);
    expect(next.entry.expiresAt).toBeGreaterThan(now + 59 * 86_400);
    expect(Math.abs(next.previousUntil - (now + 7_200))).toBeLessThan(5);
    // Both work during the overlap, with the same scope.
    expect((await read(h, first.token)).body).toMatchObject({ variables: { SITE_URL: "https://example.test" } });
    expect((await read(h, next.token)).body).toMatchObject({ variables: { SITE_URL: "https://example.test" } });
    // After the overlap the earlier one is over.
    await h.db.exec(`UPDATE variable_tokens SET expires_at = ${now - 1} WHERE id = '${first.entry.id}'`);
    expect((await read(h, first.token)).status).toBe(401);
    expect((await read(h, next.token)).status).toBe(200);
    const audit = await h.db.rows<{ detail: string }>("SELECT detail FROM variable_audit WHERE action = 'token_renewed'");
    expect(audit).toEqual([{ detail: "Agent, 60 Tage, Vorgänger noch 2 Stunden" }]);
  });

  it("ends the earlier one at once with no overlap, never lengthens it, and allows one successor", async () => {
    const h = harness();
    await fill(h);
    const first = (await create(h, { name: "Laptop", stage: "production", purpose: "local", days: 1 })).body as { token: string; entry: { id: string; expiresAt: number } };
    const kept = (await h.request(`${base}/variable-tokens/${first.entry.id}/renew`, { method: "POST", headers: OWNER, body: { graceHours: 168 } })).body as { previousUntil: number; entry: { id: string } };
    // A week of overlap never gives the earlier token more time than it had.
    expect(kept.previousUntil).toBe(first.entry.expiresAt);
    expect((await h.request(`${base}/variable-tokens/${first.entry.id}/renew`, { method: "POST", headers: OWNER, body: {} })).status).toBe(409);
    const ended = await h.request(`${base}/variable-tokens/${kept.entry.id}/renew`, { method: "POST", headers: OWNER, body: { graceHours: 0 } });
    expect(ended.status).toBe(201);
    const successor = ended.body as { token: string };
    expect((await read(h, successor.token)).status).toBe(200);
    for (const body of [{ graceHours: 169 }, { graceHours: -1 }, { days: 0 }]) expect((await h.request(`${base}/variable-tokens/${kept.entry.id}/renew`, { method: "POST", headers: OWNER, body })).status).toBe(400);
    expect((await h.request(`${base}/variable-tokens/00000000-0000-0000-0000-000000000000/renew`, { method: "POST", headers: OWNER, body: {} })).status).toBe(404);
    expect((await h.request(`${base}/variable-tokens/${first.entry.id}/renew`, { method: "POST", headers: { "x-portal-scopes": "github:write" }, body: {} })).status).toBe(403);
  });
});
