import { afterEach, describe, expect, it, vi } from "vitest";
import { createKeyFile, type KeyFile, openBackup, parseEnvelope } from "../apps/api/src/variables/backup-format.ts";
import { backupDaily, expired, KEEP_NEWEST } from "../apps/api/src/variables/backup.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0075: backups of the vault in the blob store, sealed to a key whose private half the API never has. */

const OWNER = { "x-portal-scopes": "variables:write" };
const SECRET = "a".repeat(48);
const PASSPHRASE = "ein langes kennwort";
const MARKER = "wert-der-nirgends-lesbar-liegen-darf-5d2e";
const base = "/api/projects/uguroezdamar";

function harness() {
  const files = new Map<string, string>();
  const h = apiHarness({
    PROVIDER_KEYS_SECRET: SECRET,
    FILES: {
      get: async (key: string) => (files.has(key) ? { text: async () => files.get(key) as string } : null),
      put: async (key: string, value: string) => void files.set(key, value),
      delete: async (key: string) => void files.delete(key),
    },
  });
  return { ...h, files };
}

type Harness = ReturnType<typeof harness>;
let cached: KeyFile | undefined;
const keyFile = async () => (cached ??= await createKeyFile(PASSPHRASE, { modulusLength: 2048, iterations: 1000 }));

const put = (h: Harness, name: string, body: Record<string, unknown>, at = base) => h.request(`${at}/variables/${name}`, { method: "PUT", headers: OWNER, body });
const setRecipient = async (h: Harness) => h.request("/api/variables/backups/recipient", { method: "PUT", headers: OWNER, body: { publicKey: (await keyFile()).publicKey } });

async function filled(h: Harness): Promise<string> {
  await put(h, "STRIPE_KEY", { stage: "production", value: "sk_first" });
  await put(h, "STRIPE_KEY", { stage: "production", value: MARKER });
  await put(h, "SITE_URL", { stage: "all", value: "https://example.test", kind: "plain" });
  const groupId = ((await h.request("/api/variable-groups", { method: "POST", headers: OWNER, body: { name: "Sentry" } })).body as { id: string }).id;
  await put(h, "SENTRY_DSN", { stage: "all", value: "dsn-wert", test: true }, `/api/variable-groups/${groupId}`);
  await h.request(`${base}/variable-groups`, { method: "PUT", headers: OWNER, body: { groupIds: [groupId] } });
  return groupId;
}

afterEach(() => vi.restoreAllMocks());

describe("backups of the vault (ADR 0075)", () => {
  it("writes a sealed file the owner's key opens, with every value, version and group", async () => {
    const h = harness();
    const groupId = await filled(h);
    expect((await setRecipient(h)).body).toMatchObject({ fingerprint: (await keyFile()).fingerprint });

    const made = await h.request("/api/variables/backups", { method: "POST", headers: OWNER });
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ trigger: "owner", variables: 3, versions: 4, groups: 1 });

    // What lies in the blob store and in the database is not readable.
    expect(h.files.size).toBe(1);
    const [[blobKey, stored]] = [...h.files];
    expect(blobKey).toMatch(/^vault-backups\/test\/owner\/\d{4}-\d{2}-\d{2}T[\d-]+\.\d{3}Z-[0-9a-f]{8}\.json$/);
    expect(stored).not.toContain(MARKER);
    expect(stored).not.toContain("STRIPE_KEY");
    expect(JSON.stringify(await h.db.rows("SELECT * FROM vault_backups"))).not.toContain(MARKER);

    const id = (made.body as { id: string }).id;
    const file = await h.request(`/api/variables/backups/${id}`, { headers: OWNER });
    expect(JSON.stringify(file.body)).toBe(stored);
    const payload = await openBackup(await keyFile(), PASSPHRASE, parseEnvelope(stored as string));
    expect(payload.projects).toEqual([expect.objectContaining({ id: "uguroezdamar" })]);
    expect(payload.groups).toEqual([{ id: groupId, name: "Sentry", note: null }]);
    expect(payload.attachments).toEqual([{ projectId: "uguroezdamar", groupId, position: 0 }]);
    const stripe = payload.variables.find((entry) => entry.name === "STRIPE_KEY");
    expect(stripe).toMatchObject({ stage: "production", value: MARKER, version: 2, kind: "secret", history: [{ version: 1, value: "sk_first" }] });
    expect(payload.variables.find((entry) => entry.name === "SENTRY_DSN")).toMatchObject({ ownerKind: "group", ownerId: groupId, test: true, value: "dsn-wert" });
    expect(payload.variables.find((entry) => entry.name === "SITE_URL")).toMatchObject({ kind: "plain", value: "https://example.test" });

    const listed = (await h.request("/api/variables/backups", { headers: OWNER })).body as { recipient: { fingerprint: string }; backups: { id: string }[] };
    expect(listed.backups.map((backup) => backup.id)).toEqual([id]);
    expect(JSON.stringify(listed)).not.toContain(MARKER);
  });

  it("is the owner's alone and needs a recipient first", async () => {
    const h = harness();
    expect((await h.request("/api/variables/backups", { headers: { "x-portal-scopes": "github:write" } })).status).toBe(403);
    expect((await h.request("/api/variables/backups", { method: "POST", headers: OWNER })).status).toBe(409);
    expect((await h.request("/api/variables/backups/recipient", { method: "PUT", headers: OWNER, body: { publicKey: "bm9wZQ==" } })).status).toBe(400);
    expect((await h.request("/api/variables/backups/00000000-0000-0000-0000-000000000000", { headers: OWNER })).status).toBe(404);
    expect(h.files.size).toBe(0);
  });

  it("fails a backup whole when one value no longer decrypts", async () => {
    const h = harness();
    await filled(h);
    await setRecipient(h);
    await h.db.exec("UPDATE variables SET name = 'MOVED' WHERE name = 'STRIPE_KEY'");
    expect((await h.request("/api/variables/backups", { method: "POST", headers: OWNER })).status).toBe(500);
    expect(h.files.size).toBe(0);
  });

  it("backs up once a day from the clock, and only tenants with a recipient", async () => {
    const h = harness();
    await filled(h);
    expect(await backupDaily(h.env, new Date("2026-12-14T03:00:00Z"))).toBe(0);
    await setRecipient(h);
    // The day without a recipient was marked done; the next day writes one.
    expect(await backupDaily(h.env, new Date("2026-12-15T03:00:00Z"))).toBe(1);
    expect(await backupDaily(h.env, new Date("2026-12-15T09:00:00Z"))).toBe(0);
    expect(await backupDaily(h.env, new Date("2026-12-16T00:05:00Z"))).toBe(1);
    expect(await h.db.rows("SELECT origin, created_by FROM vault_backups")).toEqual([
      { origin: "schedule", created_by: "schedule" },
      { origin: "schedule", created_by: "schedule" },
    ]);
  });

  it("tries a failed day again and names the tenant, never a value", async () => {
    const h = harness();
    await filled(h);
    await setRecipient(h);
    await h.db.exec("UPDATE variables SET name = 'MOVED' WHERE name = 'STRIPE_KEY'");
    const day = new Date("2026-12-15T03:00:00Z");
    const error = await backupDaily(h.env, day).catch((caught: Error) => caught);
    expect((error as Error).message).toBe("Tresor-Sicherung fehlgeschlagen für 1 Mandant(en): owner");
    await h.db.exec("UPDATE variables SET name = 'STRIPE_KEY' WHERE name = 'MOVED'");
    expect(await backupDaily(h.env, day)).toBe(1);
  });

  it("keeps the newest thirty and the first of each recent month", () => {
    const day = 86_400;
    const now = Date.UTC(2026, 11, 14) / 1000;
    // One backup a day for 200 days, newest first.
    const backups = Array.from({ length: 200 }, (_, index) => ({ id: `b${index}`, createdAt: now - index * day }));
    const gone = new Set(expired(backups, now).map((backup) => backup.id));
    for (const backup of backups.slice(0, KEEP_NEWEST)) expect(gone.has(backup.id)).toBe(false);
    const kept = backups.filter((backup) => !gone.has(backup.id));
    // 30 newest (14.12. back to 15.11.) and the first of November, October, … June: the oldest day of each month held.
    const months = kept.slice(KEEP_NEWEST).map((backup) => new Date(backup.createdAt * 1000).toISOString().slice(0, 10));
    expect(months).toEqual(["2026-11-01", "2026-10-01", "2026-09-01", "2026-08-01", "2026-07-01", "2026-06-01", "2026-05-29"]);
    expect(expired(backups.slice(0, 5), now)).toEqual([]);
  });
});
