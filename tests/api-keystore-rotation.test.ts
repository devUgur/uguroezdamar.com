import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { saveApp, storedApp } from "../apps/api/src/github/app-store.ts";
import { PARTS, type RotationStep, WALKS } from "../apps/api/src/keystore/rotate.ts";
import { decryptSecret, encryptSecret } from "../apps/api/src/models/credentials.ts";
import { resealVault } from "../apps/api/src/variables/rotate.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0076: PROVIDER_KEYS_SECRET can be replaced. Old values stay readable meanwhile and are sealed again. */

const OWNER = { "x-portal-scopes": "providers:write,variables:write" };
const VAULT = { "x-portal-scopes": "variables:write" };
const OLD = "a".repeat(48);
const NEW = "b".repeat(48);
const MARKER = "wert-der-den-wechsel-ueberlebt-3c7b";
const base = "/api/projects/uguroezdamar";

type Harness = ReturnType<typeof apiHarness>;

/** One sealed value in every place the platform keeps one, all under the old secret. */
async function filled(): Promise<Harness> {
  const h = apiHarness({ PROVIDER_KEYS_SECRET: OLD });
  const env = h.env;
  const put = (name: string, body: Record<string, unknown>) => h.request(`${base}/variables/${name}`, { method: "PUT", headers: VAULT, body });
  await put("STRIPE_KEY", { stage: "production", value: "sk_first" });
  await put("STRIPE_KEY", { stage: "production", value: MARKER });
  await put("SITE_URL", { stage: "all", value: "https://example.test", kind: "plain" });

  const model = await encryptSecret(env, "owner", "openai", "sk-model-key");
  await h.db.prepare("INSERT INTO provider_credentials (tenant_id, provider_id, ciphertext, iv, key_hint) VALUES ('owner', 'openai', ?, ?, '-key')").bind(model.ciphertext, model.iv).run();
  await saveApp(env, { id: 7, slug: "agents", owner: { login: "devUgur" }, client_id: "Iv1", client_secret: "client-secret", webhook_secret: "hook-secret", pem: "pem-key" }, "test");
  const access = await encryptSecret(env, "owner", "github-user:access", "gho_access");
  await h.db.prepare("INSERT INTO github_user_tokens (tenant_id, login, access_token, access_token_iv) VALUES ('owner', 'devUgur', ?, ?)").bind(access.ciphertext, access.iv).run();
  const tool = await encryptSecret(env, "owner", "tool-server:ts-1", "tool-token");
  await h.db.prepare("INSERT INTO tool_servers (id, tenant_id, name, label, url, created_by, token_ciphertext, token_iv) VALUES ('ts-1', 'owner', 'docs', 'Docs', 'https://mcp.example.test', 'test', ?, ?)").bind(tool.ciphertext, tool.iv).run();
  await h.db.prepare("INSERT INTO tool_servers (id, tenant_id, name, label, url, created_by) VALUES ('ts-2', 'owner', 'open', 'Offen', 'https://open.example.test', 'test')").run();
  const push = await encryptSecret(env, "platform", "vapid", "{\"kty\":\"EC\"}");
  await h.db.prepare("INSERT INTO push_keys (id, public_key, private_ciphertext, private_iv) VALUES ('vapid', 'pub', ?, ?)").bind(push.ciphertext, push.iv).run();
  return h;
}

function rotate(h: Harness, to: string, previous?: string): void {
  const env = h.env as Env;
  env.PROVIDER_KEYS_SECRET = to;
  if (previous) env.PROVIDER_KEYS_SECRET_PREVIOUS = previous;
  else delete env.PROVIDER_KEYS_SECRET_PREVIOUS;
}

/** Every part through, as the CLI does it. */
async function walk(h: Harness, apply: boolean): Promise<Record<string, Omit<RotationStep, "part" | "next">>> {
  const totals: Record<string, Omit<RotationStep, "part" | "next">> = {};
  for (const part of PARTS) {
    let cursor: string | null = null;
    const sum = { current: 0, previous: 0, moved: 0, unreadable: 0 };
    do {
      const answer = await h.request("/api/keystore/rotate", { method: "POST", headers: OWNER, body: { part, apply, ...(cursor ? { cursor } : {}) } });
      expect(answer.status).toBe(200);
      const step = answer.body as RotationStep;
      for (const key of ["current", "previous", "moved", "unreadable"] as const) sum[key] += step[key];
      cursor = step.next;
    } while (cursor);
    totals[part] = sum;
  }
  return totals;
}

const reveal = async (h: Harness) => (await h.request(`${base}/variables/STRIPE_KEY/reveal`, { method: "POST", headers: VAULT, body: { stage: "production" } })).body as { value?: string };

async function readable(h: Harness): Promise<void> {
  const env = h.env;
  expect((await reveal(h)).value).toBe(MARKER);
  expect((await h.request(`${base}/variables/STRIPE_KEY/reveal`, { method: "POST", headers: VAULT, body: { stage: "production", version: 1 } })).body).toMatchObject({ value: "sk_first" });
  const model = (await h.db.one<{ ciphertext: string; iv: string }>("SELECT ciphertext, iv FROM provider_credentials")) as { ciphertext: string; iv: string };
  expect(await decryptSecret(env, "owner", "openai", model)).toBe("sk-model-key");
  expect(await storedApp(env)).toMatchObject({ privateKey: "pem-key", webhookSecret: "hook-secret", clientSecret: "client-secret" });
  const tool = (await h.db.one<{ token_ciphertext: string; token_iv: string }>("SELECT token_ciphertext, token_iv FROM tool_servers WHERE id = 'ts-1'")) as { token_ciphertext: string; token_iv: string };
  expect(await decryptSecret(env, "owner", "tool-server:ts-1", { ciphertext: tool.token_ciphertext, iv: tool.token_iv })).toBe("tool-token");
}

const ALL_OLD = {
  provider_credentials: { current: 0, previous: 1, moved: 0, unreadable: 0 },
  github_app: { current: 0, previous: 3, moved: 0, unreadable: 0 },
  github_user_tokens: { current: 0, previous: 1, moved: 0, unreadable: 0 },
  tool_servers: { current: 0, previous: 1, moved: 0, unreadable: 0 },
  push_keys: { current: 0, previous: 1, moved: 0, unreadable: 0 },
  variables: { current: 0, previous: 2, moved: 0, unreadable: 0 },
  variable_versions: { current: 0, previous: 3, moved: 0, unreadable: 0 },
};
const moved = (counts: typeof ALL_OLD) => Object.fromEntries(Object.entries(counts).map(([part, count]) => [part, { ...count, moved: count.previous }]));
const settled = (counts: typeof ALL_OLD) => Object.fromEntries(Object.entries(counts).map(([part, count]) => [part, { current: count.previous, previous: 0, moved: 0, unreadable: 0 }]));

describe("rotating the key store's secret (ADR 0076)", () => {
  it("keeps everything readable during the change, seals it again, and lets the old secret go", async () => {
    const h = await filled();
    expect(await walk(h, false)).toEqual(settled(ALL_OLD));

    rotate(h, NEW, OLD);
    expect((await h.request("/api/keystore", { headers: OWNER })).body).toMatchObject({ configured: true, rotating: true });
    // Nothing was touched yet, and nothing is lost: the previous secret still opens every value.
    await readable(h);
    expect(await walk(h, false)).toEqual(ALL_OLD);
    // A value written during the change is sealed under the new secret at once.
    await h.request(`${base}/variables/NEW_ONE`, { method: "PUT", headers: VAULT, body: { stage: "all", value: "neu" } });

    const done = await walk(h, true);
    expect(done).toEqual({ ...moved(ALL_OLD), variables: { current: 1, previous: 2, moved: 2, unreadable: 0 }, variable_versions: { current: 1, previous: 3, moved: 3, unreadable: 0 } });
    const after = await walk(h, true);
    expect(Object.values(after).every((count) => count.previous === 0 && count.unreadable === 0 && count.moved === 0)).toBe(true);

    // The old secret is taken away: everything still opens, under the new one alone.
    rotate(h, NEW);
    expect((await h.request("/api/keystore", { headers: OWNER })).body).toMatchObject({ rotating: false });
    await readable(h);
    expect(JSON.stringify(await h.db.rows("SELECT * FROM variables"))).not.toContain(MARKER);
  });

  it("says what is lost when the secret changes without the previous one", async () => {
    const h = await filled();
    rotate(h, NEW);
    const found = await walk(h, false);
    expect(found.variables).toEqual({ current: 0, previous: 0, moved: 0, unreadable: 2 });
    expect(found.github_app).toEqual({ current: 0, previous: 0, moved: 0, unreadable: 3 });
    expect((await reveal(h)).value).toBeUndefined();
    // Nothing can be moved without the secret the values were sealed under.
    expect((await h.request("/api/keystore/rotate", { method: "POST", headers: OWNER, body: { part: "variables", apply: true } })).status).toBe(409);
  });

  it("walks the vault a page at a time and leaves a value alone that was set anew meanwhile", async () => {
    const h = await filled();
    rotate(h, NEW, OLD);
    const first = await resealVault(h.env, "variable_versions", { apply: true, limit: 2 });
    expect(first).toMatchObject({ moved: 2 });
    expect(first.next).toEqual(expect.any(String));
    const second = await resealVault(h.env, "variable_versions", { apply: true, cursor: first.next, limit: 2 });
    expect(second).toMatchObject({ moved: 1, next: null });
    expect(await resealVault(h.env, "variable_versions", { apply: false })).toMatchObject({ current: 3, previous: 0 });
  });

  it("is the platform owner's alone, and names a part", async () => {
    const h = await filled();
    expect((await h.request("/api/keystore", { headers: VAULT })).status).toBe(403);
    expect((await h.request("/api/keystore/rotate", { method: "POST", headers: VAULT, body: { part: "variables" } })).status).toBe(403);
    expect((await h.request("/api/keystore/rotate", { method: "POST", headers: OWNER, body: { part: "tenants" } })).status).toBe(400);
  });

  it("knows every sealed column of the schema", () => {
    // Every table the migrations give an IV column holds a sealed value: one the rotation does not walk would be lost.
    const dir = resolve(import.meta.dirname, "../apps/api/migrations");
    const sealed = new Set<string>();
    for (const file of readdirSync(dir)) {
      const sql = readFileSync(join(dir, file), "utf8");
      for (const table of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+) \(([\s\S]*?)\n\);/g)) if (/^\s*(?:\w+_)?iv TEXT/m.test(table[2] ?? "")) sealed.add(table[1] ?? "");
      for (const added of sql.matchAll(/ALTER TABLE (\w+) ADD COLUMN (?:\w+_)?iv TEXT/g)) sealed.add(added[1] ?? "");
    }
    expect([...sealed].sort()).toEqual([...PARTS].sort());
    expect(Object.keys(WALKS).sort()).toEqual(PARTS.filter((part) => !part.startsWith("variable")).sort());
  });
});
