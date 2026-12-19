import { describe, expect, it } from "vitest";
import { type BackupMeta, type BackupPayload, createKeyFile, importRecipient, openBackup, parseEnvelope, parseKeyFile, sealBackup } from "../apps/api/src/variables/backup-format.ts";

/** ADR 0075: the file a vault backup is, and the key file that opens it. Small keys and few rounds keep this fast. */
const FAST = { modulusLength: 2048, iterations: 1000 };
const PASSPHRASE = "ein langes kennwort";
const MARKER = "wert-der-nur-im-klartext-steht-91c4";

const meta: BackupMeta = { tenantId: "owner", apiEnv: "test", createdAt: "2026-12-14T03:00:00.000Z", trigger: "owner", variables: 1, versions: 1, groups: 0, projects: 1 };
const payload: BackupPayload = {
  projects: [{ id: "uguroezdamar", key: "UGR", name: "Plattform" }],
  groups: [],
  attachments: [],
  variables: [{ ownerKind: "project", ownerId: "uguroezdamar", name: "STRIPE_KEY", stage: "production", kind: "secret", test: false, version: 1, note: null, value: MARKER, history: [] }],
};

describe("the backup format (ADR 0075)", () => {
  it("seals with the public half and opens with the key file and its passphrase", async () => {
    const keyFile = await createKeyFile(PASSPHRASE, FAST);
    const envelope = await sealBackup(await importRecipient(keyFile.publicKey), meta, payload);
    const text = JSON.stringify(envelope);
    expect(text).not.toContain(MARKER);
    expect(text).not.toContain("STRIPE_KEY");
    // The key file alone opens nothing: the private half is itself sealed.
    expect(JSON.stringify(keyFile)).not.toContain("BEGIN");
    expect(await openBackup(parseKeyFile(JSON.stringify(keyFile)), PASSPHRASE, parseEnvelope(text))).toEqual(payload);
  });

  it("refuses a wrong passphrase, another key and a changed file", async () => {
    const keyFile = await createKeyFile(PASSPHRASE, FAST);
    const envelope = await sealBackup(await importRecipient(keyFile.publicKey), meta, payload);
    await expect(openBackup(keyFile, "ein anderes kennwort", envelope)).rejects.toThrow(/Kennwort/);
    await expect(openBackup(await createKeyFile(PASSPHRASE, FAST), PASSPHRASE, envelope)).rejects.toThrow(/anderen Schlüssel/);
    // What a backup says about itself is bound to its content.
    await expect(openBackup(keyFile, PASSPHRASE, { ...envelope, meta: { ...envelope.meta, tenantId: "someone-else" } })).rejects.toThrow(/verändert/);
    await expect(openBackup(keyFile, PASSPHRASE, { ...envelope, ciphertext: envelope.ciphertext.replace(/^./, (char) => (char === "A" ? "B" : "A")) })).rejects.toThrow(/verändert/);
  });

  it("gives every backup a key of its own", async () => {
    const recipient = await importRecipient((await createKeyFile(PASSPHRASE, FAST)).publicKey);
    const [a, b] = [await sealBackup(recipient, meta, payload), await sealBackup(recipient, meta, payload)];
    expect(a.wrappedKey).not.toBe(b.wrappedKey);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("rejects a short passphrase, a weak key and files of another kind", async () => {
    await expect(createKeyFile("kurz", FAST)).rejects.toThrow(/mindestens 12/);
    const weak = await createKeyFile(PASSPHRASE, { modulusLength: 1024, iterations: 1000 });
    await expect(importRecipient(weak.publicKey)).rejects.toThrow(/1024 Bit/);
    await expect(importRecipient("kein schlüssel")).rejects.toThrow();
    expect(() => parseEnvelope("{}")).toThrow(/keine Tresor-Sicherung/);
    expect(() => parseKeyFile(JSON.stringify({ format: "ugur-vault-backup-key", version: 1 }))).toThrow(/unvollständig/);
  });
});
